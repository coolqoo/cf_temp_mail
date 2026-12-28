-- Apply once after migration 006 to store sent metadata in dedicated columns.
ALTER TABLE sent_emails ADD COLUMN sender TEXT;
ALTER TABLE sent_emails ADD COLUMN recipients TEXT;
ALTER TABLE sent_emails ADD COLUMN subject TEXT;

UPDATE sent_emails
SET
  sender = COALESCE(sender, json_extract(message, '$.from')),
  recipients = COALESCE(recipients, json_extract(message, '$.to')),
  subject = COALESCE(subject, json_extract(message, '$.subject'))
WHERE sender IS NULL OR recipients IS NULL OR subject IS NULL;

DROP INDEX IF EXISTS idx_sent_sender_created;
CREATE INDEX IF NOT EXISTS idx_sent_sender_created
  ON sent_emails(sender COLLATE NOCASE, created_at DESC);
