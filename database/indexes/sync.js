// Production runs with autoIndex:false (see connection.js). Run `npm run db:indexes` after schema changes.
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDB } = require('../connection');
const models = require('../models');

(async () => {
  await connectDB();
  const { Customer } = models;
  const duplicates = await Customer.aggregate([
    { $match: { phone: { $exists: true, $type: 'string', $ne: '' } } },
    { $group: { _id: { storeId: '$storeId', phone: '$phone' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]);
  if (duplicates.length) throw new Error(`Cannot sync indexes: ${duplicates.length} duplicate customer phone/store key(s) exist.`);
  // A legacy non-unique Cart.customerId_1 index was created by the path-level
  // index:true declaration before the unique sparse schema index was introduced.
  // Reconcile this one known conflict only in the isolated preview database.
  const dbName = mongoose.connection.name;
  if (dbName === 'afsana_preview_employee_ops') {
    const cartIndexes = await models.Cart.collection.indexes();
    const legacyCartCustomerIndex = cartIndexes.find((idx) =>
      idx.name === 'customerId_1' &&
      idx.key && idx.key.customerId === 1 &&
      idx.unique !== true
    );
    if (legacyCartCustomerIndex) {
      await models.Cart.collection.dropIndex('customerId_1');
      console.log('removed legacy non-unique staging index: Cart.customerId_1');
    }
  }
  for (const [name, mdl] of Object.entries(models)) {
    // createIndexes is intentionally used instead of syncIndexes: outside the isolated
    // staging repair above, existing indexes are never dropped automatically.
    if (mdl && mdl.createIndexes) { await mdl.createIndexes(); console.log('indexes ensured:', name); }
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
