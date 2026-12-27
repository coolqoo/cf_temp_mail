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
  total: number | null;
  page: number | null;
  pageSize: number;
  totalPages: number | null;
  hasMore?: boolean;
  nextCursor?: string | null;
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

export interface SentDetail {
  id: string;
  status: SentItem["status"];
  providerId: string | null;
  messageId: string | null;
  createdAt: string;
  message: OutgoingMessage;
}

export interface SentPage {
  items: SentItem[];
  page: number | null;
  hasMore: boolean;
  nextCursor?: string | null;
}

export type ProviderType = "smtp" | "resend" | "custom" | "cloudflare";

export type MailProviderView =
  | { type: "resend"; hasSecret: boolean }
  | {
      type: "smtp";
      host: string;
      port: number;
      security: "tls" | "starttls";
      username: string;
      hasSecret: boolean;
    }
  | { type: "custom"; endpoint: string; hasSecret: boolean }
  | { type: "cloudflare"; hasSecret: false };

export type MailProviderInput =
  | { type: "resend"; secret?: string }
  | {
      type: "smtp";
      host: string;
      port: number;
      security: "tls" | "starttls";
      username: string;
      secret?: string;
    }
  | { type: "custom"; endpoint: string; secret?: string }
  | { type: "cloudflare" };

export interface MailSettings {
  enabled: boolean;
  rateLimit: number;
  providers: Record<string, MailProviderView>;
  routes: Record<string, string>;
  updatedAt: string | null;
  capabilities: {
    encryptionConfigured: boolean;
    cloudflareBinding: boolean;
    separateSecret: boolean;
  };
}

export interface MailSettingsPayload {
  enabled: boolean;
  updatedAt: string | null;
  rateLimit: number;
  providers: Record<string, MailProviderInput>;
  routes: Record<string, string>;
}

export interface SavedMailbox {
  id: string;
  address: string;
  label?: string;
  createdAt: string;
}

export type TopSection = "mail" | "admin";
export type AdminTab = "outbound" | "mailboxes" | "connection";

export type MailScope =
  | { kind: "all" }
  | { kind: "unread" }
  | { kind: "sent" }
  | { kind: "mailbox"; address: string; subview: "inbox" | "unread" | "sent" };
