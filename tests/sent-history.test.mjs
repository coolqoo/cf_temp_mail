import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { before, describe, it } from 'node:test';
import { build } from 'esbuild';

const rootDir = resolve(import.meta.dirname, '..');
const readSchema = (name) => readFileSync(resolve(rootDir, 'schema', name), 'utf8');

let handleMail;

async function loadService() {
  const result = await build({
    entryPoints: [resolve(rootDir, 'src/mail/service.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    mainFields: ['module', 'main'],
    plugins: [
      {
        name: 'stub-cloudflare-sockets',
        setup(b) {
          b.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({
            path: 'cloudflare:sockets',
            namespace: 'stub',
          }));
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: 'export function connect() { throw new Error("cloudflare:sockets stub"); }',
            loader: 'js',
          }));
        },
      },
    ],
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

/**
 * Lightweight Cloudflare D1 adapter backed by Node's built-in SQLite (3.54.1).
 * Also records executed SQL statements and params for regression assertions.
 */
function createD1(sqlite) {
  const queries = [];
  const makeStatement = (sql, params = []) => ({
    bind(...bound) {
      return makeStatement(sql, bound);
    },
    async first(col) {
      queries.push({ sql, params });
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...params);
      if (row === undefined) return null;
      const plain = { ...row };
      return col ? plain[col] ?? null : plain;
    },
    async all() {
      queries.push({ sql, params });
      const stmt = sqlite.prepare(sql);
      const results = stmt.all(...params).map((r) => ({ ...r }));
      return { success: true, results, meta: { changes: 0 } };
    },
    async run() {
      queries.push({ sql, params });
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...params);
      return { success: true, results: [], meta: { changes: Number(info.changes ?? 0) } };
    },
  });

  return {
    db: {
      prepare(sql) {
        return makeStatement(sql);
      },
    },
    queries,
    clearQueries() {
      queries.length = 0;
    },
  };
}

function createSchema003Db() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE emails (
      id TEXT PRIMARY KEY,
      address TEXT NOT NULL,
      to_address TEXT NOT NULL,
      sender TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      text_body TEXT,
      html_body TEXT,
      received_at TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
      verification_code TEXT,
      verification_link TEXT
    );
  `);
  return sqlite;
}

function createFreshDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readSchema('init.sql'));
  return sqlite;
}

function insertSentRow(sqlite, {
  id,
  requestKey = null,
  provider = 'primary',
  providerId = 'prov-1',
  message,
  status = 'accepted',
  createdAt,
  messageId = '<msg@example.com>',
  includeMessageId = true,
  includeMetadata = true,
}) {
  const payload = JSON.stringify(message);
  if (includeMetadata) {
    sqlite
      .prepare(
        `INSERT INTO sent_emails
          (id, request_key, provider, provider_id, message, status, created_at, message_id, sender, recipients, subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        requestKey,
        provider,
        providerId,
        payload,
        status,
        createdAt,
        messageId,
        message.from,
        JSON.stringify(message.to),
        message.subject,
      );
  } else if (includeMessageId) {
    sqlite
      .prepare(
        `INSERT INTO sent_emails
          (id, request_key, provider, provider_id, message, status, created_at, message_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, requestKey, provider, providerId, payload, status, createdAt, messageId);
  } else {
    sqlite
      .prepare(
        `INSERT INTO sent_emails
          (id, request_key, provider, provider_id, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, requestKey, provider, providerId, payload, status, createdAt);
  }
}

async function callSent(db, queryString = '') {
  const url = new URL(`https://example.test/api/sent${queryString}`);
  const req = new Request(url, { method: 'GET' });
  return handleMail(req, { DB: db }, url, url.pathname);
}

async function callSentDetail(db, id) {
  const url = new URL(`https://example.test/api/sent/${id}`);
  const req = new Request(url, { method: 'GET' });
  return handleMail(req, { DB: db }, url, url.pathname);
}

before(async () => {
  const mod = await loadService();
  handleMail = mod.handleMail;
});

describe('sent_emails dedicated metadata columns and aligned indexes', () => {
  it('fresh init.sql creates metadata columns, aligned sender index, and returns expected response shape', async () => {
    const sqlite = createFreshDb();
    const cols = sqlite.prepare('PRAGMA table_info(sent_emails)').all().map((c) => c.name);
    assert.ok(cols.includes('sender'));
    assert.ok(cols.includes('recipients'));
    assert.ok(cols.includes('subject'));

    const indexRow = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_sent_sender_created'")
      .get();
    assert.ok(indexRow, 'idx_sent_sender_created should exist');
    assert.match(indexRow.sql, /sender\s+COLLATE\s+NOCASE,\s*created_at\s+DESC/i);
    assert.doesNotMatch(indexRow.sql, /json_extract/i);

    insertSentRow(sqlite, {
      id: 'sent-1',
      providerId: 'p-1',
      messageId: '<m1@example.com>',
      createdAt: '2026-01-01T10:00:00.000Z',
      message: {
        from: 'shop@example.com',
        to: ['buyer1@example.org', 'buyer2@example.org'],
        subject: 'Order confirmation',
        text: 'Thanks!',
      },
    });

    const { db } = createD1(sqlite);
    const res = await callSent(db);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body, {
      items: [
        {
          id: 'sent-1',
          status: 'accepted',
          providerId: 'p-1',
          messageId: '<m1@example.com>',
          createdAt: '2026-01-01T10:00:00.000Z',
          sender: 'shop@example.com',
          to: ['buyer1@example.org', 'buyer2@example.org'],
          subject: 'Order confirmation',
        },
      ],
      page: 1,
      hasMore: false,
      nextCursor: null,
    });
  });

  it('migration 007 backfills existing rows and preserves exact response parity from 004 -> 005 -> 006 -> 007', async () => {
    const sqlite = createSchema003Db();
    sqlite.exec(readSchema('migration_004_outbound.sql'));
    insertSentRow(sqlite, {
      id: 'row-004',
      providerId: 'p-004',
      createdAt: '2026-01-01T08:00:00.000Z',
      includeMessageId: false,
      includeMetadata: false,
      message: {
        from: 'Legacy@Example.com',
        to: ['one@example.org'],
        subject: 'From 004',
        text: 'Body 004',
      },
    });

    sqlite.exec(readSchema('migration_005_mail_threads.sql'));
    insertSentRow(sqlite, {
      id: 'row-005',
      providerId: 'p-005',
      messageId: '<m005@example.com>',
      createdAt: '2026-01-01T09:00:00.000Z',
      includeMessageId: true,
      includeMetadata: false,
      message: {
        from: 'threads@example.com',
        to: ['two@example.org', 'three@example.org'],
        subject: 'From 005',
        text: 'Body 005',
      },
    });

    sqlite.exec(readSchema('migration_006_mail_settings.sql'));
    insertSentRow(sqlite, {
      id: 'row-006',
      providerId: 'p-006',
      messageId: '<m006@example.com>',
      createdAt: '2026-01-01T10:00:00.000Z',
      includeMessageId: true,
      includeMetadata: false,
      message: {
        from: 'settings@example.com',
        to: ['four@example.org'],
        subject: 'From 006',
        text: 'Body 006',
      },
    });

    const { db } = createD1(sqlite);
    const beforeMigration = await callSent(db);
    assert.equal(beforeMigration.code, 200);
    assert.equal(beforeMigration.body.items.length, 3);

    sqlite.exec(readSchema('migration_007_sent_metadata.sql'));

    const rawBackfilled = sqlite
      .prepare('SELECT id, sender, recipients, subject FROM sent_emails ORDER BY created_at ASC')
      .all();
    assert.deepEqual(
      rawBackfilled.map((r) => ({ ...r })),
      [
        {
          id: 'row-004',
          sender: 'Legacy@Example.com',
          recipients: '["one@example.org"]',
          subject: 'From 004',
        },
        {
          id: 'row-005',
          sender: 'threads@example.com',
          recipients: '["two@example.org","three@example.org"]',
          subject: 'From 005',
        },
        {
          id: 'row-006',
          sender: 'settings@example.com',
          recipients: '["four@example.org"]',
          subject: 'From 006',
        },
      ],
    );

    const afterMigration = await callSent(db);
    assert.equal(afterMigration.code, 200);
    assert.deepEqual(afterMigration.body, beforeMigration.body);
  });

  it('cursor pagination handles duplicate created_at timestamps without skips or duplicates and matches offset pagination', async () => {
    const sqlite = createFreshDb();
    // Insert 45 rows: 25 share the exact same created_at so page 1 -> page 2 cuts through the tie cluster
    const rowsToInsert = [];
    for (let i = 1; i <= 10; i++) {
      rowsToInsert.push({
        id: `newer-${i}`,
        createdAt: `2026-02-01T12:${String(i).padStart(2, '0')}:00.000Z`,
        from: i % 2 === 0 ? 'alice@example.com' : 'bob@example.com',
      });
    }
    for (let i = 1; i <= 25; i++) {
      rowsToInsert.push({
        id: `tie-${i}`,
        createdAt: '2026-02-01T11:00:00.000Z',
        from: i % 2 === 0 ? 'Alice@Example.com' : 'bob@example.com',
      });
    }
    for (let i = 1; i <= 10; i++) {
      rowsToInsert.push({
        id: `older-${i}`,
        createdAt: `2026-02-01T10:${String(i).padStart(2, '0')}:00.000Z`,
        from: 'alice@example.com',
      });
    }

    for (const r of rowsToInsert) {
      insertSentRow(sqlite, {
        id: r.id,
        createdAt: r.createdAt,
        message: {
          from: r.from,
          to: ['dest@example.org'],
          subject: `Subj ${r.id}`,
          text: 'hello',
        },
      });
    }

    const { db } = createD1(sqlite);

    // Walk all pages via cursor
    const cursorIds = [];
    let cursor = null;
    let pages = 0;
    while (true) {
      const res = await callSent(db, cursor ? `?cursor=${encodeURIComponent(cursor)}` : '');
      assert.equal(res.code, 200);
      if (cursor) {
        assert.equal(res.body.page, null);
      } else {
        assert.equal(res.body.page, 1);
      }
      cursorIds.push(...res.body.items.map((item) => item.id));
      pages++;
      if (!res.body.hasMore) {
        assert.equal(res.body.nextCursor, null);
        break;
      }
      assert.ok(res.body.nextCursor);
      cursor = res.body.nextCursor;
      assert.ok(pages < 10, 'pagination loop guard');
    }

    // Compare against offset pagination
    const offsetIds = [];
    for (let p = 1; p <= 3; p++) {
      const res = await callSent(db, `?page=${p}`);
      assert.equal(res.code, 200);
      assert.equal(res.body.page, p);
      offsetIds.push(...res.body.items.map((item) => item.id));
    }

    assert.equal(cursorIds.length, 45);
    assert.equal(new Set(cursorIds).size, 45);
    assert.deepEqual(cursorIds, offsetIds);

    // Verify tie cluster is ordered by rowid ASC (tie-1, tie-2, ..., tie-25)
    const tieSlice = cursorIds.slice(10, 35);
    assert.deepEqual(
      tieSlice,
      Array.from({ length: 25 }, (_, idx) => `tie-${idx + 1}`),
    );
  });

  it('filters by sender case-insensitively with and without cursor', async () => {
    const sqlite = createFreshDb();
    for (let i = 1; i <= 23; i++) {
      const from = i % 3 === 0 ? 'ALICE@EXAMPLE.COM' : i % 3 === 1 ? 'Alice@Example.com' : 'alice@example.com';
      insertSentRow(sqlite, {
        id: `alice-${i}`,
        createdAt: '2026-03-01T00:00:00.000Z',
        message: { from, to: ['r@example.org'], subject: `A ${i}`, text: 'body' },
      });
    }
    insertSentRow(sqlite, {
      id: 'bob-1',
      createdAt: '2026-03-02T00:00:00.000Z',
      message: { from: 'bob@example.com', to: ['r@example.org'], subject: 'Bob', text: 'body' },
    });

    const { db } = createD1(sqlite);
    const page1 = await callSent(db, '?from=alice@example.com');
    assert.equal(page1.code, 200);
    assert.equal(page1.body.items.length, 20);
    assert.equal(page1.body.hasMore, true);
    assert.ok(page1.body.nextCursor);
    assert.ok(page1.body.items.every((i) => i.sender.toLowerCase() === 'alice@example.com'));

    const page2 = await callSent(
      db,
      `?from=ALICE@example.com&cursor=${encodeURIComponent(page1.body.nextCursor)}`,
    );
    assert.equal(page2.code, 200);
    assert.equal(page2.body.items.length, 3);
    assert.equal(page2.body.hasMore, false);
    assert.equal(page2.body.nextCursor, null);

    const allIds = [...page1.body.items, ...page2.body.items].map((i) => i.id);
    assert.equal(allIds.length, 23);
    assert.equal(new Set(allIds).size, 23);
    assert.ok(!allIds.includes('bob-1'));
  });

  it('falls back to json_extract on legacy 004, 005, and 006 schemas and returns 403 on pre-004', async () => {
    // Pre-004
    const db003 = createSchema003Db();
    const res003 = await callSent(createD1(db003).db);
    assert.equal(res003.code, 403);

    // Migration 004 (no message_id, no metadata columns)
    const db004 = createSchema003Db();
    db004.exec(readSchema('migration_004_outbound.sql'));
    insertSentRow(db004, {
      id: 'id-004',
      providerId: 'prov-004',
      createdAt: '2026-01-01T00:00:00.000Z',
      includeMessageId: false,
      includeMetadata: false,
      message: { from: 'a@example.com', to: ['b@example.org'], subject: 'Hi 004', text: 'hello' },
    });
    const d1004 = createD1(db004).db;
    const list004 = await callSent(d1004, '?from=A@EXAMPLE.COM');
    assert.equal(list004.code, 200);
    assert.equal(list004.body.items.length, 1);
    assert.equal(list004.body.items[0].messageId, null);
    assert.equal(list004.body.items[0].sender, 'a@example.com');
    assert.deepEqual(list004.body.items[0].to, ['b@example.org']);
    assert.equal(list004.body.items[0].subject, 'Hi 004');

    const detail004 = await callSentDetail(d1004, 'id-004');
    assert.equal(detail004.code, 200);
    assert.equal(detail004.body.messageId, null);
    assert.equal(detail004.body.message.text, 'hello');

    // Migration 006 (has message_id + mail_settings, no metadata columns)
    const db006 = createSchema003Db();
    db006.exec(readSchema('migration_004_outbound.sql'));
    db006.exec(readSchema('migration_005_mail_threads.sql'));
    db006.exec(readSchema('migration_006_mail_settings.sql'));
    insertSentRow(db006, {
      id: 'id-006',
      providerId: 'prov-006',
      messageId: '<m006@example.com>',
      createdAt: '2026-01-02T00:00:00.000Z',
      includeMessageId: true,
      includeMetadata: false,
      message: { from: 'c@example.com', to: ['d@example.org'], subject: 'Hi 006', text: 'hello 6' },
    });
    const d1006 = createD1(db006).db;
    const list006 = await callSent(d1006, '?from=C@EXAMPLE.COM');
    assert.equal(list006.code, 200);
    assert.equal(list006.body.items.length, 1);
    assert.equal(list006.body.items[0].messageId, '<m006@example.com>');
    assert.equal(list006.body.items[0].sender, 'c@example.com');
    assert.deepEqual(list006.body.items[0].to, ['d@example.org']);
    assert.equal(list006.body.items[0].subject, 'Hi 006');
  });

  it('POST /api/send populates dedicated metadata columns, preserves GET /api/sent/:id and idempotency replay', async () => {
    const sqlite = createFreshDb();
    const { db } = createD1(sqlite);

    // Seed an enabled custom HTTPS or cloudflare provider via mail_settings
    const nowIso = '2026-04-01T00:00:00.000Z';
    sqlite
      .prepare('INSERT INTO mail_settings (id, enabled, rate_limit, config, updated_at) VALUES (1, 1, 10, ?, ?)')
      .run(
        JSON.stringify({
          version: 1,
          providers: { cf: { type: 'cloudflare' } },
          routes: { '*@example.com': 'cf' },
        }),
        nowIso,
      );

    let sendCalls = 0;
    const env = {
      DB: db,
      EMAIL: {
        async send() {
          sendCalls++;
        },
      },
    };

    const payload = {
      from: 'sender@example.com',
      to: ['rcpt1@example.org', 'rcpt2@example.org'],
      subject: 'Dedicated columns test',
      text: 'Full body text here',
    };

    const makeSendRequest = (body, key = 'idem-key-1') =>
      new Request('https://example.test/api/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify(body),
      });

    const first = await handleMail(makeSendRequest(payload), env, new URL('https://example.test/api/send'), '/api/send');
    assert.equal(first.code, 202);
    assert.equal(sendCalls, 1);

    // Verify DB row directly
    const row = sqlite
      .prepare('SELECT sender, recipients, subject, message FROM sent_emails WHERE id = ?')
      .get(first.body.id);
    assert.equal(row.sender, 'sender@example.com');
    assert.equal(row.recipients, JSON.stringify(['rcpt1@example.org', 'rcpt2@example.org']));
    assert.equal(row.subject, 'Dedicated columns test');
    assert.equal(JSON.parse(row.message).text, 'Full body text here');

    // Verify GET /api/sent/:id returns full message payload
    const detail = await callSentDetail(db, first.body.id);
    assert.equal(detail.code, 200);
    assert.equal(detail.body.message.text, 'Full body text here');

    // Verify idempotency replay returns cached result without re-sending
    const replay = await handleMail(makeSendRequest(payload), env, new URL('https://example.test/api/send'), '/api/send');
    assert.equal(replay.code, 202);
    assert.equal(replay.body.id, first.body.id);
    assert.equal(sendCalls, 1);

    // Verify conflicting idempotency key payload returns 409
    const conflict = await handleMail(
      makeSendRequest({ ...payload, subject: 'Different subject' }),
      env,
      new URL('https://example.test/api/send'),
      '/api/send',
    );
    assert.equal(conflict.code, 409);

    // Also verify POST /api/send works on a pre-007 (migration 006) database
    const sqlite006 = createSchema003Db();
    sqlite006.exec(readSchema('migration_004_outbound.sql'));
    sqlite006.exec(readSchema('migration_005_mail_threads.sql'));
    sqlite006.exec(readSchema('migration_006_mail_settings.sql'));
    sqlite006
      .prepare('INSERT INTO mail_settings (id, enabled, rate_limit, config, updated_at) VALUES (1, 1, 10, ?, ?)')
      .run(
        JSON.stringify({
          version: 1,
          providers: { cf: { type: 'cloudflare' } },
          routes: { '*@example.com': 'cf' },
        }),
        nowIso,
      );
    const env006 = {
      DB: createD1(sqlite006).db,
      EMAIL: { async send() {} },
    };
    const legacySend = await handleMail(
      makeSendRequest(payload, 'idem-006'),
      env006,
      new URL('https://example.test/api/send'),
      '/api/send',
    );
    assert.equal(legacySend.code, 202);
  });

  it('regression: GET /api/sent never uses json_extract, never reads message, and has zero USE TEMP B-TREE on migrated DB', async () => {
    const sqlite = createFreshDb();
    for (let i = 1; i <= 50; i++) {
      insertSentRow(sqlite, {
        id: `perf-${i}`,
        createdAt: `2026-05-01T00:${String(Math.floor(i / 2)).padStart(2, '0')}:00.000Z`,
        message: {
          from: i % 2 === 0 ? 'alice@example.com' : 'bob@example.com',
          to: ['rcpt@example.org'],
          subject: `Subject ${i}`,
          text: 'x'.repeat(1024),
        },
      });
    }

    const adapter = createD1(sqlite);

    const p1 = await callSent(adapter.db);
    assert.equal(p1.code, 200);
    const cursor = p1.body.nextCursor;
    assert.ok(cursor);

    const pFrom1 = await callSent(adapter.db, '?from=alice@example.com');
    assert.equal(pFrom1.code, 200);
    const fromCursor = pFrom1.body.nextCursor;
    assert.ok(fromCursor);

    adapter.clearQueries();

    const scenarios = [
      { name: 'unfiltered page 1', qs: '', expectedIndex: 'idx_sent_created_at' },
      { name: 'unfiltered offset page 2', qs: '?page=2', expectedIndex: 'idx_sent_created_at' },
      { name: 'unfiltered cursor', qs: `?cursor=${encodeURIComponent(cursor)}`, expectedIndex: 'idx_sent_created_at' },
      { name: 'sender-filtered page 1', qs: '?from=alice@example.com', expectedIndex: 'idx_sent_sender_created' },
      {
        name: 'sender-filtered cursor',
        qs: `?from=alice@example.com&cursor=${encodeURIComponent(fromCursor)}`,
        expectedIndex: 'idx_sent_sender_created',
      },
    ];

    for (const scenario of scenarios) {
      adapter.clearQueries();
      const res = await callSent(adapter.db, scenario.qs);
      assert.equal(res.code, 200, `${scenario.name} should return 200`);
      assert.equal(adapter.queries.length, 1, `${scenario.name} should execute exactly 1 query`);

      const { sql, params } = adapter.queries[0];
      assert.doesNotMatch(sql, /json_extract/i, `${scenario.name} must not call json_extract`);
      // Ensure the full `message` column is not referenced (message_id is allowed)
      assert.doesNotMatch(sql, /\bmessage\b(?!_id)/i, `${scenario.name} must not read the message column`);

      const planRows = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params);
      const planText = planRows.map((r) => r.detail).join('\n');
      assert.doesNotMatch(planText, /USE TEMP B-TREE/i, `${scenario.name} must not use a temp B-tree:\n${planText}`);
      assert.ok(
        planText.includes(scenario.expectedIndex),
        `${scenario.name} should use ${scenario.expectedIndex}, got:\n${planText}`,
      );
    }
  });
});
