export interface Email {
  id: string;
  address: string;
  toAddress: string;
  sender: string;
  replyTo?: string | null;
  subject: string;
  receivedAt: string;
  isRead: boolean;
  textBody?: string | null;
  htmlBody?: string | null;
  verificationCode?: string | null;
  verificationLink?: string | null;
}

export interface EmailPage {
  items: Email[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface MailConfig {
  senders: string[];
  separateSecret: boolean;
}

export interface OutgoingMessage {
  from: string;
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  replyToId?: string;
}

export interface SentItem {
  id: string;
  createdAt: string;
  status: "sending" | "accepted" | "failed" | "unknown";
  sender: string;
  to: string[];
  subject: string;
}

export interface SentPage {
  items: SentItem[];
  page: number;
  hasMore: boolean;
}
