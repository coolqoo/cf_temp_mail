import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './worker.mjs';

async function setup(t) {
  const app = await fixture();
  t.after(() => app.mf.dispose());
  return app;
}

async function json(api, path) {
  const response = await api(path);
  assert.equal(response.status, 200);
  return response.json();
}

const receive = (api, headers) => api('/fixture/incoming', {
  method: 'POST',
  headers: { 'x-fixture-envelope-to': 'ShOp@Example.COM' },
  body: [
    'From: Customer <customer@example.net>', 'To: Brand <public@example.org>',
    'Date: Thu, 01 Jan 1970 00:00:00 +0000',
    ...headers, '', 'Hello',
  ].join('\r\n'),
});

const identity = ['Message-ID: <child@example.net>', 'In-Reply-To: <parent@example.net>',
  'References: <root@example.net>'];

test('envelope lookup keeps the full reply chain and uses receipt time, not MIME Date', async (t) => {
  const { api } = await setup(t);
  assert.equal((await receive(api, identity)).status, 200);
  const filter = '/api/emails?address=SHOP%40example.com&since=2000-01-01T00:00:00Z';
  const { items, total } = await json(api, filter);
  assert.equal(total, 1);
  const detail = await json(api, '/api/emails/' + items[0].id);
  for (const row of [items[0], detail]) {
    assert.equal(row.address, 'shop@example.com');
    assert.equal(row.toAddress, 'Brand <public@example.org>');
    assert.equal(row.messageId, '<child@example.net>');
    assert.equal(row.inReplyTo, '<parent@example.net>');
    assert.deepEqual(row.references, ['<root@example.net>', '<parent@example.net>']);
  }
  // receivedAt is an exclusive boundary even for a single millisecond.
  assert.equal((await json(api, '/api/emails?since=' + encodeURIComponent(detail.receivedAt))).total, 0);
  assert.equal((await json(api, '/api/emails?to_address=shop%40example.com')).total, 0);
  assert.equal((await json(api, '/api/emails?to_address=' + encodeURIComponent(detail.toAddress))).total, 1);
});

test('address and since compose, use the case-insensitive range index, and filter before pagination', async (t) => {
  const { db, api } = await setup(t);
  const insert = db.prepare('INSERT INTO emails (id, address, to_address, sender, received_at, is_read) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [id, address, minute, isRead] of [
    ['boundary', 'SHOP@example.com', '00', 0], ['one', 'Shop@EXAMPLE.com', '01', 0],
    ['two', 'shop@example.com', '02', 0], ['read', 'shop@example.com', '03', 1],
    ['other', 'other@example.com', '03', 0],
  ]) {
    await insert.bind(id, address, 'Other <other@example.com>', 'customer@example.org', `2026-01-01T00:${minute}:00.000Z`, isRead).run();
  }
  const path = '/api/emails?address=shop%40example.com&since=2026-01-01T08%3A00%3A00%2B08%3A00&unread=true&pageSize=1';
  const first = await json(api, path);
  assert.equal(first.total, 2);
  assert.equal(first.totalPages, 2);
  assert.equal(first.items[0].id, 'two');
  assert.equal((await json(api, path + '&page=2')).items[0].id, 'one');
  assert.equal((await json(api, path + '&to_address=shop%40example.com')).total, 0);
  for (const query of ['address=', 'address=invalid', 'since=', 'since=invalid', 'since=2026-02-30T12:00:00Z', 'since=2026-01-01T00:00:00']) {
    assert.equal((await api('/api/emails?' + query)).status, 400, query);
  }
  const plan = await db.prepare('EXPLAIN QUERY PLAN SELECT id FROM emails WHERE address COLLATE NOCASE = ? AND received_at > ? ORDER BY received_at DESC, rowid ASC LIMIT 21')
    .bind('shop@example.com', '2026-01-01T00:00:00.000Z').all();
  assert.ok(plan.results.some(row => /SEARCH emails USING INDEX idx_emails_envelope_received/.test(row.detail)));
  assert.ok(plan.results.every(row => !/TEMP B-TREE/.test(row.detail)));
});

test('older schemas still receive and return whatever metadata is actually available', async (t) => {
  const { db, api } = await setup(t);
  await db.prepare('ALTER TABLE emails DROP COLUMN in_reply_to').run();
  assert.equal((await receive(api, identity)).status, 200);
  const v4 = (await json(api, '/api/emails')).items[0];
  assert.equal(v4.messageId, '<child@example.net>');
  assert.deepEqual(v4.references, ['<root@example.net>', '<parent@example.net>']);
  assert.equal(v4.inReplyTo, null); // Can't infer from references stored before 005.
  assert.equal((await json(api, '/api/emails/' + v4.id)).messageId, v4.messageId);
  for (const column of ['reply_to', 'message_id', 'thread_references']) {
    await db.prepare(`ALTER TABLE emails DROP COLUMN ${column}`).run();
  }
  assert.equal((await receive(api, identity)).status, 200);
  const { total, items } = await json(api, '/api/emails?address=shop%40example.com');
  assert.equal(total, 2);
  assert.equal(items[0].messageId, null);
  assert.equal(items[0].inReplyTo, null);
  assert.deepEqual(items[0].references, []);
});

test('ignore malformed source identifiers and bound the recent portion of a long chain', async (t) => {
  const { api, db } = await setup(t);
  const chain = Array.from({ length: 90 }, (_, n) => `<message-${n}@example.org>`);
  assert.equal((await receive(api, ['Message-ID: missing-brackets@example.org', 'In-Reply-To: not-an-id',
    'References: ' + [...chain, chain.at(-1), 'not-an-id'].join(' ')])).status, 200);
  const row = (await json(api, '/api/emails')).items[0];
  assert.equal(row.messageId, null);
  assert.equal(row.inReplyTo, null);
  assert.ok(row.references.length > 0 && row.references.length <= 32);
  assert.ok(row.references.join(' ').length <= 900);
  assert.equal(row.references.at(-1), chain.at(-1));
  assert.deepEqual(row.references, [...new Set(row.references)]);
  const stored = await db.prepare('SELECT message_id, in_reply_to, thread_references FROM emails WHERE id = ?').bind(row.id).first();
  assert.deepEqual(stored, { message_id: null, in_reply_to: null, thread_references: row.references.join(' ') });
});

test('accept a UUID Message-ID on a long valid domain as a reply parent', async (t) => {
  const { api } = await setup(t);
  const domain = Array(4).fill('a'.repeat(60)).join('.');
  const parent = `<01234567-89ab-4def-8102-123456789abc@${domain}>`;
  assert.equal((await receive(api, [`Message-ID: ${parent}`, `In-Reply-To: ${parent}`])).status, 200);
  const row = (await json(api, '/api/emails')).items[0];
  assert.equal(row.messageId, parent);
  assert.equal(row.inReplyTo, parent);
  assert.deepEqual(row.references, [parent]);
});

test('preserve multiple valid parents in References without claiming a single parent', async (t) => {
  const { api } = await setup(t);
  assert.equal((await receive(api, [
    'Message-ID: <multi-parent@example.net>',
    'In-Reply-To: <one@example.net><two@example.net> <three@example.net>',
    'References: <root@example.net> <one@example.net>',
  ])).status, 200);
  const row = (await json(api, '/api/emails')).items[0];
  for (const item of [row, await json(api, '/api/emails/' + row.id)]) {
    assert.equal(item.inReplyTo, null);
    assert.deepEqual(item.references, ['<root@example.net>', '<one@example.net>', '<two@example.net>', '<three@example.net>']);
  }
  assert.equal((await receive(api, ['In-Reply-To: <one@example.net> <two@example.net>'])).status, 200);
  const items = (await json(api, '/api/emails')).items;
  assert.deepEqual(items.find(item => item.messageId === null).references, ['<one@example.net>', '<two@example.net>']);
});
