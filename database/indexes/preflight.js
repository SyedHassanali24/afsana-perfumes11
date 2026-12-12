require('dotenv').config();
const mongoose = require('mongoose');
const { connectDB } = require('../connection');
const models = require('../models');
const { duplicateKeyPipeline } = require('./preflightRules');

const CHECKS = [
  ['users.email', models.User, { email: 1 }, { email: { $exists: true, $type: 'string', $ne: '' } }],
  ['users.phone', models.User, { phone: 1 }, { phone: { $exists: true, $type: 'string', $ne: '' } }],
  ['users.username', models.User, { username: 1 }, { username: { $exists: true, $type: 'string', $ne: '' } }],
  ['sessions.tokenHash', models.Session, { tokenHash: 1 }, { tokenHash: { $exists: true, $type: 'string', $ne: '' } }],
  ['permissions.key', models.Permission, { key: 1 }, { key: { $exists: true, $type: 'string', $ne: '' } }],
  ['roles.key', models.Role, { key: 1 }, { key: { $exists: true, $type: 'string', $ne: '' } }],
  ['staff.userId', models.Staff, { userId: 1 }, { userId: { $exists: true, $ne: null } }],
  ['categories.slug', models.Category, { slug: 1 }, { slug: { $exists: true, $type: 'string', $ne: '' } }],
  ['collections.slug', models.Collection, { slug: 1 }, { slug: { $exists: true, $type: 'string', $ne: '' } }],
  ['brands.slug', models.Brand, { slug: 1 }, { slug: { $exists: true, $type: 'string', $ne: '' } }],
  ['fragranceFamilies.slug', models.FragranceFamily, { slug: 1 }, { slug: { $exists: true, $type: 'string', $ne: '' } }],
  ['bundles.productId', models.Bundle, { productId: 1 }, { productId: { $exists: true, $ne: null } }],
  ['shipments.orderId', models.Shipment, { orderId: 1 }, { orderId: { $exists: true, $ne: null } }],
  ['abandonedCarts.cartId', models.AbandonedCart, { cartId: 1 }, {}],
  ['customerEmails.email/storeId', models.CustomerEmail, { email: 1, storeId: 1 }, { email: { $exists: true, $type: 'string', $ne: '' } }],
  ['whatsAppRecipients.campaignId/phone', models.WhatsAppCampaignRecipient, { campaignId: 1, phone: 1 }, { campaignId: { $exists: true, $ne: null }, phone: { $exists: true, $type: 'string', $ne: '' } }],
  ['offerLeads.email/storeId', models.OfferLead, { email: 1, storeId: 1 }, {}],
  ['offerLeads.phone/storeId', models.OfferLead, { phone: 1, storeId: 1 }, {}],
  ['giftCards.code', models.GiftCard, { code: 1 }, { code: { $exists: true, $type: 'string', $ne: '' } }],
  ['affiliatePartners.code/storeId', models.AffiliatePartner, { code: 1, storeId: 1 }, { code: { $exists: true, $type: 'string', $ne: '' } }],
  ['menus.key', models.Menu, { key: 1 }, { key: { $exists: true, $type: 'string', $ne: '' } }],
  ['pages.slug', models.Page, { slug: 1 }, { slug: { $exists: true, $type: 'string', $ne: '' } }],
  ['emailTemplates.event', models.EmailTemplate, { event: 1 }, { event: { $exists: true, $type: 'string', $ne: '' } }],
  ['purchaseRewards.orderId/storeId', models.PurchaseReward, { orderId: 1, storeId: 1 }, { orderId: { $exists: true, $ne: null } }],
  ['customers.phone/storeId', models.Customer, { phone: 1, storeId: 1 }, { $or: [{ phone: { $exists: true } }, { storeId: { $exists: true } }] }],
  ['products.slug', models.Product, { slug: 1 }, { slug: { $exists: true, $type: 'string', $ne: '' } }],
  ['products.sku', models.Product, { sku: 1 }, { sku: { $exists: true, $type: 'string', $ne: '' } }],
  ['variants.sku', models.ProductVariant, { sku: 1 }, { sku: { $exists: true, $type: 'string', $ne: '' } }],
  ['variants.productId', models.ProductVariant, { productId: 1 }, { productId: { $exists: true, $ne: null } }],
  ['bundles.productId', models.Bundle, { productId: 1 }, { productId: { $exists: true } }],
  ['reviews.productId/customerId', models.Review, { productId: 1, customerId: 1 }, { productId: { $exists: true }, customerId: { $exists: true } }],
  ['wishlists.customerId', models.Wishlist, { customerId: 1 }, { customerId: { $exists: true } }],
  ['coupons.code/storeId', models.Coupon, { code: 1, storeId: 1 }, { code: { $exists: true, $type: 'string', $ne: '' } }],
  ['giftCards.code', models.GiftCard, { code: 1 }, { code: { $exists: true, $type: 'string', $ne: '' } }],
  ['settings.key/storeId', models.Setting, { key: 1, storeId: 1 }, { key: { $exists: true, $type: 'string', $ne: '' } }],
  ['orders.orderNumber', models.Order, { orderNumber: 1 }, { orderNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['orders.idempotencyKey', models.Order, { idempotencyKey: 1 }, { idempotencyKey: { $exists: true, $type: 'string', $ne: '' } }],
  ['returns.returnNumber', models.Return, { returnNumber: 1 }, { returnNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['payments.orderId', models.Payment, { orderId: 1 }, { orderId: { $exists: true, $ne: null } }],
  ['inventory.variantId', models.Inventory, { variantId: 1 }, { variantId: { $exists: true } }],
  ['carts.customerId', models.Cart, { customerId: 1 }, { customerId: { $exists: true, $ne: null } }],
  ['purchaseOrders.poNumber', models.PurchaseOrder, { poNumber: 1 }, { poNumber: { $exists: true, $type: 'string', $ne: '' } }],
  // Unique indexes introduced by Employee & Agent Operations.
  ['employeeSalaryRules.store/staff/effectiveFrom', models.EmployeeSalaryRule, { storeId: 1, staffId: 1, effectiveFrom: 1 }, { staffId: { $exists: true, $ne: null }, effectiveFrom: { $exists: true } }],
  ['employeePayrollRuns.store/period', models.EmployeePayrollRun, { storeId: 1, period: 1 }, { period: { $exists: true, $type: 'string', $ne: '' } }],
  ['employeePayrollPayments.paymentNumber', models.EmployeePayrollPayment, { paymentNumber: 1 }, { paymentNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['employeeAttendance.store/staff/date', models.EmployeeAttendance, { storeId: 1, staffId: 1, date: 1 }, { staffId: { $exists: true, $ne: null }, date: { $exists: true } }],
  ['employeeLeaveBalances.store/staff/year/type', models.EmployeeLeaveBalance, { storeId: 1, staffId: 1, year: 1, leaveType: 1 }, { staffId: { $exists: true, $ne: null }, year: { $exists: true }, leaveType: { $exists: true } }],
  ['employeeHolidays.store/date', models.EmployeeHoliday, { storeId: 1, date: 1 }, { date: { $exists: true } }],
  ['employeeShifts.store/name', models.EmployeeShift, { storeId: 1, name: 1 }, { name: { $exists: true, $type: 'string', $ne: '' } }],
  ['agentOperationsPeriods.store/period', models.AgentOperationsPeriod, { storeId: 1, period: 1 }, { period: { $exists: true, $type: 'string', $ne: '' } }],
  ['agentCommissionRules.active.store/staff', models.AgentCommissionRule, { storeId: 1, staffId: 1 }, { isActive: true }],
  ['agentCommissionEntries.store/sale', models.AgentCommissionEntry, { storeId: 1, saleId: 1 }, { saleId: { $exists: true, $ne: null } }],
  ['agentCommissionSettlements.settlementNumber', models.AgentCommissionSettlement, { settlementNumber: 1 }, { settlementNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['agentStocks.store/staff/itemKey', models.AgentStock, { storeId: 1, staffId: 1, itemKey: 1 }, { staffId: { $exists: true, $ne: null }, itemKey: { $exists: true, $type: 'string', $ne: '' } }],
  ['agentSales.saleNumber', models.AgentSale, { saleNumber: 1 }, { saleNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['idempotencyRecords.store/actor/scope/key', models.IdempotencyRecord, { storeId: 1, actorId: 1, scope: 1, key: 1 }, { actorId: { $exists: true, $ne: null }, scope: { $exists: true, $type: 'string', $ne: '' }, key: { $exists: true, $type: 'string', $ne: '' } }],
  ['agentStockTransfers.transferNumber', models.AgentStockTransfer, { transferNumber: 1 }, { transferNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['franchises.franchiseNumber', models.Franchise, { franchiseNumber: 1 }, { franchiseNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['franchiseStocks.store/franchise/itemKey', models.FranchiseStock, { storeId: 1, franchiseId: 1, itemKey: 1 }, { franchiseId: { $exists: true, $ne: null }, itemKey: { $exists: true, $type: 'string', $ne: '' } }],
  ['franchiseSupplies.supplyNumber', models.FranchiseSupply, { supplyNumber: 1 }, { supplyNumber: { $exists: true, $type: 'string', $ne: '' } }],
  ['teamRooms.store/name', models.TeamRoom, { storeId: 1, name: 1 }, { name: { $exists: true, $type: 'string', $ne: '' } }],
  ['payrollExpenses.store/sourceType/sourceId', models.Expense, { storeId: 1, sourceType: 1, sourceId: 1 }, { sourceType: 'employee_payroll', sourceId: { $exists: true, $ne: null } }],
];

async function duplicateKeys(model, key, match) {
  return model.aggregate(duplicateKeyPipeline(key, match));
}

async function referenceCheck(name, model, pipeline) {
  const rows = await model.aggregate([...pipeline, { $count: 'count' }]);
  const count = rows[0]?.count || 0;
  if (count) console.error(`Reference integrity conflict(s) in ${name}: ${count}`);
  return count;
}

async function referenceTarget(name, model, field, targetModel, { unwind, match = {} } = {}) {
  const pipeline = [];
  if (unwind) pipeline.push({ $unwind: unwind });
  pipeline.push(
    { $match: { ...match, [field]: { $exists: true, $ne: null } } },
    { $lookup: { from: targetModel.collection.name, localField: field, foreignField: '_id', as: '__reference' } },
    { $match: { '__reference.0': { $exists: false } } },
  );
  return referenceCheck(name, model, pipeline);
}

async function main() {
  await connectDB();
  let failures = 0;
  for (const [name, model, key, match] of CHECKS) {
    if (!model) continue;
    const rows = await duplicateKeys(model, key, match);
    if (!rows.length) continue;
    failures += rows.length;
    console.error(`Duplicate unique-key conflict(s) in ${name}:`);
    for (const row of rows) console.error(JSON.stringify({ conflictingDocumentCount: row.count }));
  }
  failures += await referenceCheck('sessions.userId', models.Session, [
    { $lookup: { from: models.User.collection.name, localField: 'userId', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('staff.userId', models.Staff, [
    { $lookup: { from: models.User.collection.name, localField: 'userId', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('staff.roleId', models.Staff, [
    { $lookup: { from: models.Role.collection.name, localField: 'roleId', foreignField: '_id', as: 'role' } },
    { $match: { 'role.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('staff.createdBy', models.Staff, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('customers.userId', models.Customer, [
    { $match: { userId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'userId', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('permissionHistory.staffId', models.PermissionHistory, [
    { $match: { staffId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Staff.collection.name, localField: 'staffId', foreignField: '_id', as: 'staff' } },
    { $match: { 'staff.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('permissionHistory.roleId', models.PermissionHistory, [
    { $match: { roleId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Role.collection.name, localField: 'roleId', foreignField: '_id', as: 'role' } },
    { $match: { 'role.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('permissionHistory.changedBy', models.PermissionHistory, [
    { $lookup: { from: models.User.collection.name, localField: 'changedBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.customerId', models.Order, [
    { $match: { customerId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orderItems.orderId', models.OrderItem, [
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orderItems.productId', models.OrderItem, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orderItems.variantId', models.OrderItem, [
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $match: { 'variant.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('products.brandId', models.Product, [
    { $match: { brandId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Brand.collection.name, localField: 'brandId', foreignField: '_id', as: 'brand' } },
    { $match: { 'brand.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('products.categoryId', models.Product, [
    { $lookup: { from: models.Category.collection.name, localField: 'categoryId', foreignField: '_id', as: 'category' } },
    { $match: { 'category.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('products.collectionIds', models.Product, [
    { $unwind: '$collectionIds' },
    { $lookup: { from: models.Collection.collection.name, localField: 'collectionIds', foreignField: '_id', as: 'collection' } },
    { $match: { 'collection.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('products.fragrance.familyId', models.Product, [
    { $match: { 'fragrance.familyId': { $exists: true, $ne: null } } },
    { $lookup: { from: models.FragranceFamily.collection.name, localField: 'fragrance.familyId', foreignField: '_id', as: 'family' } },
    { $match: { 'family.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('products.createdBy', models.Product, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('categories.parentId', models.Category, [
    { $match: { parentId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Category.collection.name, localField: 'parentId', foreignField: '_id', as: 'parent' } },
    { $match: { 'parent.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('bundles.productId', models.Bundle, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('bundles.components.variantId', models.Bundle, [
    { $unwind: '$components' },
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'components.variantId', foreignField: '_id', as: 'variant' } },
    { $match: { 'variant.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('reviews.productId', models.Review, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('reviews.customerId', models.Review, [
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('reviews.orderId', models.Review, [
    { $match: { orderId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('reviews.moderatedBy', models.Review, [
    { $match: { moderatedBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'moderatedBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('wishlists.customerId', models.Wishlist, [
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('wishlists.productIds', models.Wishlist, [
    { $unwind: '$productIds' },
    { $lookup: { from: models.Product.collection.name, localField: 'productIds', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('variants.productId', models.ProductVariant, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('payments.orderId', models.Payment, [
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('returns.orderId', models.Return, [
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('refunds.orderId', models.Refund, [
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('refunds.returnId', models.Refund, [
    { $match: { returnId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Return.collection.name, localField: 'returnId', foreignField: '_id', as: 'return' } },
    { $match: { 'return.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('refunds.customerId', models.Refund, [
    { $match: { customerId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('coupon.usage.orderId', models.Coupon, [
    { $unwind: '$usage' },
    { $match: { 'usage.orderId': { $exists: true, $ne: null } } },
    { $lookup: { from: models.Order.collection.name, localField: 'usage.orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('inventory.variantId', models.Inventory, [
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $match: { 'variant.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('inventory.productId', models.Inventory, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('inventory.productId↔variant.productId', models.Inventory, [
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $unwind: '$variant' },
    { $match: { $expr: { $ne: ['$productId', '$variant.productId'] } } },
  ]);
  failures += await referenceCheck('inventoryTransactions.variantId', models.InventoryTransaction, [
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $match: { variant: { $eq: [] } } },
  ]);
  failures += await referenceCheck('inventoryTransactions.productId', models.InventoryTransaction, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { product: { $eq: [] } } },
  ]);
  failures += await referenceCheck('inventoryTransactions.productId↔variant.productId', models.InventoryTransaction, [
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $unwind: '$variant' },
    { $match: { $expr: { $ne: ['$productId', '$variant.productId'] } } },
  ]);
  failures += await referenceCheck('purchaseOrders.supplierId', models.PurchaseOrder, [
    { $lookup: { from: models.Supplier.collection.name, localField: 'supplierId', foreignField: '_id', as: 'supplier' } },
    { $match: { 'supplier.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('suppliers.productIds', models.Supplier, [
    { $unwind: '$productIds' },
    { $lookup: { from: models.Product.collection.name, localField: 'productIds', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('purchaseOrders.items.productId', models.PurchaseOrder, [
    { $unwind: '$items' },
    { $lookup: { from: models.Product.collection.name, localField: 'items.productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('purchaseOrders.items.variantId', models.PurchaseOrder, [
    { $unwind: '$items' },
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'items.variantId', foreignField: '_id', as: 'variant' } },
    { $match: { 'variant.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('purchaseOrders.items.productId↔variant.productId', models.PurchaseOrder, [
    { $unwind: '$items' },
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'items.variantId', foreignField: '_id', as: 'variant' } },
    { $unwind: '$variant' },
    { $match: { $expr: { $ne: ['$items.productId', '$variant.productId'] } } },
  ]);
  failures += await referenceCheck('coupons.productIds', models.Coupon, [
    { $unwind: '$productIds' },
    { $lookup: { from: models.Product.collection.name, localField: 'productIds', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('coupons.categoryIds', models.Coupon, [
    { $unwind: '$categoryIds' },
    { $lookup: { from: models.Category.collection.name, localField: 'categoryIds', foreignField: '_id', as: 'category' } },
    { $match: { 'category.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('coupons.customerIds', models.Coupon, [
    { $unwind: '$customerIds' },
    { $lookup: { from: models.Customer.collection.name, localField: 'customerIds', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('coupon.usage.customerId', models.Coupon, [
    { $unwind: '$usage' },
    { $match: { 'usage.customerId': { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'usage.customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('flashSales.productId', models.FlashSale, [
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('flashSales.variantId', models.FlashSale, [
    { $match: { variantId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $match: { 'variant.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('flashSales.productId-variant.productId', models.FlashSale, [
    { $match: { variantId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $unwind: '$variant' },
    { $match: { $expr: { $ne: ['$productId', '$variant.productId'] } } },
  ]);
  failures += await referenceCheck('campaigns.createdBy', models.Campaign, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('giftCards.issuedTo', models.GiftCard, [
    { $match: { issuedTo: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'issuedTo', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('loyaltyTransactions.customerId', models.LoyaltyTransaction, [
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('loyaltyTransactions.orderId', models.LoyaltyTransaction, [
    { $match: { orderId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('loyaltyTransactions.by', models.LoyaltyTransaction, [
    { $match: { by: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'by', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('media.uploadedBy', models.Media, [
    { $match: { uploadedBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'uploadedBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('notifications.readBy', models.Notification, [
    { $unwind: '$readBy' },
    { $lookup: { from: models.User.collection.name, localField: 'readBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('expenses.createdBy', models.Expense, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('analyticsEvents.productId', models.AnalyticsEvent, [
    { $match: { productId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Product.collection.name, localField: 'productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('analyticsEvents.customerId', models.AnalyticsEvent, [
    { $match: { customerId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('auditLogs.userId', models.AuditLog, [
    { $match: { userId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'userId', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('settings.updatedBy', models.Setting, [
    { $match: { updatedBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'updatedBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('inventoryTransactions.by', models.InventoryTransaction, [
    { $match: { by: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'by', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('purchaseOrders.createdBy', models.PurchaseOrder, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.timeline.by', models.Order, [
    { $unwind: '$timeline' },
    { $match: { 'timeline.by': { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'timeline.by', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.internalNotes.by', models.Order, [
    { $unwind: '$internalNotes' },
    { $match: { 'internalNotes.by': { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'internalNotes.by', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('returns.timeline.by', models.Return, [
    { $unwind: '$timeline' },
    { $match: { 'timeline.by': { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'timeline.by', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('carts.items.productId', models.Cart, [
    { $unwind: '$items' },
    { $match: { 'items.productId': { $exists: true, $ne: null } } },
    { $lookup: { from: models.Product.collection.name, localField: 'items.productId', foreignField: '_id', as: 'product' } },
    { $match: { 'product.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('carts.items.variantId', models.Cart, [
    { $unwind: '$items' },
    { $match: { 'items.variantId': { $exists: true, $ne: null } } },
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'items.variantId', foreignField: '_id', as: 'variant' } },
    { $match: { 'variant.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.assignedTo', models.Order, [
    { $match: { assignedTo: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'assignedTo', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.createdBy', models.Order, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orderItems.productId↔variant.productId', models.OrderItem, [
    { $lookup: { from: models.ProductVariant.collection.name, localField: 'variantId', foreignField: '_id', as: 'variant' } },
    { $unwind: '$variant' },
    { $match: { $expr: { $ne: ['$productId', '$variant.productId'] } } },
  ]);
  failures += await referenceCheck('payments.receivedBy', models.Payment, [
    { $match: { receivedBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'receivedBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('shipments.orderId', models.Shipment, [
    { $lookup: { from: models.Order.collection.name, localField: 'orderId', foreignField: '_id', as: 'order' } },
    { $match: { 'order.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('shipments.courierId', models.Shipment, [
    { $match: { courierId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Courier.collection.name, localField: 'courierId', foreignField: '_id', as: 'courier' } },
    { $match: { 'courier.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('returns.handledBy', models.Return, [
    { $match: { handledBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'handledBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('returns.createdBy', models.Return, [
    { $match: { createdBy: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('returns.assignedTo', models.Return, [
    { $match: { assignedTo: { $exists: true, $ne: null } } },
    { $lookup: { from: models.User.collection.name, localField: 'assignedTo', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('refunds.approvedBy', models.Refund, [
    { $lookup: { from: models.User.collection.name, localField: 'approvedBy', foreignField: '_id', as: 'user' } },
    { $match: { 'user.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('carts.customerId', models.Cart, [
    { $match: { customerId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('abandonedCarts.cartId', models.AbandonedCart, [
    { $match: { cartId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Cart.collection.name, localField: 'cartId', foreignField: '_id', as: 'cart' } },
    { $match: { 'cart.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('abandonedCarts.customerId', models.AbandonedCart, [
    { $match: { customerId: { $exists: true, $ne: null } } },
    { $lookup: { from: models.Customer.collection.name, localField: 'customerId', foreignField: '_id', as: 'customer' } },
    { $match: { 'customer.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.without-order-items', models.Order, [
    { $lookup: { from: models.OrderItem.collection.name, localField: '_id', foreignField: 'orderId', as: 'items' } },
    { $match: { 'items.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.without-payment', models.Order, [
    { $lookup: { from: models.Payment.collection.name, localField: '_id', foreignField: 'orderId', as: 'payments' } },
    { $match: { 'payments.0': { $exists: false } } },
  ]);
  failures += await referenceCheck('orders.multiple-payments', models.Order, [
    { $lookup: { from: models.Payment.collection.name, localField: '_id', foreignField: 'orderId', as: 'payments' } },
    { $match: { $expr: { $gt: [{ $size: '$payments' }, 1] } } },
  ]);
  failures += await referenceCheck('order.payment-status-mismatch', models.Order, [
    { $lookup: { from: models.Payment.collection.name, localField: '_id', foreignField: 'orderId', as: 'payments' } },
    { $unwind: '$payments' },
    { $match: { $expr: { $ne: ['$paymentStatus', '$payments.status'] } } },
  ]);
  // OAuth identities are an array-backed compound unique index. Unwind provider entries and
  // count distinct users so repeated keys within one user document are not falsely reported.
  const duplicateOAuthPairs = await models.User.aggregate(oauthProviderDuplicatePipeline());
  if (duplicateOAuthPairs.length) {
    failures += duplicateOAuthPairs.length;
    console.error('Duplicate unique-key conflict(s) in users.oauthProviders.provider/providerUserId:');
    for (const row of duplicateOAuthPairs) console.error(JSON.stringify({ conflictingUserDocumentCount: row.userIds.length }));
  }

  // Employee & agent operations references. These run read-only and report counts only.
  const operationReferences = [
    ['employeeSalaryRules.staffId', models.EmployeeSalaryRule, 'staffId', models.Staff],
    ['employeeSalaryRules.createdBy', models.EmployeeSalaryRule, 'createdBy', models.User],
    ['employeeSalaryRules.updatedBy', models.EmployeeSalaryRule, 'updatedBy', models.User],
    ['employeePayrollRuns.createdBy', models.EmployeePayrollRun, 'createdBy', models.User],
    ['employeePayrollRuns.approvedBy', models.EmployeePayrollRun, 'approvedBy', models.User],
    ['employeePayrollRuns.items.staffId', models.EmployeePayrollRun, 'items.staffId', models.Staff, { unwind: '$items' }],
    ['employeePayrollRuns.items.salaryRuleId', models.EmployeePayrollRun, 'items.salaryRuleId', models.EmployeeSalaryRule, { unwind: '$items' }],
    ['employeePayrollPayments.runId', models.EmployeePayrollPayment, 'runId', models.EmployeePayrollRun],
    ['employeePayrollPayments.staffId', models.EmployeePayrollPayment, 'staffId', models.Staff],
    ['employeePayrollPayments.paidBy', models.EmployeePayrollPayment, 'paidBy', models.User],
    ['employeeAttendance.staffId', models.EmployeeAttendance, 'staffId', models.Staff],
    ['employeeAttendance.createdBy', models.EmployeeAttendance, 'createdBy', models.User],
    ['employeeAttendance.updatedBy', models.EmployeeAttendance, 'updatedBy', models.User],
    ['employeeLeaveRequests.staffId', models.EmployeeLeaveRequest, 'staffId', models.Staff],
    ['employeeLeaveRequests.createdBy', models.EmployeeLeaveRequest, 'createdBy', models.User],
    ['employeeLeaveRequests.reviewedBy', models.EmployeeLeaveRequest, 'reviewedBy', models.User],
    ['employeeLeaveRequests.cancelledBy', models.EmployeeLeaveRequest, 'cancelledBy', models.User],
    ['employeeLeaveBalances.staffId', models.EmployeeLeaveBalance, 'staffId', models.Staff],
    ['employeeLeaveBalances.createdBy', models.EmployeeLeaveBalance, 'createdBy', models.User],
    ['employeeLeaveBalances.updatedBy', models.EmployeeLeaveBalance, 'updatedBy', models.User],
    ['employeeHolidays.createdBy', models.EmployeeHoliday, 'createdBy', models.User],
    ['employeeHolidays.updatedBy', models.EmployeeHoliday, 'updatedBy', models.User],
    ['employeeShifts.createdBy', models.EmployeeShift, 'createdBy', models.User],
    ['employeeShifts.updatedBy', models.EmployeeShift, 'updatedBy', models.User],
    ['employeeShiftAssignments.staffId', models.EmployeeShiftAssignment, 'staffId', models.Staff],
    ['employeeShiftAssignments.shiftId', models.EmployeeShiftAssignment, 'shiftId', models.EmployeeShift],
    ['employeeShiftAssignments.createdBy', models.EmployeeShiftAssignment, 'createdBy', models.User],
    ['agentStocks.staffId', models.AgentStock, 'staffId', models.Staff],
    ['agentStockRequests.staffId', models.AgentStockRequest, 'staffId', models.Staff],
    ['agentStockRequests.reviewedBy', models.AgentStockRequest, 'reviewedBy', models.User],
    ['agentStockRequests.createdBy', models.AgentStockRequest, 'createdBy', models.User],
    ['agentStockMovements.staffId', models.AgentStockMovement, 'staffId', models.Staff],
    ['agentStockMovements.by', models.AgentStockMovement, 'by', models.User],
    ['agentSales.staffId', models.AgentSale, 'staffId', models.Staff],
    ['agentSales.createdBy', models.AgentSale, 'createdBy', models.User],
    ['agentStockTransfers.fromStaffId', models.AgentStockTransfer, 'fromStaffId', models.Staff],
    ['agentStockTransfers.toStaffId', models.AgentStockTransfer, 'toStaffId', models.Staff],
    ['agentStockTransfers.createdBy', models.AgentStockTransfer, 'createdBy', models.User],
    ['agentStockTransfers.decidedBy', models.AgentStockTransfer, 'decidedBy', models.User],
    ['franchises.agentStaffId', models.Franchise, 'agentStaffId', models.Staff],
    ['franchises.createdBy', models.Franchise, 'createdBy', models.User],
    ['franchiseStocks.franchiseId', models.FranchiseStock, 'franchiseId', models.Franchise],
    ['franchiseStocks.agentStaffId', models.FranchiseStock, 'agentStaffId', models.Staff],
    ['franchiseSupplies.franchiseId', models.FranchiseSupply, 'franchiseId', models.Franchise],
    ['franchiseSupplies.agentStaffId', models.FranchiseSupply, 'agentStaffId', models.Staff],
    ['franchiseSupplies.createdBy', models.FranchiseSupply, 'createdBy', models.User],
    ['franchiseSupplies.payments.receivedBy', models.FranchiseSupply, 'payments.receivedBy', models.User, { unwind: '$payments' }],
    ['teamRooms.createdBy', models.TeamRoom, 'createdBy', models.User],
    ['teamRooms.members', models.TeamRoom, 'members', models.Staff, { unwind: '$members' }],
    ['teamMessages.roomId', models.TeamMessage, 'roomId', models.TeamRoom],
    ['teamMessages.authorStaffId', models.TeamMessage, 'authorStaffId', models.Staff],
    ['teamMessages.pinnedBy', models.TeamMessage, 'pinnedBy', models.User],
    ['agentCommissionRules.staffId', models.AgentCommissionRule, 'staffId', models.Staff],
    ['agentCommissionRules.createdBy', models.AgentCommissionRule, 'createdBy', models.User],
    ['agentCommissionRules.updatedBy', models.AgentCommissionRule, 'updatedBy', models.User],
    ['agentCommissionEntries.saleId', models.AgentCommissionEntry, 'saleId', models.AgentSale],
    ['agentCommissionEntries.staffId', models.AgentCommissionEntry, 'staffId', models.Staff],
    ['agentCommissionEntries.ruleId', models.AgentCommissionEntry, 'ruleId', models.AgentCommissionRule],
    ['agentCommissionEntries.settlementId', models.AgentCommissionEntry, 'settlementId', models.AgentCommissionSettlement],
    ['agentCommissionSettlements.staffId', models.AgentCommissionSettlement, 'staffId', models.Staff],
    ['agentCommissionSettlements.entryIds', models.AgentCommissionSettlement, 'entryIds', models.AgentCommissionEntry, { unwind: '$entryIds' }],
    ['agentCommissionSettlements.settledBy', models.AgentCommissionSettlement, 'settledBy', models.User],
    ['agentOperationsPeriods.closedBy', models.AgentOperationsPeriod, 'closedBy', models.User],
    ['payrollExpenses.sourceId', models.Expense, 'sourceId', models.EmployeePayrollPayment, { match: { sourceType: 'employee_payroll' } }],
  ];
  for (const [name, model, field, target, options] of operationReferences) {
    failures += await referenceTarget(name, model, field, target, options || {});
  }

  if (failures) throw new Error(`Index/reference preflight failed: ${failures} conflict(s) detected. Resolve them before npm run db:indexes.`);
  console.log('Index preflight OK: no duplicate values for declared unique indexes.');
}

main()
  .catch((err) => { console.error(err.message || err); process.exitCode = 1; })
  .finally(async () => { await mongoose.disconnect().catch(() => {}); });
