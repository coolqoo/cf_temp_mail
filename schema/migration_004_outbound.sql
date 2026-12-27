-- Existing schema 003 databases only. Apply once, then apply 005 before enabling outbound mail.
-- If this migration was already applied, skip it and proceed directly to 005.
ALTER TABLE emails ADD COLUMN reply_to TEXT;
ALTER TABLE emails ADD COLUMN message_id TEXT;
ALTER TABLE emails ADD COLUMN thread_references TEXT;

CREATE TABLE IF NOT EXISTS sent_emails (
  id TEXT PRIMARY KEY,
  request_key TEXT UNIQUE,
  provider TEXT NOT NULL,
  provider_id TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending', 'accepted', 'failed', 'unknown')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sent_created_at ON sent_emails(created_at DESC);
