'use strict';

const { PurchaseReward, PurchaseRewardChallenge } = require('../database/models');

// Production disables Mongoose autoIndex. Reward records are written by delivery
// hooks as well as the privilege API, so explicitly provision only these two
// collections before their first read/write. The unique order/store index is
// backed by the duplicate-key preflight in database/indexes/preflight.js.
function createPurchaseRewardIndexEnsurer(models) {
  let ready = null;
  return function ensurePurchaseRewardIndexes() {
    if (!ready) {
      ready = Promise.all([
        models.PurchaseReward.createIndexes(),
        models.PurchaseRewardChallenge.createIndexes(),
      ]).catch((error) => {
        ready = null;
        throw error;
      });
    }
    return ready;
  };
}

const ensurePurchaseRewardIndexes = createPurchaseRewardIndexEnsurer({
  PurchaseReward,
  PurchaseRewardChallenge,
});

module.exports = { createPurchaseRewardIndexEnsurer, ensurePurchaseRewardIndexes };
