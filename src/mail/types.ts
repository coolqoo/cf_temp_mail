export interface MailEnv {
  [binding: string]: unknown;
  DB: D1Database;
  API_SECRET: string;
  SEND_SECRET?: string;
  MAIL_PROVIDER?: string;
  MAIL_FROM?: string;
  MAIL_FROM_DOMAIN?: string;
  MAIL_CONFIG?: unknown;
  MAIL_RATE_LIMIT?: string;
  EMAIL?: SendEmail;
}

export interface Message {
  from: string;
  fromName?: string;
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

// The provider's opaque tracking ID is not necessarily an RFC Message-ID.
export interface Receipt {
  providerId: string | null;
  messageId: string | null;
}

export interface MailProvider {
  readonly kind: 'smtp' | 'resend' | 'custom' | 'cloudflare';
  send(message: Message, id: string): Promise<Receipt>;
}

// A quoted display name can contain punctuation; only the validated bare mailbox is used for routing.
export function formatNamedAddress(name: string, address: string) {
  return `"${name.replace(/["\\]/g, '\\$&')}" <${address}>`;
}

export class MailError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Only our own stage names and numeric or allowlisted upstream codes may reach logs.
// Never pass upstream response text, SMTP commands, request data or thrown Error.message.
export type FailureReason =
  | 'http_request' | 'http_response' | 'http_acknowledgement'
  | 'smtp_connect' | 'smtp_greeting' | 'smtp_ehlo' | 'smtp_tls'
  | 'smtp_auth' | 'smtp_envelope_from' | 'smtp_recipient' | 'smtp_data' | 'smtp_submission'
  | 'cloudflare_rejected' | 'cloudflare_unconfirmed';

export class ProviderFailure extends Error {
  constructor(
    readonly status: 'failed' | 'unknown',
    readonly reason: FailureReason,
    readonly upstreamStatus?: number | string,
  ) {
    super(reason);
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDomain(value: string) {
  return (
    value.length <= 253 &&
    value.includes('.') &&
    value.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

// Accept bare ASCII mailboxes only. These are also used in SMTP commands.
export function isMailbox(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 254) return false;
  const [local, domain, extra] = value.split('@');
  return (
    !!domain &&
    extra === undefined &&
    isDomain(domain) &&
    local.length <= 64 &&
    /^[a-z0-9!#$%&'+/=?^_\x60{|}~-]+(?:\.[a-z0-9!#$%&'+/=?^_\x60{|}~-]+)*$/i.test(local)
  );
}
