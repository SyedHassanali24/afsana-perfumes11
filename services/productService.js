const { Product, ProductVariant, Inventory, InventoryTransaction, Category, Collection, Brand, FragranceFamily } = require('../database/models');
const { E } = require('../middleware/errors');
const { paging: pg, pageMeta, escapeRegex } = require('../middleware/pagination');
const { scopeFilter } = require('../middleware/permissions');
const { effectivePrice } = require('./pricing');
const { withTx } = require('./tx');
const { audit } = require('./audit');

const SCOPE_MAP = { categories: 'categoryId', createdBy: 'createdBy', products: '_id', stores: 'storeId' };
const createStoreId = (scopes) => {
  if (scopes?.some((s) => s.kind === 'all')) return 'main';
  const stores = [...new Set((scopes || []).filter((s) => s.kind === 'stores').flatMap((s) => s.values || []))];
  if (stores.length !== 1) throw E.forbidden('Products must belong to exactly one store in your access scope.');
  return stores[0];
};
const ensureCatalogScope = async (data, storeId) => {
  const checks = [];
  if (data.categoryId) checks.push(Category.exists({ _id: data.categoryId, isDeleted: false, storeId }));
  if (data.brandId) checks.push(Brand.exists({ _id: data.brandId, isDeleted: false, storeId }));
  if (data.collectionIds?.length) checks.push(Collection.countDocuments({ _id: { $in: data.collectionIds }, isDeleted: false, storeId }).then((n) => n === data.collectionIds.length));
  if (data.fragrance?.familyId) checks.push(FragranceFamily.exists({ _id: data.fragrance.familyId, isDeleted: false, storeId }));
  const results = await Promise.all(checks);
  if (results.some((ok) => !ok)) throw E.badRequest('One of the selected catalog entries is not available in this store.');
};
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const isDisplayImage = (media) => {
  const url = String(media?.url || '').trim();
  const kind = String(media?.kind || '').toLowerCase();
  const pathname = url.toLowerCase().split(/[?#]/, 1)[0];
  const isNonImageFile = ['.mp4', '.webm', '.mov', '.m4v', '.glb', '.gltf'].some((ext) => pathname.endsWith(ext));
  return !!url && !isNonImageFile && !['video', 'media360', 'model3d'].includes(kind);
};
const primaryDisplayImage = (media) => {
  const rows = Array.isArray(media) ? media : [];
  return rows.find((item) => item?.kind === 'main' && isDisplayImage(item)) || rows.find(isDisplayImage) || null;
};

async function uniqueSlug(base, excludeId) {
  let slug = slugify(base), n = 1;
  while (await Product.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })) slug = `${slugify(base)}-${++n}`;
  return slug;
}
async function stockByProduct(ids, scopes, uid) {
  // Public storefront inventory is always read from the main store. Admin reads remain permission-scoped.
  const invScope = scopes ? scopeFilter(scopes, uid, SCOPE_MAP) : { storeId: 'main' };
  const rows = await Inventory.aggregate([{ $match: { productId: { $in: ids }, ...invScope } }, { $group: { _id: '$productId', current: { $sum: '$current' }, reserved: { $sum: '$reserved' } } }]);
  return new Map(rows.map((r) => [String(r._id), { current: r.current, available: r.current - r.reserved }]));
}
async function recomputePriceFrom(productId, session) {
  const vs = await ProductVariant.find({ productId, isActive: true, isDeleted: false }).session(session || null);
  const priceFrom = vs.length ? Math.min(...vs.map(effectivePrice)) : undefined;
  await Product.updateOne({ _id: productId }, { $set: { priceFrom } }, session ? { session } : {});
}

// ---------------- public storefront ----------------
async function listPublic(q) {
  const { page, limit, skip } = pg(q);
  const filter = { status: 'Active', isDeleted: false };
  if (q.category) { const c = await Category.findOne({ slug: q.category, isDeleted: false }); filter.categoryId = c ? c._id : null; }
  if (q.collection) { const c = await Collection.findOne({ slug: q.collection, isDeleted: false }); filter.collectionIds = c ? c._id : null; }
  if (q.brand) { const b = await Brand.findOne({ slug: q.brand, isDeleted: false }); filter.brandId = b ? b._id : null; }
  if (q.gender) filter['fragrance.gender'] = q.gender;
  if (q.minPrice !== undefined || q.maxPrice !== undefined) filter.priceFrom = { ...(q.minPrice !== undefined && { $gte: q.minPrice }), ...(q.maxPrice !== undefined && { $lte: q.maxPrice }) };
  let sort = { createdAt: -1 };
  if (q.sort === 'price_asc') sort = { priceFrom: 1 }; else if (q.sort === 'price_desc') sort = { priceFrom: -1 }; else if (q.sort === 'popular') sort = { ratingCount: -1 };
  let projection = 'name slug priceFrom media tags ratingAvg ratingCount fragrance.gender categoryId notes.top notes.heart notes.base';
  if (q.q) { filter.$text = { $search: q.q }; projection += ' score'; sort = { score: { $meta: 'textScore' } }; }
  const [rows, total] = await Promise.all([
    Product.find(filter, q.q ? { score: { $meta: 'textScore' }, ...Object.fromEntries(projection.split(' ').map((f) => [f, 1])) } : projection).sort(sort).skip(skip).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  const stock = await stockByProduct(rows.map((r) => r._id));
  return {
    products: rows.map((p) => ({
      id: p._id, name: p.name, slug: p.slug, priceFrom: p.priceFrom, tags: p.tags, ratingAvg: p.ratingAvg, ratingCount: p.ratingCount,
      gender: p.fragrance && p.fragrance.gender, image: primaryDisplayImage(p.media),
      notes: {
        top: Array.isArray(p.notes?.top) ? p.notes.top : [],
        heart: Array.isArray(p.notes?.heart) ? p.notes.heart : [],
        base: Array.isArray(p.notes?.base) ? p.notes.base : [],
      },
      inStock: ((stock.get(String(p._id)) || {}).available || 0) > 0,
    })),
    pagination: pageMeta(total, page, limit),
  };
}
async function getPublicBySlug(slug) {
  const p = await Product.findOne({ slug, status: 'Active', isDeleted: false }).select('-createdBy').lean();
  if (!p) throw E.notFound('Product not found.');
  // These three public detail reads are independent once the product is known; run them together.
  const [variants, inv, related] = await Promise.all([
    ProductVariant.find({ productId: p._id, isActive: true, isDeleted: false }).sort({ sizeMl: 1 }).lean(),
    Inventory.find({ productId: p._id }).select('variantId current reserved').lean(),
    Product.find({ categoryId: p.categoryId, status: 'Active', isDeleted: false, _id: { $ne: p._id } }).select('name slug priceFrom media').limit(4).lean(),
  ]);
  const avail = new Map(inv.map((i) => [String(i.variantId), Math.max(0, i.current - i.reserved)]));
  return {
    product: p,
    variants: variants.map((v) => ({ id: v._id, label: v.label, sizeMl: v.sizeMl, price: v.price, salePrice: v.salePrice, available: avail.get(String(v._id)) || 0 })), // costPrice never public
    related,
  };
}

// Small, indexed public response for the homepage bottle. It intentionally skips
// pagination counts and stock aggregation; neither is needed to paint the LCP hero.
async function getFeaturedPublic() {
  const product = await Product.findOne({ status: 'Active', isDeleted: false })
    .select('name slug media ratingCount')
    .sort({ ratingCount: -1 })
    .lean();
  if (!product) return { product: null };
  return { product: {
    id: product._id,
    name: product.name,
    slug: product.slug,
    image: primaryDisplayImage(product.media),
  } };
}

// ---------------- admin ----------------
async function listAdmin(q, scopes, uid, { trash = false } = {}) {
  const { page, limit, skip } = pg(q);
  const filter = { isDeleted: trash, ...scopeFilter(scopes, uid, SCOPE_MAP) };
  if (q.status) filter.status = q.status;
  if (q.category) filter.categoryId = q.category;
  if (q.q) { const r = new RegExp(escapeRegex(q.q), 'i'); filter.$or = [...(filter.$or || []), { name: r }, { sku: r }]; }
  const [rows, total] = await Promise.all([
    Product.find(filter).select('name slug sku status categoryId priceFrom tags media createdAt').sort({ createdAt: -1 }).skip(skip).limit(limit).populate('categoryId', 'name').lean(),
    Product.countDocuments(filter),
  ]);
  const stock = await stockByProduct(rows.map((r) => r._id), scopes, uid);
  return {
    products: rows.map((p) => ({ ...p, category: p.categoryId && p.categoryId.name, categoryId: p.categoryId && p.categoryId._id, stock: (stock.get(String(p._id)) || { current: 0, available: 0 }) })),
    pagination: pageMeta(total, page, limit),
  };
}
// Everything the product form needs for its dropdowns (active entries only).
async function listCategories(scopes, uid) {
  const storeId = createStoreId(scopes);
  const opts = (M) => M.find({ isDeleted: false, isActive: true, storeId }).select('name slug').sort({ sortOrder: 1, name: 1 }).lean()
    .then((rows) => rows.map((c) => ({ id: c._id, name: c.name, slug: c.slug })));
  const [categories, brands, collections, families] = await Promise.all([opts(Category), opts(Brand), opts(Collection), opts(FragranceFamily)]);
  return { categories, brands, collections, families };
}
async function getAdmin(id, scopes, uid) {
  const p = await Product.findOne({ _id: id, ...scopeFilter(scopes, uid, SCOPE_MAP) }).lean();
  if (!p) throw E.notFound('Product not found.');
  const variants = await ProductVariant.find({ productId: id, isDeleted: false }).sort({ sizeMl: 1 }).lean();
  const inv = await Inventory.find({ productId: id, ...scopeFilter(scopes, uid, { stores: 'storeId' }) }).lean();
  const byV = new Map(inv.map((i) => [String(i.variantId), i]));
  return { product: p, variants: variants.map((v) => ({ ...v, stock: byV.get(String(v._id)) || null })) };
}

async function createProduct(ctx, body, scopes) {
  const denyCost = ctx.perms.deniedFields.has('product.costPrice');
  const { variants, ...data } = body;
  const storeId = createStoreId(scopes);
  await ensureCatalogScope(data, storeId);
  data.storeId = storeId;
  data.slug = data.slug || (await uniqueSlug(data.name));
  const product = await withTx(async (session) => {
    const [p] = await Product.create([{ ...data, createdBy: ctx.user._id }], { session });
    for (const v of variants) {
      const { stock, costPrice, ...vd } = v;
      const [variant] = await ProductVariant.create([{ ...vd, ...(denyCost ? {} : { costPrice }), productId: p._id, storeId, label: vd.label || `${vd.sizeMl}ml` }], { session });
      await Inventory.create([{ variantId: variant._id, productId: p._id, storeId, current: stock }], { session });
      if (stock > 0) await InventoryTransaction.create([{ variantId: variant._id, productId: p._id, storeId, type: 'opening', delta: stock, before: 0, after: stock, by: ctx.user._id }], { session });
    }
    await recomputePriceFrom(p._id, session);
    await audit(ctx, { action: 'product.created', module: 'products', recordId: p._id, newValue: { name: p.name, sku: p.sku } }, session);
    return p;
  });
  return product;
}

async function updateProduct(ctx, id, body, scopes) {
  const before = await Product.findOne({ _id: id, isDeleted: false, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) });
  if (!before) throw E.notFound('Product not found.');
  await ensureCatalogScope(body, before.storeId);
  if (body.status && body.status !== before.status) {
    await audit(ctx, { action: 'product.status_changed', module: 'products', recordId: id, oldValue: before.status, newValue: body.status });
  }
  Object.assign(before, body);
  await before.save();
  return before;
}

const PRICE_FIELDS = ['price', 'salePrice', 'costPrice'];
async function updateVariant(ctx, productId, variantId, body, scopes) {
  const { confirmPassword, ...patch } = body;
  const touchesPrice = PRICE_FIELDS.some((f) => patch[f] !== undefined);
  if (touchesPrice) {
    if (!ctx.perms.can('products', 'managePrice')) throw E.forbidden('You cannot change prices.');
    if (patch.costPrice !== undefined && ctx.perms.deniedFields.has('product.costPrice')) throw E.forbidden('You cannot change cost prices.');
    await ctx.reauth(confirmPassword); // high-risk
  }
  return withTx(async (session) => {
    const p = await Product.findOne({ _id: productId, isDeleted: false, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }).session(session);
    if (!p) throw E.notFound('Product not found.');
    const v = await ProductVariant.findOne({ _id: variantId, productId, storeId: p.storeId, isDeleted: false }).session(session);
    if (!v) throw E.notFound('Variant not found.');
    const oldValue = Object.fromEntries(PRICE_FIELDS.map((f) => [f, v[f]]));
    Object.assign(v, patch);
    await v.save({ session });
    if (touchesPrice) {
      await recomputePriceFrom(productId, session);
      await audit(ctx, { action: 'variant.price_changed', module: 'products', recordId: variantId, oldValue, newValue: Object.fromEntries(PRICE_FIELDS.map((f) => [f, v[f]])) }, session);
    }
    return v;
  });
}
async function addVariant(ctx, productId, body, scopes) {
  const p = await Product.findOne({ _id: productId, isDeleted: false, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }).select('storeId').lean();
  if (!p) throw E.notFound('Product not found.');
  const { stock, costPrice, ...vd } = body;
  return withTx(async (session) => {
    const [v] = await ProductVariant.create([{ ...vd, ...(ctx.perms.deniedFields.has('product.costPrice') ? {} : { costPrice }), productId, storeId: p.storeId, label: vd.label || `${vd.sizeMl}ml` }], { session });
    await Inventory.create([{ variantId: v._id, productId, storeId: p.storeId, current: stock }], { session });
    if (stock > 0) await InventoryTransaction.create([{ variantId: v._id, productId, storeId: p.storeId, type: 'opening', delta: stock, before: 0, after: stock, by: ctx.user._id }], { session });
    await recomputePriceFrom(productId, session);
    return v;
  });
}

// Soft-deletes ONE size. Blocked while units are reserved for open orders, and the last remaining size can't be removed.
async function removeVariant(ctx, productId, variantId, scopes) {
  return withTx(async (session) => {
    const p = await Product.findOne({ _id: productId, isDeleted: false, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }).session(session);
    if (!p) throw E.notFound('Product not found.');
    const v = await ProductVariant.findOne({ _id: variantId, productId, storeId: p.storeId, isDeleted: false }).session(session);
    if (!v) throw E.notFound('Size not found.');
    if ((await ProductVariant.countDocuments({ productId, storeId: p.storeId, isDeleted: false }).session(session)) <= 1) throw E.conflict('A product needs at least one size. Delete the product instead.');
    const inv = await Inventory.findOne({ variantId, storeId: p.storeId }).session(session);
    if (inv && inv.reserved > 0) throw E.conflict(`${inv.reserved} unit(s) of this size are reserved for open orders.`);
    await ProductVariant.updateOne({ _id: variantId }, { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: ctx.user._id } }, { session });
    await recomputePriceFrom(productId, session);
    await audit(ctx, { action: 'variant.deleted', module: 'products', recordId: variantId, oldValue: { sku: v.sku, price: v.price, stock: inv ? inv.current : 0 } }, session);
    return v;
  });
}

async function setDeleted(ctx, id, isDeleted, scopes) {
  return withTx(async (session) => {
    const p = await Product.findOne({ _id: id, isDeleted: !isDeleted, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }).session(session);
    if (!p) throw E.notFound('Product not found.');
    const stamp = isDeleted ? { isDeleted: true, deletedAt: new Date(), deletedBy: ctx.user._id } : { isDeleted: false, deletedAt: null, deletedBy: null };
    await Product.updateOne({ _id: id }, { $set: stamp }, { session });
    await ProductVariant.updateMany({ productId: id }, { $set: stamp }, { session });
    await audit(ctx, { action: isDeleted ? 'product.deleted' : 'product.restored', module: 'products', recordId: id, oldValue: { name: p.name } }, session);
    return p;
  });
}
module.exports = { listPublic, getFeaturedPublic, getPublicBySlug, listAdmin, listCategories, getAdmin, createProduct, updateProduct, updateVariant, addVariant, removeVariant, setDeleted };
