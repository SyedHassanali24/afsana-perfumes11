import { useCallback, useEffect, useRef, useState } from "react";
import { X, Plus, Upload } from "lucide-react";
import Button from "../components/Button";
import Drawer from "../components/Drawer";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";
import { Check, Field, Input, Select, Textarea } from "../components/FormFields";
import { productsApi, mediaApi } from "../../src/services";
import shrinkImage from "../../src/lib/shrinkImage";
import { useAuth } from "../../src/auth/AuthContext";
import { EMPTY_FORM, toForm, variantsToForm, toCreatePayload, toPatchPayload, toVariantPayload, changedVariants, changedBarcodeVariants, badImage, fieldErrors } from "../../src/services/mappers/products";

const NO_OPTIONS = { categories: [], brands: [], collections: [], families: [] };
const NEW_SIZE = { sizeMl: "", sku: "", barcode: "", price: "", salePrice: "", stock: "0" };
const Section = ({ title, children }) => <div className="space-y-3 border-t border-[#263e0e]/10 pt-4"><p className="text-sm text-[#182308]">{title}</p>{children}</div>;

/**
 * @param {string|null} productId - id to edit, null to create
 * @param {{categories,brands,collections,families}} options - dropdown data from GET /products/admin/categories
 * @param {boolean} canPrice - user has products.managePrice (UX only; server enforces)
 */
export default function ProductFormDrawer({ open, onClose, productId, options = NO_OPTIONS, canPrice, onSaved }) {
  const { can } = useAuth();
  const isEdit = Boolean(productId);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  const [values, setValues] = useState(EMPTY_FORM);
  const [base, setBase] = useState({ content: {}, fragrance: {} });
  const [variants, setVariants] = useState([]);
  const [newSize, setNewSize] = useState(NEW_SIZE);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [topError, setTopError] = useState("");
  const [askPassword, setAskPassword] = useState(false);
  const [delVariant, setDelVariant] = useState(null);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setTopError(""); setAskPassword(false); setNewSize(NEW_SIZE);
    if (!productId) { setValues({ ...EMPTY_FORM, categoryId: options.categories[0]?.id || "" }); setVariants([]); return; }
    let live = true;
    setLoading(true);
    productsApi.adminGet(productId)
      .then((r) => { if (!live) return; const f = toForm(r); setValues(f.values); setBase(f.base); setVariants(f.variants); })
      .catch((e) => live && setTopError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, productId]);

  // Re-read sizes after adding/deleting one, keeping any price edits not yet saved.
  const refreshVariants = useCallback(async () => {
    const r = await productsApi.adminGet(productId);
    setVariants((old) => variantsToForm(r.variants).map((nv) => { const o = old.find((x) => x.id === nv.id); return o ? { ...nv, price: o.price, salePrice: o.salePrice, barcode: o.barcode } : nv; }));
  }, [productId]);

  // Picture upload: shrink in the browser, upload, add the returned address as a new picture row.
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const onPickFiles = async (e) => {
    if (!online) { setUploadError("Reconnect to upload product pictures."); return; }
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true); setUploadError("");
    try {
      for (const f of files) {
        const body = await shrinkImage(f);
        const out = await mediaApi.upload(body);
        setValues((v) => ({ ...v, images: [...v.images.filter((im) => im.url.trim()), { url: out.url, alt: "", kind: v.images.some((im) => im.url.trim()) ? "gallery" : "main" }] }));
      }
    } catch (err) { setUploadError(err.message || "Upload failed. Please try again."); }
    finally { setUploading(false); }
  };

  const setField = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const setVariantField = (id, key) => (e) => setVariants((vs) => vs.map((v) => (v.id === id ? { ...v, [key]: e.target.value } : v)));
  const setImage = (i, k, val) => setValues((v) => ({ ...v, images: v.images.map((im, n) => (n === i ? { ...im, [k]: val } : im)) }));

  const validate = () => {
    const er = {};
    if (values.name.trim().length < 2) er.name = "Product name is required.";
    if (!values.sku.trim()) er.sku = "SKU is required.";
    if (!values.categoryId) er.categoryId = "Choose a category.";
    const bi = badImage(values.images);
    if (bi >= 0) er.media = `Picture ${bi + 1} isn't a valid picture address (use Upload, or a link that starts with https://).`;
    if (!isEdit) {
      if (!(Number(values.sizeMl) > 0)) er.sizeMl = "Enter the size in ml.";
      if (values.price === "" || Number(values.price) < 0) er.price = "Price is required.";
      if (values.salePrice && Number(values.salePrice) >= Number(values.price)) er.salePrice = "Must be lower than price.";
      if (Number(values.stock) < 0 || !Number.isInteger(Number(values.stock || 0))) er.stock = "Whole number, 0 or more.";
    } else {
      variants.forEach((v) => {
        if (v.price === "" || Number(v.price) < 0) er[`price_${v.id}`] = "Required.";
        else if (v.salePrice && Number(v.salePrice) >= Number(v.price)) er[`price_${v.id}`] = "Sale must be lower than price.";
      });
    }
    setErrors(er);
    return Object.keys(er).length === 0;
  };

  // Variant prices go first: a wrong password fails before anything is saved.
  const save = async (password) => {
    if (!online) throw new Error("Product details are read-only offline. Reconnect to make changes.");
    if (!isEdit) { await productsApi.create(toCreatePayload(values)); return; }
    const priceChanges = changedVariants(variants);
    const priceIds = new Set(priceChanges.map((v) => v.id));
    for (const v of priceChanges) {
      await productsApi.updateVariant(productId, v.id, {
        price: Number(v.price),
        salePrice: Number(v.salePrice || 0),
        ...(String(v.barcode || '').trim() !== String(v.originalBarcode || '').trim() ? { barcode: String(v.barcode || '').trim() } : {}),
        confirmPassword: password,
      });
    }
    for (const v of changedBarcodeVariants(variants).filter((row) => !priceIds.has(row.id))) {
      await productsApi.updateVariant(productId, v.id, { barcode: String(v.barcode || '').trim() });
    }
    await productsApi.update(productId, toPatchPayload(values, base));
  };
  const fail = (err) => {
    const fe = fieldErrors(err);
    if (Object.keys(fe).length) setErrors((e) => ({ ...e, ...fe }));
    setTopError(err.code === "VALIDATION_ERROR" ? "Please fix the highlighted fields." : err.message);
  };
  const handleSubmit = async (e) => {
    e.preventDefault(); setTopError("");
    if (!online) { setTopError("Product details are read-only offline. Reconnect to make changes."); return; }
    if (!validate()) return;
    if (isEdit && changedVariants(variants).length) { setAskPassword(true); return; }
    setBusy(true);
    try { await save(); onSaved(); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const addSize = async () => {
    setTopError("");
    if (!online) { setTopError("Product details are read-only offline. Reconnect to make changes."); return; }
    const s = newSize;
    if (!(Number(s.sizeMl) > 0)) return setTopError("Enter the new size in ml.");
    if (s.price === "" || Number(s.price) < 0) return setTopError("Enter a price for the new size.");
    if (s.salePrice && Number(s.salePrice) >= Number(s.price)) return setTopError("Sale price must be lower than the price.");
    try { await productsApi.addVariant(productId, toVariantPayload(s, values.sku.trim())); setNewSize(NEW_SIZE); await refreshVariants(); }
    catch (err) { fail(err); }
  };
  const toggleCollection = (id, on) => setValues((v) => ({ ...v, collectionIds: on ? [...v.collectionIds, id] : v.collectionIds.filter((x) => x !== id) }));

  return (
    <>
      <Drawer open={open} onClose={onClose} size="lg" title={isEdit ? "Edit product" : "Add product"}
        footer={<><Button variant="secondary" onClick={onClose} type="button">Cancel</Button><Button type="submit" form="product-form" disabled={busy || loading || !online}>{busy ? "Saving…" : isEdit ? "Save changes" : "Add product"}</Button></>}>
        {loading ? <p className="text-sm text-[#182308]-muted">Loading product…</p> : (
          <form id="product-form" onSubmit={handleSubmit} className="pb-2">
            {!online && isEdit && <p role="status" className="mb-4 rounded-sm bg-[#f3f1e9] px-3 py-2 text-xs text-[#5f654f]">Offline read-only: saved product details are available on this device. Reconnect to edit, change prices or upload pictures.</p>}
            {topError && <p role="alert" className="mb-4 text-sm text-[#9b3f3f] bg-[#f7e7e5] rounded-sm px-3 py-2">{topError}</p>}
            <fieldset disabled={!online} className="space-y-4 border-0 p-0 m-0 min-w-0">}

            <Field label="Product name" error={errors.name}><Input value={values.name} error={!!errors.name} onChange={setField("name")} placeholder="e.g. Oud Rihan" /></Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="SKU" error={errors.sku}><Input value={values.sku} error={!!errors.sku} onChange={setField("sku")} placeholder="AF-OUD" /></Field>
              <Field label="Status"><Select value={values.status} onChange={setField("status")}><option>Draft</option><option>Active</option><option>Inactive</option><option>Archived</option></Select></Field>
              <Field label="Category" error={errors.categoryId}>
                <Select value={values.categoryId} error={!!errors.categoryId} onChange={setField("categoryId")}>
                  <option value="" disabled>Select…</option>
                  {options.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Brand">
                <Select value={values.brandId} onChange={setField("brandId")}>
                  <option value="">None</option>
                  {options.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Short description" hint="Shown on product cards in the store"><Textarea rows={2} value={values.shortDescription} onChange={setField("shortDescription")} /></Field>

            <Section title="Fragrance">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Family"><Select value={values.familyId} onChange={setField("familyId")}><option value="">—</option>{options.families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>
                <Field label="For"><Select value={values.gender} onChange={setField("gender")}><option value="">—</option><option>Men</option><option>Women</option><option>Unisex</option></Select></Field>
                <Field label="Concentration"><Input value={values.concentration} onChange={setField("concentration")} placeholder="EDP, EDT, Attar…" /></Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Top notes" hint="Comma separated"><Input value={values.notesTop} onChange={setField("notesTop")} placeholder="Saffron, Bergamot" /></Field>
                <Field label="Heart notes"><Input value={values.notesHeart} onChange={setField("notesHeart")} placeholder="Rose, Oud" /></Field>
                <Field label="Base notes"><Input value={values.notesBase} onChange={setField("notesBase")} placeholder="Amber, Musk" /></Field>
              </div>
            </Section>

            {options.collections.length > 0 && (
              <Section title="Collections">
                <div className="grid grid-cols-2 gap-2">{options.collections.map((c) => <Check key={c.id} label={c.name} checked={values.collectionIds.includes(c.id)} onChange={(on) => toggleCollection(c.id, on)} />)}</div>
              </Section>
            )}

            {can("products.manageImages") && (
              <Section title="Pictures">
                <p className="text-xs text-[#182308]-muted">Upload pictures from your phone or computer, or paste a web address. The first one is the main picture.</p>
                {uploadError && <p role="alert" className="text-xs text-[#9b3f3f]">{uploadError}</p>}
                {errors.media && <p role="alert" className="text-xs text-[#9b3f3f]">{errors.media}</p>}
                {values.images.map((im, i) => (
                  <div key={i} className="grid grid-cols-[2.5rem_1fr_2rem] sm:grid-cols-[2.5rem_1fr_9rem_2rem] gap-2 items-center">
                    {im.url.trim() ? <img src={im.url} alt="" className="w-10 h-10 rounded-sm object-cover border border-[#263e0e]/10 bg-[#f3f1e9]" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /> : <span className="w-10 h-10 rounded-sm border border-dashed border-[#263e0e]/10" />}
                    <Input value={im.url} placeholder="https://…" aria-label={`Picture ${i + 1} address`} onChange={(e) => setImage(i, "url", e.target.value)} />
                    <Input value={im.alt} placeholder="Describe it" aria-label={`Picture ${i + 1} description`} onChange={(e) => setImage(i, "alt", e.target.value)} />
                    <button type="button" onClick={() => setValues((v) => ({ ...v, images: v.images.filter((_, n) => n !== i) }))} className="p-2 text-[#182308]-muted hover:text-[#9b3f3f]" aria-label={`Remove picture ${i + 1}`}><X className="w-4 h-4" /></button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={onPickFiles} />
                  <Button type="button" size="sm" icon={Upload} disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? "Uploading…" : "Upload picture"}</Button>
                  <Button type="button" variant="secondary" size="sm" icon={Plus} onClick={() => setValues((v) => ({ ...v, images: [...v.images, { url: "", alt: "", kind: "gallery" }] }))}>Add web address</Button>
                </div>
              </Section>
            )}

            {!isEdit && (
              <Section title="First size & price">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label="Size (ml)" error={errors.sizeMl}><Input type="number" min="1" value={values.sizeMl} error={!!errors.sizeMl} onChange={setField("sizeMl")} /></Field>
                  <Field label="Price (PKR)" error={errors.price}><Input type="number" min="0" value={values.price} error={!!errors.price} onChange={setField("price")} placeholder="8500" /></Field>
                  <Field label="Sale price" error={errors.salePrice} hint="Optional"><Input type="number" min="0" value={values.salePrice} error={!!errors.salePrice} onChange={setField("salePrice")} /></Field>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Size SKU" hint="Blank = SKU-size"><Input value={values.variantSku} onChange={setField("variantSku")} /></Field>
                  <Field label="Barcode" hint="Optional EAN / UPC / Code 128"><Input value={values.variantBarcode} onChange={setField("variantBarcode")} placeholder="Scan or enter barcode"/></Field>
                  <Field label="Opening stock" error={errors.stock}><Input type="number" min="0" value={values.stock} error={!!errors.stock} onChange={setField("stock")} /></Field>
                </div>
                <p className="text-xs text-[#182308]-muted">More sizes can be added after the product is created.</p>
              </Section>
            )}

            {isEdit && (
              <Section title="Sizes & prices">
                {!canPrice && <p className="text-xs text-[#182308]-muted">You don't have permission to change prices.</p>}
                {variants.map((v) => (
                  <div key={v.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_1.4fr_2rem] gap-3 items-start">
                    <div className="text-sm text-[#182308] pt-7">{v.label}<span className="block text-xs text-[#182308]-muted">Stock {v.stock} · change in Inventory</span></div>
                    <Field label="Price" error={errors[`price_${v.id}`]}><Input type="number" min="0" disabled={!canPrice} value={v.price} onChange={setVariantField(v.id, "price")} /></Field>
                    <Field label="Sale price"><Input type="number" min="0" disabled={!canPrice} value={v.salePrice} onChange={setVariantField(v.id, "salePrice")} placeholder="—" /></Field>
                    <Field label="Barcode"><Input value={v.barcode} onChange={setVariantField(v.id, "barcode")} placeholder={v.sku || "Scan or enter barcode"}/></Field>
                    {can("products.delete") && variants.length > 1 ? <button type="button" onClick={() => setDelVariant(v)} className="mt-7 p-1.5 text-[#182308]-muted hover:text-[#9b3f3f]" aria-label={`Delete ${v.label}`}><X className="w-4 h-4" /></button> : <span />}
                  </div>
                ))}
                {canPrice && <p className="text-xs text-[#182308]-muted">Changing a price asks for your password and is logged.</p>}
                {can("products.edit") && (
                  <div className="border border-[#263e0e]/10 rounded-sm p-3 space-y-3">
                    <p className="text-sm text-[#182308]">Add another size</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <Field label="Size (ml)"><Input type="number" min="1" value={newSize.sizeMl} onChange={(e) => setNewSize({ ...newSize, sizeMl: e.target.value })} /></Field>
                      <Field label="Price"><Input type="number" min="0" value={newSize.price} onChange={(e) => setNewSize({ ...newSize, price: e.target.value })} /></Field>
                      <Field label="Sale price"><Input type="number" min="0" value={newSize.salePrice} onChange={(e) => setNewSize({ ...newSize, salePrice: e.target.value })} /></Field>
                      <Field label="Barcode"><Input value={newSize.barcode} onChange={(e) => setNewSize({ ...newSize, barcode: e.target.value })} placeholder="Scan or enter barcode"/></Field>
                      <Field label="Opening stock"><Input type="number" min="0" value={newSize.stock} onChange={(e) => setNewSize({ ...newSize, stock: e.target.value })} /></Field>
                    </div>
                    <Button type="button" variant="secondary" size="sm" icon={Plus} onClick={addSize}>Add size</Button>
                  </div>
                )}
              </Section>
            )}
            </fieldset>
          </form>
        )}
      </Drawer>

      <ConfirmPasswordModal open={askPassword} title="Confirm price change" message="Prices affect what customers pay. Enter your password to continue." confirmLabel="Save changes" onClose={() => setAskPassword(false)}
        onConfirm={async (pw) => { try { await save(pw); } catch (err) { if (err.code === "REAUTH_FAILED" || err.code === "REAUTH_REQUIRED") throw err; setAskPassword(false); fail(err); throw err; } onSaved(); }} />
      <ConfirmPasswordModal open={Boolean(delVariant)} danger title={`Delete the ${delVariant?.label || ""} size?`} message="It disappears from the store. Sizes with units reserved for open orders can't be deleted." confirmLabel="Delete size" onClose={() => setDelVariant(null)}
        onConfirm={async (pw) => { if (!online) { setDelVariant(null); setTopError("Product details are read-only offline. Reconnect to make changes."); return; } await productsApi.removeVariant(productId, delVariant.id, pw); await refreshVariants(); }} />
    </>
  );
}
