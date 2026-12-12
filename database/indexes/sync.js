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
  return ['unique', 'sparse', 'expireAfterSeconds', 'partialFilterExpression', 'collation']
    .some((key) => !isDeepStrictEqual(existing[key] ?? null, options[key] ?? null));
}

(async () => {
  await connectDB();
  const dbName = mongoose.connection.name;
  const isIsolatedPreview = dbName === 'afsana_preview_employee_ops';
  console.log(`Connected to database: ${dbName}`);

  if (isIsolatedPreview) {
    // Reconcile legacy same-name/same-key indexes only in the isolated Preview DB.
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
          console.log(`Reconciling staging index: ${modelName}.${name}`);
          await mdl.collection.dropIndex(name);
          console.log(`Reconciled staging index: ${modelName}.${name}`);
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

  // Work in small batches: different collections can build indexes concurrently,
  // while a bounded batch size avoids overwhelming the shared Atlas cluster.
  // De-duplicate model aliases by physical collection name.
  const collections = new Map();
  for (const [name, mdl] of Object.entries(models)) {
    if (mdl && mdl.createIndexes && mdl.collection?.name && !collections.has(mdl.collection.name)) {
      collections.set(mdl.collection.name, { name, mdl });
    }
  }
  const tasks = [...collections.values()];
  const batchSize = 4;
  console.log(`Ensuring indexes for ${tasks.length} collections in batches of ${batchSize}.`);
  for (let offset = 0; offset < tasks.length; offset += batchSize) {
    const batch = tasks.slice(offset, offset + batchSize);
    const results = await Promise.allSettled(batch.map(async ({ name, mdl }) => {
      console.log(`Starting index sync: ${name} (${mdl.collection.name})`);
      await mdl.createIndexes();
      console.log(`Indexes ensured: ${name} (${mdl.collection.name})`);
    }));
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length) {
      for (const failure of failures) console.error('Index sync failure:', failure.reason?.message || failure.reason);
      throw new Error(`Index sync failed for ${failures.length} collection(s) in batch starting at ${offset + 1}.`);
    }
    console.log(`Index sync batch complete: ${Math.min(offset + batch.length, tasks.length)}/${tasks.length} collections.`);
  }
  await mongoose.disconnect();
  console.log('Index synchronization complete.');
})().catch(async (e) => {
  console.error(e.message || e);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
