'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPurchaseRewardIndexEnsurer } = require('../services/purchaseRewardIndexes');

test('purchase reward indexes are created once for concurrent callers', async () => {
  let rewardCalls = 0;
  let challengeCalls = 0;
  const ensure = createPurchaseRewardIndexEnsurer({
    PurchaseReward: { createIndexes: async () => { rewardCalls += 1; } },
    PurchaseRewardChallenge: { createIndexes: async () => { challengeCalls += 1; } },
  });

  await Promise.all([ensure(), ensure(), ensure()]);
  await ensure();

  assert.equal(rewardCalls, 1);
  assert.equal(challengeCalls, 1);
});

test('failed index creation can be retried on the next request', async () => {
  let attempts = 0;
  const ensure = createPurchaseRewardIndexEnsurer({
    PurchaseReward: { createIndexes: async () => { attempts += 1; if (attempts === 1) throw new Error('temporary index failure'); } },
    PurchaseRewardChallenge: { createIndexes: async () => {} },
  });

  await assert.rejects(ensure(), /temporary index failure/);
  await ensure();
  assert.equal(attempts, 2);
});
