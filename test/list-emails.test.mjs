import assert from 'node:assert/strict';
import { timingSafeEqual } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

let worker;
let tempDir;

function makeRows(count) {
  return Array.from({ length: count }, (_, idx) => {
    const num = count - idx;
    const second = String(idx % 60).padStart(2, '0');
    const minute = String(Math.floor(idx / 60)).padStart(2, '0');
    return {
      _rowid: idx + 1,
      id: `email-${num}`,
      address: idx % 2 === 0 ? 'alice@example.com' : 'bob@example.com',
      to_address: idx % 2 === 0 ? 'Alice <alice@example.com>' : 'Bob <bob@example.com>',
      sender: `sender-${num}@external.test`,
      subject: `Subject ${num}`,
      received_at: `2026-04-01T12:${minute}:${second}.000Z`,
      is_read: idx % 3 === 0 ? 0 : 1,
      verification_code: idx === 0 ? '123456' : null,
      verification_link: null,
      reply_to: `reply-${num}@external.test`,
      message_id: `<msg-${num}@external.test>`,
      thread_references: `<root@external.test> <parent-${num}@external.test>`,
      in_reply_to: `<parent-${num}@external.test>`,
    };
  });
}

function createMockD1(rows, { missingColumns = [], failWith = null } = {}) {
  const stats = {
    batchCalls: 0,
    allCalls: 0,
    firstCalls: 0,
    totalRoundTrips: 0,
    executedBatches: [],
    executedQueries: [],
  };

  function filterRows(sql, params) {
    let filtered = [...rows];
    const whereMatch = sql.match(/WHERE\s+([\s\S]*?)(?:\s+ORDER BY|\s+LIMIT|$)/i);
    if (whereMatch) {
      const whereClause = whereMatch[1];

      const addressMatch = whereClause.match(/address\s+COLLATE\s+NOCASE\s*=\s*\?(\d+)/i);
      if (addressMatch) {
        const expected = String(params[Number(addressMatch[1]) - 1]).toLowerCase();
        filtered = filtered.filter((r) => r.address.toLowerCase() === expected);
      }

      const toAddressMatch = whereClause.match(/to_address\s*=\s*\?(\d+)/i);
      if (toAddressMatch) {
        const expected = String(params[Number(toAddressMatch[1]) - 1]);
        filtered = filtered.filter((r) => r.to_address === expected);
      }

      const sinceMatch = whereClause.match(/received_at\s*>\s*\?(\d+)/i);
      if (sinceMatch) {
        const expected = String(params[Number(sinceMatch[1]) - 1]);
        filtered = filtered.filter((r) => r.received_at > expected);
      }

      const unreadMatch = whereClause.match(/is_read\s*=\s*\?(\d+)/i);
      if (unreadMatch) {
        const expected = Number(params[Number(unreadMatch[1]) - 1]);
        filtered = filtered.filter((r) => r.is_read === expected);
      }

      const cursorMatch = whereClause.match(
        /received_at\s*<=\s*\?(\d+)\s+AND\s+\(received_at\s*<\s*\?(\d+)\s+OR\s+rowid\s*>\s*\?(\d+)\)/i,
      );
      if (cursorMatch) {
        const ts1 = String(params[Number(cursorMatch[1]) - 1]);
        const ts2 = String(params[Number(cursorMatch[2]) - 1]);
        const rid = Number(params[Number(cursorMatch[3]) - 1]);
        filtered = filtered.filter(
          (r) => r.received_at <= ts1 && (r.received_at < ts2 || r._rowid > rid),
        );
      }
    }

    filtered.sort((a, b) => {
      if (a.received_at !== b.received_at) {
        return a.received_at < b.received_at ? 1 : -1;
      }
      return a._rowid - b._rowid;
    });

    return filtered;
  }

  function executeStatement(stmt) {
    if (failWith) {
      throw failWith;
    }

    const { sql, params } = stmt;
    for (const col of missingColumns) {
      if (new RegExp(`\\b${col}\\b`).test(sql)) {
        throw new Error(`D1_ERROR: no such column: ${col}`);
      }
    }

    const filtered = filterRows(sql, params);

    if (/SELECT\s+COUNT\(\*\)\s+AS\s+total/i.test(sql)) {
      return { success: true, results: [{ total: filtered.length }], meta: {} };
    }

    const selectMatch = sql.match(/SELECT\s+([\s\S]*?)\s+FROM\s+emails/i);
    const selectedCols = selectMatch
      ? selectMatch[1].split(',').map((part) => {
          const aliasMatch = part.trim().match(/\bAS\s+(\w+)$/i);
          return aliasMatch ? aliasMatch[1] : part.trim();
        })
      : [];

    const limitMatch = sql.match(/LIMIT\s+\?(\d+)/i);
    const offsetMatch = sql.match(/OFFSET\s+\?(\d+)/i);
    const limit = limitMatch ? Number(params[Number(limitMatch[1]) - 1]) : filtered.length;
    const offset = offsetMatch ? Number(params[Number(offsetMatch[1]) - 1]) : 0;

    const sliced = filtered.slice(offset, offset + limit).map((row) => {
      const projected = {};
      for (const col of selectedCols) {
        projected[col] = row[col];
      }
      return projected;
    });

    return { success: true, results: sliced, meta: {} };
  }

  const db = {
    prepare(sql) {
      const stmt = {
        sql,
        params: [],
        bind(...values) {
          return {
            ...stmt,
            params: values,
          };
        },
        async all() {
          stats.allCalls += 1;
          stats.totalRoundTrips += 1;
          stats.executedQueries.push({ sql: this.sql, params: this.params });
          return executeStatement(this);
        },
        async first() {
          stats.firstCalls += 1;
          stats.totalRoundTrips += 1;
          stats.executedQueries.push({ sql: this.sql, params: this.params });
          const res = executeStatement(this);
          return res.results[0] ?? null;
        },
      };
      return stmt;
    },
    async batch(statements) {
      stats.batchCalls += 1;
      stats.totalRoundTrips += 1;
      stats.executedBatches.push(statements.map((s) => ({ sql: s.sql, params: s.params })));
      return statements.map((stmt) => executeStatement(stmt));
    },
  };

  return { db, stats };
}

async function callListEmails(queryString, db) {
  const req = new Request(`https://mail.example.com/api/emails${queryString}`, {
    method: 'GET',
    headers: { Authorization: 'Bearer test-secret' },
  });
  const res = await worker.fetch(req, { DB: db, API_SECRET: 'test-secret' });
  const body = await res.json();
  return { status: res.status, body };
}

describe('GET /api/emails batched list and count queries', () => {
  const originalTimingSafeEqual = crypto.subtle.timingSafeEqual;

  before(async () => {
    if (typeof crypto.subtle.timingSafeEqual !== 'function') {
      crypto.subtle.timingSafeEqual = (a, b) =>
        timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
    }

    tempDir = mkdtempSync(join(tmpdir(), 'cf-temp-mail-test-'));
    const outfile = join(tempDir, 'worker.mjs');
    await build({
      entryPoints: [resolve('src/index.ts')],
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'es2022',
      plugins: [
        {
          name: 'stub-cloudflare-sockets',
          setup(b) {
            b.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({
              path: 'cloudflare:sockets',
              namespace: 'stub',
            }));
            b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
              contents: 'export function connect() { throw new Error("not implemented in test"); }',
              loader: 'js',
            }));
          },
        },
      ],
    });
    const mod = await import(pathToFileURL(outfile).href);
    worker = mod.default;
  });

  after(() => {
    if (originalTimingSafeEqual === undefined) {
      delete crypto.subtle.timingSafeEqual;
    } else {
      crypto.subtle.timingSafeEqual = originalTimingSafeEqual;
    }
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('batches list and count into 1 round-trip when includeTotal=1 on multi-page mailboxes', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows);

    const { status, body } = await callListEmails('?page=1&pageSize=20&includeTotal=1', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 1);
    assert.equal(stats.allCalls, 0);
    assert.equal(stats.firstCalls, 0);
    assert.equal(stats.totalRoundTrips, 1);
    assert.equal(stats.executedBatches[0].length, 2);

    assert.equal(body.page, 1);
    assert.equal(body.pageSize, 20);
    assert.equal(body.total, 50);
    assert.equal(body.totalPages, 3);
    assert.equal(body.hasMore, true);
    assert.equal(typeof body.nextCursor, 'string');
    assert.equal(body.items.length, 20);
    assert.equal(body.items[0].id, 'email-1');
    assert.equal(body.items[0].inReplyTo, '<parent-1@external.test>');
    assert.deepEqual(body.items[0].references, ['<root@external.test>', '<parent-1@external.test>']);
  });

  it('defaults includeTotal to true when cursor is omitted and uses 1 batch round-trip', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows);

    const { status, body } = await callListEmails('?page=1&pageSize=20', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 1);
    assert.equal(stats.totalRoundTrips, 1);
    assert.equal(body.total, 50);
    assert.equal(body.totalPages, 3);
    assert.equal(body.hasMore, true);
  });

  it('executes a single non-batched query when includeTotal=0 on multi-page mailboxes', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows);

    const { status, body } = await callListEmails('?page=1&pageSize=20&includeTotal=0', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 0);
    assert.equal(stats.allCalls, 1);
    assert.equal(stats.firstCalls, 0);
    assert.equal(stats.totalRoundTrips, 1);

    assert.equal(body.page, 1);
    assert.equal(body.pageSize, 20);
    assert.equal(body.total, null);
    assert.equal(body.totalPages, null);
    assert.equal(body.hasMore, true);
    assert.equal(body.items.length, 20);
  });

  it('preserves derived total calculation when includeTotal=0 on final or single page', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows);

    const { status, body } = await callListEmails('?page=3&pageSize=20&includeTotal=0', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 0);
    assert.equal(stats.allCalls, 1);
    assert.equal(stats.totalRoundTrips, 1);

    assert.equal(body.page, 3);
    assert.equal(body.total, 50);
    assert.equal(body.totalPages, 3);
    assert.equal(body.hasMore, false);
    assert.equal(body.nextCursor, null);
    assert.equal(body.items.length, 10);
  });

  it('returns accurate total on out-of-range page when includeTotal=1 in 1 batch round-trip', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows);

    const { status, body } = await callListEmails('?page=5&pageSize=20&includeTotal=1', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 1);
    assert.equal(stats.totalRoundTrips, 1);
    assert.equal(body.page, 5);
    assert.equal(body.total, 50);
    assert.equal(body.totalPages, 3);
    assert.equal(body.hasMore, false);
    assert.equal(body.nextCursor, null);
    assert.deepEqual(body.items, []);
  });

  it('supports cursor pagination with includeTotal=1 in 1 batch round-trip', async () => {
    const rows = makeRows(50);
    const first = createMockD1(rows);
    const page1 = await callListEmails('?page=1&pageSize=20&includeTotal=1', first.db);
    assert.ok(page1.body.nextCursor);

    const second = createMockD1(rows);
    const page2 = await callListEmails(
      `?cursor=${encodeURIComponent(page1.body.nextCursor)}&pageSize=20&includeTotal=1`,
      second.db,
    );

    assert.equal(page2.status, 200);
    assert.equal(second.stats.batchCalls, 1);
    assert.equal(second.stats.totalRoundTrips, 1);
    assert.equal(page2.body.page, null);
    assert.equal(page2.body.total, 50);
    assert.equal(page2.body.totalPages, 3);
    assert.equal(page2.body.hasMore, true);
    assert.equal(page2.body.items.length, 20);
    assert.notEqual(page2.body.items[0].id, page1.body.items[0].id);
  });

  it('falls back in 2 batch round-trips when in_reply_to is missing (pre-migration 005)', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows, { missingColumns: ['in_reply_to'] });

    const { status, body } = await callListEmails('?page=1&pageSize=20&includeTotal=1', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 2);
    assert.equal(stats.allCalls, 0);
    assert.equal(stats.firstCalls, 0);
    assert.equal(stats.totalRoundTrips, 2);

    assert.equal(body.total, 50);
    assert.equal(body.totalPages, 3);
    assert.equal(body.items.length, 20);
    assert.equal(body.items[0].inReplyTo, null);
    assert.equal(body.items[0].replyTo, 'reply-1@external.test');
    assert.equal(body.items[0].messageId, '<msg-1@external.test>');
  });

  it('falls back in 2 batch round-trips when v4 thread columns are missing (pre-migration 004)', async () => {
    const rows = makeRows(50);
    const { db, stats } = createMockD1(rows, {
      missingColumns: ['reply_to', 'message_id', 'thread_references', 'in_reply_to'],
    });

    const { status, body } = await callListEmails('?page=1&pageSize=20&includeTotal=1', db);

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 2);
    assert.equal(stats.totalRoundTrips, 2);

    assert.equal(body.total, 50);
    assert.equal(body.totalPages, 3);
    assert.equal(body.items[0].replyTo, null);
    assert.equal(body.items[0].messageId, null);
    assert.equal(body.items[0].inReplyTo, null);
    assert.deepEqual(body.items[0].references, []);
  });

  it('applies filters identically to list and count statements in 1 batch round-trip', async () => {
    const rows = makeRows(50);
    const expectedFiltered = rows.filter(
      (r) => r.address === 'alice@example.com' && r.is_read === 0,
    );
    const { db, stats } = createMockD1(rows);

    const { status, body } = await callListEmails(
      '?page=1&pageSize=5&address=alice@example.com&unread=1&includeTotal=1',
      db,
    );

    assert.equal(status, 200);
    assert.equal(stats.batchCalls, 1);
    assert.equal(stats.totalRoundTrips, 1);
    assert.equal(body.total, expectedFiltered.length);
    assert.equal(body.totalPages, Math.ceil(expectedFiltered.length / 5));
    assert.equal(body.items.length, Math.min(5, expectedFiltered.length));
    for (const item of body.items) {
      assert.equal(item.address, 'alice@example.com');
      assert.equal(item.isRead, false);
    }
  });

  it('does not retry on non-column database errors', async () => {
    const rows = makeRows(10);
    const { db, stats } = createMockD1(rows, {
      failWith: new Error('D1_ERROR: database is locked'),
    });

    await assert.rejects(
      () => callListEmails('?page=1&pageSize=20&includeTotal=1', db),
      /database is locked/,
    );

    assert.equal(stats.batchCalls, 1);
    assert.equal(stats.totalRoundTrips, 1);
  });
});
