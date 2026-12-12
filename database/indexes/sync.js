// Production runs with autoIndex:false (see connection.js). Run `npm run db:indexes` after schema changes.
require('dotenv').config();
const mongoose = require('mongoose');
const { isDeepStrictEqual } = require('node:util');
const { connectDB } = require('../connection');
const models = require('../models');

function indexName(keys, options = {}) {
  return options.name || Object.entries(keys).map(([field, direction]) => `${field}_${direction}`).join('_');
}

function hasIndexOptionDrift(existing, desired) {
  const keysMatch = isDeepStrictEqual(existing.key, desired.keys);
  if (!keysMatch) return false;
  const options = desired.options || {};
  // These options cannot be altered in-place by MongoDB. Reconcile only an
  // exact same-key index whose persisted definition differs from the schema.
  return ['unique', 'sparse', 'expireAfterSeconds', 'partialFilterExpression', 'collation']
    .some((key) => !isDeepStrictEqual(existing[key] ?? null, options[key] ?? null));
}

(async () => {
  await connectDB();
  const dbName = mongoose.connection.name;
  const isIsolatedPreview = dbName === 'afsana_preview_employee_ops';

  if (isIsolatedPreview) {
    // Reconcile legacy same-name/same-key indexes whose options no longer
    // match the declared schema. This handles old non-unique indexes when a
    // schema now requires uniqueness/sparsity/TTL/partial filters. Never run
    // this cleanup against production or any other database.
    for (const [modelName, mdl] of Object.entries(models)) {
      if (!mdl || !mdl.schema || !mdl.collection) continue;
      const existingIndexes = await mdl.collection.indexes().catch((error) => {
        if (error.codeName === 'NamespaceNotFound' || error.code === 26) return [];
        throw error;
      });
      for (const [keys, options] of mdl.schema.indexes()) {
        const name = indexName(keys, options);
        const existing = existingIndexes.find((idx) => idx.name === name);
        if (existing && hasIndexOptionDrift(existing, { keys, options })) {
          await mdl.collection.dropIndex(name);
          console.log(`reconciled legacy staging index: ${modelName}.${name}`);
        }
      }
    }
  }

  const { Customer } = models;
  const duplicates = await Customer.aggregate([
    { $match: { phone: { $exists: true, $type: 'string', $ne: '' } } },
    { $group: { _id: { storeId: '$storeId', phone: '$phone' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]);
  if (duplicates.length) throw new Error(`Cannot sync indexes: ${duplicates.length} duplicate customer phone/store key(s) exist.`);

  for (const [name, mdl] of Object.entries(models)) {
    // createIndexes is intentionally used instead of syncIndexes: outside the
    // isolated preview reconciliation above, existing indexes are never dropped.
    if (mdl && mdl.createIndexes) { await mdl.createIndexes(); console.log('indexes ensured:', name); }
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
