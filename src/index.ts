import PostalMime, { type Address, type Email } from 'postal-mime';
import { extractVerificationInfo } from './verification';
import { handleMail } from './mail/service';
import type { MailEnv } from './mail/types';

interface Env extends MailEnv {
  APP_NAME?: string;
}

interface EmailRecord {
  id: string;
  address: string;
  to_address: string;
  sender: string;
  subject: string;
  text_body: string | null;
  html_body: string | null;
  received_at: string;
  is_read: number;
  verification_code: string | null;
  verification_link: string | null;
  reply_to?: string | null;
}

interface EmailListItem {
  id: string;
  address: string;
  toAddress: string;
  sender: string;
  subject: string;
  receivedAt: string;
  isRead: boolean;
  verificationCode: string | null;
  verificationLink: string | null;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

export default {
  async email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(storeIncomingEmail(message, env));
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsHeaders(request),
        });
      }

      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const sending = request.method === 'POST' && pathname === '/api/send';
      if (!isAuthorized(request, sending ? env.SEND_SECRET ?? env.API_SECRET : env.API_SECRET)) {
        return json({ error: 'Unauthorized' }, 401, request);
      }

      if (sending || (request.method === 'GET' &&
          (pathname === '/api/mail/config' || /^\/api\/sent(?:\/[^/]+)?$/.test(pathname)))) {
        const { body, code } = await handleMail(request, env, url, pathname);
        return json(body, code, request);
      }

      if (request.method === 'GET' && pathname === '/api/emails') {
        return handleListEmails(request, env, url);
      }

      const detailMatch = pathname.match(/^\/api\/emails\/([^/]+)$/);
      if (request.method === 'GET' && detailMatch) {
        return handleGetEmail(request, env, detailMatch[1]);
      }

      const statusMatch = pathname.match(/^\/api\/emails\/([^/]+)\/status$/);
      if (request.method === 'PATCH' && statusMatch) {
        return handleUpdateStatus(request, env, statusMatch[1]);
      }

      if (request.method === 'DELETE' && detailMatch) {
        return handleDeleteEmail(request, env, detailMatch[1]);
      }

      return json({ error: 'Not Found' }, 404, request);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Internal Server Error';
      return json({ error: message }, 500, request);
    }
  },
};

async function storeIncomingEmail(message: ForwardableEmailMessage, env: Env): Promise<void> {
  const rawEmail = await new Response(message.raw).arrayBuffer();
  const parsed = await PostalMime.parse(rawEmail);
  const record = normalizeIncomingEmail(message, parsed);

  const replyTo = parsed.replyTo?.[0]?.address || parsed.from?.address || message.from;
  const columns = 'id, address, to_address, sender, subject, text_body, html_body, received_at, is_read, verification_code, verification_link';
  const values = [record.id, record.address, record.to_address, record.sender, record.subject,
    record.text_body, record.html_body, record.received_at, 0, record.verification_code, record.verification_link];
  try {
    await env.DB.prepare(
      `INSERT INTO emails (${columns}, reply_to, message_id, thread_references)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(...values, replyTo, parsed.messageId ?? null, parsed.references ?? parsed.inReplyTo ?? null).run();
  } catch (error) {
    // Keep receiving on existing deployments until migration 004 is applied.
    if (!(error instanceof Error) || !error.message.includes('no column named reply_to')) throw error;
    await env.DB.prepare(`INSERT INTO emails (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(...values).run();
  }
}

function normalizeIncomingEmail(message: ForwardableEmailMessage, parsed: Email): EmailRecord {
  const actualTo = parsed.to?.length
    ? parsed.to.map((addr) => formatMailbox(addr.name, addr.address)).join(', ')
    : message.to;

  const subject = parsed.subject?.trim() || '(no subject)';
  const textBody = normalizeBody(parsed.text);
  const htmlBody = normalizeBody(parsed.html);

  // 提取验证码和验证链接
  const verification = extractVerificationInfo(subject, textBody, htmlBody);

  return {
    id: crypto.randomUUID(),
    address: message.to,
    to_address: actualTo,
    sender: stringifyAddress(parsed.from) || message.from,
    subject,
    text_body: textBody,
    html_body: htmlBody,
    received_at: normalizeDate(parsed.date),
    is_read: 0,
    verification_code: verification.verificationCode,
    verification_link: verification.verificationLink,
  };
}

async function handleListEmails(request: Request, env: Env, url: URL): Promise<Response> {
  const page = clampInteger(url.searchParams.get('page'), 1, 1);
  const pageSize = clampInteger(url.searchParams.get('pageSize'), 20, 1, 100);
  const offset = (page - 1) * pageSize;
  const toAddress = url.searchParams.get('to_address')?.trim();
  const unreadOnly = parseBooleanFlag(url.searchParams.get('unread'));
  const whereClauses: string[] = [];
  const whereParams: Array<string | number> = [];

  if (toAddress) {
    whereClauses.push(`to_address = ?${whereParams.length + 1}`);
    whereParams.push(toAddress);
  }

  if (unreadOnly) {
    whereClauses.push(`is_read = ?${whereParams.length + 1}`);
    whereParams.push(0);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const limitParamIndex = whereParams.length + 1;
  const offsetParamIndex = whereParams.length + 2;

  const rowsResult = await env.DB
    .prepare(
      `SELECT id, address, to_address, sender, subject, received_at, is_read, verification_code, verification_link
       FROM emails
       ${whereSql}
       ORDER BY received_at DESC
       LIMIT ?${limitParamIndex} OFFSET ?${offsetParamIndex}`
    )
    .bind(...whereParams, pageSize + 1, offset)
    .all<Pick<EmailRecord, 'id' | 'address' | 'to_address' | 'sender' | 'subject' | 'received_at' | 'is_read' | 'verification_code' | 'verification_link'>>();

  const fetchedRows = rowsResult.results ?? [];
  const hasMore = fetchedRows.length > pageSize;
  const pageRows = hasMore ? fetchedRows.slice(0, pageSize) : fetchedRows;

  let total: number;
  if (!hasMore && (offset === 0 || pageRows.length > 0)) {
    total = offset + pageRows.length;
  } else {
    const countResult = await env.DB
      .prepare(`SELECT COUNT(*) AS total FROM emails ${whereSql}`)
      .bind(...whereParams)
      .first<{ total: number | string }>();
    total = Number(countResult?.total ?? 0);
  }

  const items = pageRows.map(mapListItem);

  return json(
    {
      page,
      pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      items,
    },
    200,
    request,
  );
}

async function handleGetEmail(request: Request, env: Env, id: string): Promise<Response> {
  const record = await env.DB.prepare(
    'SELECT * FROM emails WHERE id = ?1'
  )
    .bind(id)
    .first<EmailRecord>();

  if (!record) {
    return json({ error: 'Email not found' }, 404, request);
  }

  return json(
    {
      id: record.id,
      address: record.address,
      toAddress: record.to_address,
      sender: record.sender,
      replyTo: record.reply_to ?? null,
      subject: record.subject,
      textBody: record.text_body,
      htmlBody: record.html_body,
      receivedAt: record.received_at,
      isRead: Boolean(record.is_read),
      verificationCode: record.verification_code,
      verificationLink: record.verification_link,
    },
    200,
    request,
  );
}

async function handleUpdateStatus(request: Request, env: Env, id: string): Promise<Response> {
  const payload = (await request.json().catch(() => null)) as { isRead?: unknown } | null;
  if (!payload || typeof payload.isRead !== 'boolean') {
    return json({ error: 'Body must include boolean `isRead`.' }, 400, request);
  }

  const result = await env.DB.prepare('UPDATE emails SET is_read = ?1 WHERE id = ?2')
    .bind(payload.isRead ? 1 : 0, id)
    .run();

  if (!result.meta.changes) {
    return json({ error: 'Email not found' }, 404, request);
  }

  return json({ id, isRead: payload.isRead }, 200, request);
}

async function handleDeleteEmail(request: Request, env: Env, id: string): Promise<Response> {
  const result = await env.DB.prepare('DELETE FROM emails WHERE id = ?1').bind(id).run();

  if (!result.meta.changes) {
    return json({ error: 'Email not found' }, 404, request);
  }

  return new Response(null, {
    status: 204,
    headers: corsHeaders(request),
  });
}

function mapListItem(row: Pick<EmailRecord, 'id' | 'address' | 'to_address' | 'sender' | 'subject' | 'received_at' | 'is_read' | 'verification_code' | 'verification_link'>): EmailListItem {
  return {
    id: row.id,
    address: row.address,
    toAddress: row.to_address,
    sender: row.sender,
    subject: row.subject,
    receivedAt: row.received_at,
    isRead: Boolean(row.is_read),
    verificationCode: row.verification_code,
    verificationLink: row.verification_link,
  };
}

function normalizeBody(value?: string): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizeDate(value?: string): string {
  if (!value) {
    return new Date().toISOString();
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function stringifyAddress(address?: Address): string {
  if (!address) {
    return '';
  }

  if ('group' in address && Array.isArray(address.group)) {
    return address.group.map((member) => formatMailbox(member.name, member.address)).join(', ');
  }

  return formatMailbox(address.name, address.address);
}

function formatMailbox(name?: string, email?: string): string {
  if (!name && !email) {
    return '';
  }

  if (name && email) {
    return `${name} <${email}>`;
  }

  return name || email || '';
}

function clampInteger(value: string | null, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }

  return Math.min(Math.max(parsed, min), max);
}

function parseBooleanFlag(value: string | null): boolean {
  if (!value) {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function isAuthorized(request: Request, secret: string | undefined): boolean {
  if (!secret) {
    return false;
  }

  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim() === secret;
  }

  const apiKey = request.headers.get('x-api-key');
  return apiKey === secret;
}

function json(payload: unknown, status: number, request: Request): Response {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      ...JSON_HEADERS,
      ...corsHeaders(request),
    },
  });
}

function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get('origin') ?? '*';
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization, x-api-key, Idempotency-Key',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}
