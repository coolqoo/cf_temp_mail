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
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

export interface MailProvider {
  send(message: Message, id: string): Promise<string | null>;
}

export class MailError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// A definite rejection is different from losing the response after submission.
export class Rejected extends Error {}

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
