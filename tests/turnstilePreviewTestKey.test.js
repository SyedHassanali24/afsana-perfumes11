'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyTurnstile } = require('../services/turnstile');

const DUMMY_SECRET = '1x0000000000000000000000000000000AA';
const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

test('official Turnstile dummy response is accepted only in isolated Preview', async () => {
  const previous = process.env.AFSANA_ENVIRONMENT;
  const fetchImpl = async (_url, options) => {
    const payload = new URLSearchParams(options.body);
    assert.equal(payload.get('secret'), DUMMY_SECRET);
    assert.equal(payload.get('response'), DUMMY_TOKEN);
    return {
      ok: true,
      async json() { return { success: true, hostname: 'example.com' }; },
    };
  };

  try {
    process.env.AFSANA_ENVIRONMENT = 'preview';
    const result = await verifyTurnstile({
      token: DUMMY_TOKEN, action: 'staff_login', hostname: 'preview-worker.example.workers.dev',
      secret: DUMMY_SECRET, fetchImpl,
    });
    assert.equal(result.success, true);

    process.env.AFSANA_ENVIRONMENT = 'production';
    await assert.rejects(() => verifyTurnstile({
      token: DUMMY_TOKEN, action: 'staff_login', hostname: 'afsanaperfumes.store',
      secret: DUMMY_SECRET, fetchImpl,
    }), /Security check failed/);
  } finally {
    if (previous === undefined) delete process.env.AFSANA_ENVIRONMENT;
    else process.env.AFSANA_ENVIRONMENT = previous;
  }
});
