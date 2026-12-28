import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const initSql = fs.readFileSync(path.join(rootDir, 'schema/init.sql'), 'utf8');
const migration007Sql = fs.readFileSync(
  path.join(rootDir, 'schema/migration_007_envelope_unread_index.sql'),
  'utf8',
);

const LIST_QUERY = `
  SELECT rowid AS _rowid, id, address, to_address, sender, subject, received_at, is_read,
         verification_code, verification_link, reply_to, message_id, thread_references, in_reply_to
  FROM emails
  WHERE address COLLATE NOCASE = ?1 AND is_read = ?2
  ORDER BY received_at DESC, rowid ASC
  LIMIT ?3 OFFSET ?4
`;

const COUNT_QUERY = `
  SELECT COUNT(*) AS total
  FROM emails
  WHERE address COLLATE NOCASE = ?1 AND is_read = ?2
`;

const SINCE_LIST_QUERY = `
  SELECT rowid AS _rowid, id, address, to_address, sender, subject, received_at, is_read,
         verification_code, verification_link, reply_to, message_id, thread_references, in_reply_to
  FROM emails
  WHERE address COLLATE NOCASE = ?1 AND received_at > ?2 AND is_read = ?3
  ORDER BY received_at DESC, rowid ASC
  LIMIT ?4 OFFSET ?5
`;

const SINCE_COUNT_QUERY = `
  SELECT COUNT(*) AS total
  FROM emails
  WHERE address COLLATE NOCASE = ?1 AND received_at > ?2 AND is_read = ?3
`;

const CURSOR_LIST_QUERY = `
  SELECT rowid AS _rowid, id, address, to_address, sender, subject, received_at, is_read,
         verification_code, verification_link, reply_to, message_id, thread_references, in_reply_to
  FROM emails
  WHERE address COLLATE NOCASE = ?1 AND is_read = ?2
    AND received_at <= ?3 AND (received_at < ?4 OR rowid > ?5)
  ORDER BY received_at DESC, rowid ASC
  LIMIT ?6
`;

const ADDRESS_ONLY_LIST_QUERY = `
  SELECT rowid AS _rowid, id, address, to_address, sender, subject, received_at, is_read
  FROM emails
  WHERE address COLLATE NOCASE = ?1
  ORDER BY received_at DESC, rowid ASC
  LIMIT ?2 OFFSET ?3
`;

const GLOBAL_UNREAD_LIST_QUERY = `
  SELECT rowid AS _rowid, id, address, to_address, sender, subject, received_at, is_read
  FROM emails
  WHERE is_read = ?1
  ORDER BY received_at DESC, rowid ASC
  LIMIT ?2 OFFSET ?3
`;

function explain(db, sql, params) {
  const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params);
  return rows.map((row) => row.detail).join(' | ');
}

function seedEmails(db) {
  const insert = db.prepare(`
    INSERT INTO emails (id, address, to_address, sender, subject, received_at, is_read)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
  db.exec('BEGIN');
  try {
    // Seed a catch-all mailbox with mostly read messages and a few unread messages,
    // plus many unread messages in other mailboxes so both non-ANALYZE and ANALYZE
    // plans are exercised realistically.
    for (let i = 0; i < 400; i += 1) {
      const receivedAt = new Date(baseMs + i * 1000).toISOString();
      const isRead = i < 395 ? 1 : 0;
      insert.run(
        `catchall-${i}`,
        'CatchAll@Example.com',
        'CatchAll@Example.com',
        'sender@example.org',
        `Subject ${i}`,
        receivedAt,
        isRead,
      );
    }
    for (let i = 0; i < 400; i += 1) {
      const receivedAt = new Date(baseMs + (400 + i) * 1000).toISOString();
      const mailbox = `user${i % 20}@example.com`;
      insert.run(
        `other-${i}`,
        mailbox,
        mailbox,
        'sender@example.org',
        `Other ${i}`,
        receivedAt,
        0,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function assertUnreadIndexPlans(db, label) {
  const listPlan = explain(db, LIST_QUERY, ['catchall@example.com', 0, 21, 0]);
  assert.match(
    listPlan,
    /SEARCH emails USING INDEX idx_emails_envelope_is_read_received\b/,
    `[${label}] list query should use idx_emails_envelope_is_read_received, got: ${listPlan}`,
  );
  assert.doesNotMatch(
    listPlan,
    /USE TEMP B-TREE FOR ORDER BY/,
    `[${label}] list query should not require temp B-tree sort, got: ${listPlan}`,
  );

  const countPlan = explain(db, COUNT_QUERY, ['catchall@example.com', 0]);
  assert.match(
    countPlan,
    /SEARCH emails USING COVERING INDEX idx_emails_envelope_is_read_received\b/,
    `[${label}] COUNT(*) should use covering index idx_emails_envelope_is_read_received, got: ${countPlan}`,
  );

  const sinceListPlan = explain(db, SINCE_LIST_QUERY, [
    'catchall@example.com',
    '2026-01-01T00:05:00.000Z',
    0,
    21,
    0,
  ]);
  assert.match(
    sinceListPlan,
    /SEARCH emails USING INDEX idx_emails_envelope_is_read_received\b/,
    `[${label}] since list query should use idx_emails_envelope_is_read_received, got: ${sinceListPlan}`,
  );

  const sinceCountPlan = explain(db, SINCE_COUNT_QUERY, [
    'catchall@example.com',
    '2026-01-01T00:05:00.000Z',
    0,
  ]);
  assert.match(
    sinceCountPlan,
    /SEARCH emails USING COVERING INDEX idx_emails_envelope_is_read_received\b/,
    `[${label}] since COUNT(*) should use covering index idx_emails_envelope_is_read_received, got: ${sinceCountPlan}`,
  );

  const cursorPlan = explain(db, CURSOR_LIST_QUERY, [
    'catchall@example.com',
    0,
    '2026-01-01T00:06:38.000Z',
    '2026-01-01T00:06:38.000Z',
    398,
    21,
  ]);
  assert.match(
    cursorPlan,
    /SEARCH emails USING INDEX idx_emails_envelope_is_read_received\b/,
    `[${label}] cursor list query should use idx_emails_envelope_is_read_received, got: ${cursorPlan}`,
  );

  // Verify existing indexes remain used for non-unread and global-unread queries.
  const addressOnlyPlan = explain(db, ADDRESS_ONLY_LIST_QUERY, ['catchall@example.com', 21, 0]);
  assert.match(
    addressOnlyPlan,
    /SEARCH emails USING INDEX idx_emails_envelope_received\b/,
    `[${label}] address-only query should keep using idx_emails_envelope_received, got: ${addressOnlyPlan}`,
  );

  const globalUnreadPlan = explain(db, GLOBAL_UNREAD_LIST_QUERY, [0, 21, 0]);
  assert.match(
    globalUnreadPlan,
    /SEARCH emails USING INDEX idx_emails_is_read_received_at_desc\b/,
    `[${label}] global unread query should keep using idx_emails_is_read_received_at_desc, got: ${globalUnreadPlan}`,
  );

  // Verify case-insensitive query results match expected rows.
  const unreadCount = db.prepare(COUNT_QUERY).get('catchall@example.com', 0);
  assert.equal(unreadCount.total, 5);
  const unreadRows = db.prepare(LIST_QUERY).all('CATCHALL@EXAMPLE.COM', 0, 21, 0);
  assert.equal(unreadRows.length, 5);
}

test('schema/init.sql uses idx_emails_envelope_is_read_received with and without ANALYZE', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(initSql);
    seedEmails(db);

    assertUnreadIndexPlans(db, 'init.sql without ANALYZE');

    db.exec('ANALYZE');
    assertUnreadIndexPlans(db, 'init.sql with ANALYZE');
  } finally {
    db.close();
  }
});

test('schema/migration_007_envelope_unread_index.sql is idempotent and enables the index on existing DBs', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(initSql);
    db.exec('DROP INDEX idx_emails_envelope_is_read_received;');
    seedEmails(db);

    // Apply migration 007 twice to verify idempotency.
    db.exec(migration007Sql);
    db.exec(migration007Sql);

    assertUnreadIndexPlans(db, 'migration_007 without ANALYZE');

    db.exec('ANALYZE');
    assertUnreadIndexPlans(db, 'migration_007 with ANALYZE');
  } finally {
    db.close();
  }
});
