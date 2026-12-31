// Single source of truth shared by models, seed, middleware and the admin permission center.
const MODULES = [
  'dashboard','analytics','websiteAnalytics','salesAnalytics','productAnalytics','customerAnalytics','reports',
  'products','categories','collections','brands','inventory','suppliers','purchaseOrders',
  'orders','shipping','payments','returns','refunds','customers','carts','wishlists','abandonedCarts','reviews',
  'coupons','flashSales','giftBoxes','giftCards','loyalty','campaigns',
  'homepage','navigation','banners','pages','faq','announcements','seo',
  'finance','expenses','profit',
  'staff','roles','permissions','accessScope','temporaryAccess','sessions','auditLogs','security',
  'agentInventory','agentSales','stockTransfers','franchises','franchiseSupplies','teamRoom','agentCommissions','businessPeriods','employeePayroll','employeeAttendance','leaveRequests','leaveBalances','workCalendar','shiftSchedules',
  'notifications','email','whatsapp','tracking','backup','settings','referrals','influencerRequests','commissions',
];
const ACTIONS = [
  'view','create','edit','delete','restore','export','import','approve','reject','publish','archive',
  'managePrice','manageStock','manageImages','manageSeo','refund','changeStatus','receive',
];
const SCOPES = ['all','assigned','createdByMe','cities','categories','products','stores'];

// These always require re-authentication and an immutable audit event.
const HIGH_RISK = [
  'products.delete','customers.delete','refunds.refund','orders.refund','products.managePrice','inventory.manageStock',
  'customers.export','orders.export','staff.edit','roles.edit','permissions.edit','payments.edit','security.edit','settings.edit',
  'staff.create','staff.delete','roles.create','roles.delete','temporaryAccess.create','sessions.delete','backup.export','referrals.create','referrals.edit','commissions.edit',
  'agentInventory.approve','agentInventory.manageStock','agentSales.edit','stockTransfers.approve','stockTransfers.reject',
  'agentCommissions.create','agentCommissions.edit','agentCommissions.approve','businessPeriods.approve','employeePayroll.create','employeePayroll.edit','employeePayroll.approve','employeeAttendance.edit','leaveRequests.approve','leaveBalances.edit','workCalendar.create','workCalendar.edit','shiftSchedules.create','shiftSchedules.edit',
  'franchises.delete','franchiseSupplies.approve','websiteAnalytics.export','salesAnalytics.export','productAnalytics.export','customerAnalytics.export',
];
const RESTRICTABLE_FIELDS = [
  'customer.phone','customer.address','order.paymentDetails','product.costPrice','order.profit','order.internalNotes',
];
const ROLE_LEVEL = { owner: 100, superAdmin: 90, admin: 70, manager: 50, staff: 10 };

const ORDER_STATUSES = ['New','Confirmed','Processing','Packed','Shipped','Out For Delivery','Delivered','Cancelled','Return Requested','Returned','Refunded'];
const PAYMENT_STATUSES = ['Pending','Paid','Failed','Refunded','Partially Refunded'];
const PAYMENT_METHODS = ['COD','BANK_TRANSFER'];
const PRODUCT_STATUSES = ['Draft','Active','Inactive','Out of Stock','Archived'];
const STOCK_TX_TYPES = ['opening','restock','order','order_cancel','damaged','adjustment','return','po_receive'];
const RETURN_STATUSES = ['Pending','Approved','Rejected','Received','Refunded','Cancelled'];
const RETURN_REASONS = ['Wrong Product','Damaged','Not Satisfied','Other'];
const RETURN_CONDITIONS = ['Resellable','Damaged'];
const REFUND_METHODS = ['Bank Transfer','Cash','Other'];

module.exports = {
  MODULES, ACTIONS, SCOPES, HIGH_RISK, RESTRICTABLE_FIELDS, ROLE_LEVEL,
  ORDER_STATUSES, PAYMENT_STATUSES, PAYMENT_METHODS, PRODUCT_STATUSES, STOCK_TX_TYPES,
  RETURN_STATUSES, RETURN_REASONS, RETURN_CONDITIONS, REFUND_METHODS,
};
