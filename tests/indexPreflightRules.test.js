const test = require('node:test');
const assert = require('node:assert/strict');
const { duplicateKeyPipeline } = require('../database/indexes/preflightRules');

test('unique index preflight groups by actual field values, not index directions', () => {
  const pipeline = duplicateKeyPipeline(
    { phone: 1, storeId: 1 },
    { phone: { $exists: true, $ne: '' } },
  );
  assert.deepEqual(pipeline[1].$group._id, {
    key0: '$phone',
    key1: '$storeId',
  });
  assert.deepEqual(pipeline[1].$group.count, { $sum: 1 });
  assert.deepEqual(pipeline[2].$match, { count: { $gt: 1 } });
});

test('unique index preflight supports nested indexed paths', () => {
  const pipeline = duplicateKeyPipeline({ 'employee.staffId': 1, date: 1 }, {});
  assert.deepEqual(pipeline[1].$group._id, {
    key0: '$employee.staffId',
    key1: '$date',
  });
});

test('unique index preflight rejects an empty index specification', () => {
  assert.throws(() => duplicateKeyPipeline({}, {}), /at least one field/);
});

test('OAuth provider preflight checks cross-user duplicates without flagging same-user repeats', () => {
  const { oauthProviderDuplicatePipeline } = require('../database/indexes/preflightRules');
  const pipeline = oauthProviderDuplicatePipeline();
  assert.deepEqual(pipeline[0], { $unwind: '$oauthProviders' });
  assert.deepEqual(pipeline[1].$match.$or, [
    { 'oauthProviders.provider': { $exists: true } },
    { 'oauthProviders.providerUserId': { $exists: true } },
  ]);
  assert.deepEqual(pipeline[2].$group._id, {
    provider: '$oauthProviders.provider',
    providerUserId: '$oauthProviders.providerUserId',
  });
  assert.deepEqual(pipeline[2].$group.userIds, { $addToSet: '$_id' });
  assert.deepEqual(pipeline[3].$match.$expr.$gt, [{ $size: '$userIds' }, 1]);
});
