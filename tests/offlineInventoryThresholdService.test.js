const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const state = { before: null, exists: true, update: null, audit: [], idempotency: [], tx: null };

const Inventory = {
  async findOneAndUpdate(filter, update, options) {
    state.update = { filter, update, options };
    return state.before;
  },
  exists(filter) {
    state.existsFilter = filter;
    return { session: async (session) => { state.existsSession = session; return state.exists; } };
  },
};

const stubs = [
  ["database/models/index.js", { Inventory, InventoryTransaction: {}, ProductVariant: {}, Notification: {} }],
  ["middleware/errors.js", {
    E: {
      badRequest: (message) => Object.assign(new Error(message), { status: 400, code: "BAD_REQUEST" }),
      notFound: (message) => Object.assign(new Error(message), { status: 404, code: "NOT_FOUND" }),
      conflict: (message, details, code = "CONFLICT") => Object.assign(new Error(message), { status: 409, code, details }),
    },
  }],
  ["services/tx.js", {
    withTx: async (fn) => {
      const session = { transaction: "test-session" };
      state.tx = session;
      return fn(session);
    },
  }],
  ["services/audit.js", { audit: async (ctx, entry, session) => { state.audit.push({ ctx, entry, session }); } }],
  ["middleware/permissions.js", { scopeFilter: () => ({ storeId: "main" }) }],
  ["services/notificationService.js", { notifyAdmin: async () => {} }],
  ["services/idempotency.js", {
    withIdempotency: async (options, execute) => {
      state.idempotency.push(options);
      return execute({ transaction: "idempotency-session" });
    },
  }],
];

for (const [relativePath, exports] of stubs) {
  const filename = require.resolve(path.join(ROOT, relativePath));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const { setLowStockThreshold } = require("../services/inventoryService");
const actorId = "507f1f77bcf86cd799439011";
const variantId = "507f1f77bcf86cd799439022";
const expectedUpdatedAt = new Date("2026-12-10T09:00:00.000Z");
const context = { user: { _id: actorId, storeId: "main" }, ip: "127.0.0.1" };

function reset() {
  state.before = { lowStockThreshold: 5, updatedAt: expectedUpdatedAt };
  state.exists = true;
  state.update = null;
  state.audit = [];
  state.idempotency = [];
  state.tx = null;
}

test("versioned threshold edit uses idempotency, optimistic locking and transactional audit", async () => {
  reset();
  const result = await setLowStockThreshold(
    context,
    { variantId, lowStockThreshold: 12, expectedUpdatedAt },
    { stores: ["main"] },
    "threshold-edit-20261210",
  );

  assert.equal(result.lowStockThreshold, 12);
  assert.ok(result.updatedAt instanceof Date);
  assert.ok(result.updatedAt.getTime() > expectedUpdatedAt.getTime());
  assert.equal(state.idempotency.length, 1);
  assert.equal(state.idempotency[0].scope, `inventory-threshold:${variantId}`);
  assert.equal(state.idempotency[0].key, "threshold-edit-20261210");
  assert.equal(String(state.idempotency[0].actorId), actorId);
  assert.equal(state.idempotency[0].payload.expectedUpdatedAt, expectedUpdatedAt.toISOString());
  assert.equal(state.update.filter.variantId, variantId);
  assert.equal(state.update.filter.updatedAt.getTime(), expectedUpdatedAt.getTime());
  assert.equal(state.update.update.$set.lowStockThreshold, 12);
  assert.equal(state.update.options.session.transaction, "idempotency-session");
  assert.equal(state.update.options.timestamps, false);
  assert.equal(state.audit.length, 1);
  assert.equal(state.audit[0].entry.action, "inventory.threshold_changed");
  assert.equal(state.audit[0].entry.oldValue.lowStockThreshold, 5);
  assert.equal(state.audit[0].entry.newValue.lowStockThreshold, 12);
  assert.equal(state.audit[0].session.transaction, "idempotency-session");
});

test("stale inventory version returns a conflict and does not write an audit entry", async () => {
  reset();
  state.before = null;
  await assert.rejects(
    () => setLowStockThreshold(context, { variantId, lowStockThreshold: 12, expectedUpdatedAt }, {}, "threshold-stale-2026"),
    (error) => error.status === 409 && error.code === "STALE_WRITE",
  );
  assert.equal(state.audit.length, 0);
  assert.ok(state.existsFilter);
});

test("missing idempotency key or invalid version is rejected before opening a transaction", async () => {
  reset();
  await assert.rejects(
    () => setLowStockThreshold(context, { variantId, lowStockThreshold: 12, expectedUpdatedAt }, {}, ""),
    (error) => error.status === 400,
  );
  await assert.rejects(
    () => setLowStockThreshold(context, { variantId, lowStockThreshold: 12, expectedUpdatedAt: "not-a-date" }, {}, "threshold-invalid-01"),
    (error) => error.status === 400,
  );
  assert.equal(state.idempotency.length, 0);
  assert.equal(state.tx, null);
});
