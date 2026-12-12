const test = require('node:test');
const assert = require('node:assert/strict');
const { weightedAverageCost } = require('../services/employeeOpsMath');

test('first stock receipt sets the agent cost to the approved price', () => {
  assert.equal(weightedAverageCost(0, 0, 2, 1800), 1800);
});

test('later receipts blend the existing and incoming stock costs by quantity', () => {
  assert.equal(weightedAverageCost(2, 1800, 2, 2000), 1900);
  assert.equal(weightedAverageCost(3, 1700, 1, 1900), 1750);
});

test('zero or invalid quantities do not create a phantom cost', () => {
  assert.equal(weightedAverageCost(0, 0, 0, 1900), 0);
  assert.equal(weightedAverageCost(-2, 1900, 0, 1900), 0);
});
