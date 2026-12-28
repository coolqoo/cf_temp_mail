CREATE TABLE IF NOT EXISTS emails (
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
  verification_link TEXT,
  reply_to TEXT,
  message_id TEXT,
  thread_references TEXT,
  in_reply_to TEXT
);

CREATE INDEX IF NOT EXISTS idx_emails_received_at_desc
  ON emails(received_at DESC);

CREATE INDEX IF NOT EXISTS idx_emails_is_read_received_at_desc
  ON emails(is_read, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_emails_to_address_received_at_desc
  ON emails(to_address, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_emails_to_address_is_read_received_at_desc
  ON emails(to_address, is_read, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_emails_envelope_received
  ON emails(address COLLATE NOCASE, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_emails_envelope_is_read_received
  ON emails(address COLLATE NOCASE, is_read, received_at DESC);

CREATE TABLE IF NOT EXISTS sent_emails (
  id TEXT PRIMARY KEY,
  request_key TEXT UNIQUE,
  provider TEXT NOT NULL,
  provider_id TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending', 'accepted', 'failed', 'unknown')),
  created_at TEXT NOT NULL,
  message_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_sent_created_at ON sent_emails(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sent_sender_created
  ON sent_emails(json_extract(message, '$.from') COLLATE NOCASE, created_at DESC);

CREATE TABLE IF NOT EXISTS mail_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  rate_limit INTEGER NOT NULL DEFAULT 10 CHECK (rate_limit >= 1 AND rate_limit <= 10000),
  config TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
