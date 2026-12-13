-- 为 to_address 筛选及未读组合查询添加复合索引，避免全表扫描
CREATE INDEX IF NOT EXISTS idx_emails_to_address_received_at_desc
  ON emails(to_address, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_emails_to_address_is_read_received_at_desc
  ON emails(to_address, is_read, received_at DESC);
