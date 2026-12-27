import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './worker.mjs';

test('Bearer and X-API-Key preserve precedence and separate inbox and sending credentials', async (t) => {
  const { mf, calls } = await fixture({ SEND_SECRET: 'outbound-test' });
  t.after(() => mf.dispose());
  const status = async (headers, method = 'GET') => {
    const path = method === 'POST' ? '/api/send' : '/api/mail/config';
    return (await mf.dispatchFetch('http://localhost' + path, { method, headers })).status;
  };

  assert.equal(await status({ 'X-API-Key': 'inbox' }), 200);
  assert.equal(await status({ Authorization: 'Bearer  inbox' }), 200);
  assert.equal(await status({ Authorization: 'Basic ignored', 'X-API-Key': 'inbox' }), 200);
  assert.equal(await status({ Authorization: 'Bearer other', 'X-API-Key': 'inbox' }), 401);
  assert.equal(await status({ 'X-API-Key': 'outbound-test' }), 401);
  assert.equal(await status({}), 401);
  assert.equal(await status({ Authorization: 'Bearer inbox' }, 'POST'), 401);
  // Sending is disabled on the fixture: authorized requests reach the mail guard.
  assert.equal(await status({ 'X-API-Key': 'outbound-test' }, 'POST'), 403);
  assert.equal(calls.length, 0);
});
