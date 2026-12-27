-- Apply once after migration 005 to store outbound mail settings in D1.
CREATE TABLE IF NOT EXISTS mail_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  rate_limit INTEGER NOT NULL DEFAULT 10 CHECK (rate_limit >= 1 AND rate_limit <= 10000),
  config TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
