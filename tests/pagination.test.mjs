import assert from 'node:assert/strict';
import test from 'node:test';
import { configureMail, fixture } from './worker.mjs';

async function setup(t, bindings = {}) {
  const app = await fixture(bindings);
  t.after(() => app.mf.dispose());
  return app;
}

async function getJson(api, path) {
  const res = await api(path);
  assert.equal(res.status, 200, `${path} returned ${res.status}`);
  return res.json();
}

test('includeTotal=0 skips COUNT(*) on multi-page lists and computes exact total when !hasMore', async (t) => {
  const { db, api } = await setup(t);
  const insert = db.prepare(
    'INSERT INTO emails (id, address, to_address, sender, subject, received_at, is_read) VALUES (?, ?, ?, ?, ?, ?, 0)',
  );
  for (let i = 1; i <= 5; i++) {
    await insert
      .bind(`m-${i}`, 'a@example.com', 'a@example.com', 's@example.org', `Subject ${i}`, `2026-01-01T00:0${i}:00.000Z`)
      .run();
  }

  // Multi-page with includeTotal=0 skips COUNT(*).
  const p1 = await getJson(api, '/api/emails?pageSize=2&includeTotal=0');
  assert.equal(p1.total, null);
  assert.equal(p1.totalPages, null);
  assert.equal(p1.hasMore, true);
  assert.equal(typeof p1.nextCursor, 'string');
  assert.deepEqual(p1.items.map((x) => x.id), ['m-5', 'm-4']);
  assert.equal(Object.hasOwn(p1.items[0], '_rowid'), false);

  // Single-page !hasMore returns exact total even when includeTotal=0.
  const all = await getJson(api, '/api/emails?pageSize=10&includeTotal=0');
  assert.equal(all.hasMore, false);
  assert.equal(all.nextCursor, null);
  assert.equal(all.total, 5);
  assert.equal(all.totalPages, 1);

  // Explicit includeTotal=1 returns exact count alongside nextCursor.
  const counted = await getJson(api, '/api/emails?pageSize=2&includeTotal=1');
  assert.equal(counted.total, 5);
  assert.equal(counted.totalPages, 3);
  assert.equal(counted.hasMore, true);
  assert.equal(counted.nextCursor, p1.nextCursor);
});

test('cursor pagination traverses duplicate received_at timestamps without gaps or duplicates', async (t) => {
  const { db, api } = await setup(t);
  const insert = db.prepare(
    'INSERT INTO emails (id, address, to_address, sender, subject, received_at, is_read) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const sameTime = '2026-02-01T12:00:00.000Z';
  const rows = [
    ['t1-a', sameTime, 0],
    ['t1-b', sameTime, 0],
    ['t1-c', sameTime, 0],
    ['t2-a', '2026-02-01T11:59:00.000Z', 1],
    ['t2-b', '2026-02-01T11:59:00.000Z', 0],
    ['t3-a', '2026-02-01T11:58:00.000Z', 0],
  ];
  for (const [id, ts, isRead] of rows) {
    await insert.bind(id, 'shop@example.com', 'Shop <shop@example.com>', 's@example.org', id, ts, isRead).run();
  }

  const collected = [];
  let cursor = null;
  let pages = 0;
  do {
    const query = `/api/emails?pageSize=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : '&includeTotal=1'}`;
    const data = await getJson(api, query);
    pages++;
    if (cursor) {
      assert.equal(data.page, null);
      assert.equal(data.total, null);
      assert.equal(data.totalPages, null);
    } else {
      assert.equal(data.total, 6);
    }
    collected.push(...data.items.map((x) => x.id));
    cursor = data.nextCursor;
  } while (cursor);

  assert.equal(pages, 3);
  assert.deepEqual(collected, ['t1-a', 't1-b', 't1-c', 't2-a', 't2-b', 't3-a']);

  // Verify cursor works combined with unread filter.
  const unread1 = await getJson(api, '/api/emails?unread=1&pageSize=2&includeTotal=1');
  assert.equal(unread1.total, 5);
  assert.deepEqual(unread1.items.map((x) => x.id), ['t1-a', 't1-b']);
  const unread2 = await getJson(api, `/api/emails?unread=1&pageSize=2&cursor=${encodeURIComponent(unread1.nextCursor)}`);
  assert.equal(unread2.total, null);
  assert.deepEqual(unread2.items.map((x) => x.id), ['t1-c', 't2-b']);

  // Validation errors.
  for (const bad of [
    '/api/emails?cursor=not-valid!!!',
    '/api/emails?cursor=',
    `/api/emails?cursor=${encodeURIComponent(unread1.nextCursor)}&page=2`,
    '/api/emails?includeTotal=maybe',
  ]) {
    assert.equal((await api(bad)).status, 400, bad);
  }
});

test('cursor pagination uses B-tree indexes without TEMP B-TREE sorting', async (t) => {
  const { db } = await setup(t);
  const queries = [
    [
      'SELECT rowid AS _rowid, id FROM emails WHERE received_at <= ? AND (received_at < ? OR rowid > ?) ORDER BY received_at DESC, rowid ASC LIMIT 21',
      ['2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 10],
      /idx_emails_received_at_desc/,
    ],
    [
      'SELECT rowid AS _rowid, id FROM emails WHERE is_read = ? AND received_at <= ? AND (received_at < ? OR rowid > ?) ORDER BY received_at DESC, rowid ASC LIMIT 21',
      [0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 10],
      /idx_emails_is_read_received_at_desc/,
    ],
    [
      'SELECT rowid AS _rowid, id FROM emails WHERE to_address = ? AND received_at <= ? AND (received_at < ? OR rowid > ?) ORDER BY received_at DESC, rowid ASC LIMIT 21',
      ['a@example.com', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 10],
      /idx_emails_to_address_received_at_desc/,
    ],
    [
      'SELECT rowid AS _rowid, id FROM emails WHERE address COLLATE NOCASE = ? AND received_at <= ? AND (received_at < ? OR rowid > ?) ORDER BY received_at DESC, rowid ASC LIMIT 21',
      ['a@example.com', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 10],
      /idx_emails_envelope_received/,
    ],
  ];

  for (const [sql, params, indexPattern] of queries) {
    const plan = await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...params).all();
    assert.ok(
      plan.results.some((row) => indexPattern.test(row.detail)),
      `expected index ${indexPattern} in ${JSON.stringify(plan.results)}`,
    );
    assert.ok(
      plan.results.every((row) => !/TEMP B-TREE/.test(row.detail)),
      `unexpected TEMP B-TREE in ${JSON.stringify(plan.results)}`,
    );
  }
});

test('sent history cursor pagination handles duplicate timestamps and from filter', async (t) => {
  const { db, api } = await setup(t);
  await configureMail(api, {
    enabled: true,
    rateLimit: 10,
    providers: { r: { type: 'resend', secret: 'tok' } },
    routes: { '*@example.com': 'r' },
  });
  const insert = db.prepare(
    'INSERT INTO sent_emails (id, provider, message, status, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const sameTs = '2026-03-01T10:00:00.000Z';
  for (let i = 1; i <= 25; i++) {
    const from = i % 2 === 0 ? 'even@example.com' : 'odd@example.com';
    await insert
      .bind(
        `s-${i}`,
        'r',
        JSON.stringify({ from, to: ['u@example.org'], subject: `S ${i}`, text: 'hi' }),
        'accepted',
        i >= 20 ? sameTs : `2026-03-01T09:${String(i).padStart(2, '0')}:00.000Z`,
      )
      .run();
  }

  const page1 = await getJson(api, '/api/sent');
  assert.equal(page1.items.length, 20);
  assert.equal(page1.hasMore, true);
  assert.equal(typeof page1.nextCursor, 'string');
  assert.equal(Object.hasOwn(page1.items[0], '_rowid'), false);

  const page2 = await getJson(api, `/api/sent?cursor=${encodeURIComponent(page1.nextCursor)}`);
  assert.equal(page2.page, null);
  assert.equal(page2.items.length, 5);
  assert.equal(page2.hasMore, false);
  assert.equal(page2.nextCursor, null);

  const ids = [...page1.items, ...page2.items].map((x) => x.id);
  assert.equal(new Set(ids).size, 25);

  // Combine cursor with from filter.
  const even = await getJson(api, '/api/sent?from=even%40example.com');
  assert.equal(even.items.length, 12);
  assert.equal(even.hasMore, false);

  assert.equal((await api('/api/sent?cursor=bad!')).status, 400);
  assert.equal((await api(`/api/sent?cursor=${encodeURIComponent(page1.nextCursor)}&page=2`)).status, 400);
});

test('since probe returns empty when no newer email exists and returns arrivals when added', async (t) => {
  const { db, api } = await setup(t);
  const insert = db.prepare(
    'INSERT INTO emails (id, address, to_address, sender, subject, received_at, is_read) VALUES (?, ?, ?, ?, ?, ?, 0)',
  );
  await insert
    .bind('old-1', 'a@example.com', 'a@example.com', 's@example.org', 'Old', '2026-04-01T10:00:00.000Z')
    .run();

  const initial = await getJson(api, '/api/emails?pageSize=20&includeTotal=1');
  assert.equal(initial.total, 1);

  const idle = await getJson(
    api,
    `/api/emails?pageSize=20&includeTotal=0&since=${encodeURIComponent(initial.items[0].receivedAt)}`,
  );
  assert.equal(idle.items.length, 0);
  assert.equal(idle.total, 0);

  await insert
    .bind('new-1', 'a@example.com', 'a@example.com', 's@example.org', 'New', '2026-04-01T10:00:30.000Z')
    .run();
  const arrival = await getJson(
    api,
    `/api/emails?pageSize=20&includeTotal=0&since=${encodeURIComponent(initial.items[0].receivedAt)}`,
  );
  assert.deepEqual(arrival.items.map((x) => x.id), ['new-1']);
});
