-- Apply once after migration 004. Do not change historical rows or invent message IDs.
ALTER TABLE emails ADD COLUMN in_reply_to TEXT;
ALTER TABLE sent_emails ADD COLUMN message_id TEXT;

CREATE INDEX IF NOT EXISTS idx_emails_envelope_received
  ON emails(address COLLATE NOCASE, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_sent_sender_created
  ON sent_emails(json_extract(message, '$.from') COLLATE NOCASE, created_at DESC);
