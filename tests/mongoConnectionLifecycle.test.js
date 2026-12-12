import test from "node:test";
import assert from "node:assert/strict";
import { MongoConnectionLifecycle } from "../cloudflare/mongo-connection-lifecycle.js";

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("closes the MongoDB client after a completed request", async () => {
  let closes = 0;
  const lifecycle = new MongoConnectionLifecycle({
    closeConnection: async () => { closes += 1; }
  });

  const result = await lifecycle.run(async () => "ok");
  assert.equal(result, "ok");
  assert.equal(closes, 1);
  assert.equal(lifecycle.active, 0);
});

test("keeps the shared client open until all concurrent requests finish", async () => {
  let closes = 0;
  const lifecycle = new MongoConnectionLifecycle({
    closeConnection: async () => { closes += 1; }
  });
  const firstGate = deferred();
  const secondGate = deferred();
  const firstStarted = deferred();
  const secondStarted = deferred();

  const first = lifecycle.run(async () => {
    firstStarted.resolve();
    await firstGate.promise;
    return "first";
  });
  const second = lifecycle.run(async () => {
    secondStarted.resolve();
    await secondGate.promise;
    return "second";
  });

  await Promise.all([firstStarted.promise, secondStarted.promise]);
  firstGate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closes, 0);

  secondGate.resolve();
  assert.deepEqual(await Promise.all([first, second]), ["first", "second"]);
  assert.equal(closes, 1);
});

test("serializes a new request behind an in-progress connection close", async () => {
  const closeGate = deferred();
  const closeStarted = deferred();
  const operationStarted = deferred();
  const events = [];
  const lifecycle = new MongoConnectionLifecycle({
    closeConnection: async () => {
      events.push("close-start");
      closeStarted.resolve();
      await closeGate.promise;
      events.push("close-end");
    }
  });

  const first = lifecycle.run(async () => "first");
  await closeStarted.promise;
  const second = lifecycle.run(async () => {
    events.push("second-start");
    operationStarted.resolve();
    return "second";
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.includes("second-start"), false);
  closeGate.resolve();
  await Promise.all([first, second, operationStarted.promise]);
  assert.deepEqual(events, ["close-start", "close-end", "second-start", "close-start", "close-end"]);
});

test("closes after a failed operation and preserves its original error", async () => {
  let closes = 0;
  const failure = new Error("request failed");
  const lifecycle = new MongoConnectionLifecycle({
    closeConnection: async () => { closes += 1; }
  });

  await assert.rejects(lifecycle.run(async () => { throw failure; }), failure);
  assert.equal(closes, 1);
});

test("reports a close failure without masking a successful operation", async () => {
  const closeFailure = new Error("close failed");
  let reported;
  const lifecycle = new MongoConnectionLifecycle({
    closeConnection: async () => { throw closeFailure; },
    onCloseError: (error) => { reported = error; }
  });

  assert.equal(await lifecycle.run(async () => "ok"), "ok");
  assert.equal(reported, closeFailure);
  assert.equal(lifecycle.closing, null);
});
