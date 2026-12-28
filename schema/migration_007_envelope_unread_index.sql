-- Apply once after migration 006 to add a composite index for unread envelope address queries.
CREATE INDEX IF NOT EXISTS idx_emails_envelope_is_read_received
  ON emails(address COLLATE NOCASE, is_read, received_at DESC);
