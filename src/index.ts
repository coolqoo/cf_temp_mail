import PostalMime, { type Address, type Email } from 'postal-mime';
import type { SubtleCrypto as WorkerSubtleCrypto } from '@cloudflare/workers-types';
import { extractVerificationInfo } from './verification';
import { handleMail } from './mail/service';
import type { MailEnv } from './mail/types';
import { isMessageId, parseReferences, withParent } from './mail/threading';
import { decodeCursor, encodeCursor } from './cursor';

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
  message_id?: string | null;
  thread_references?: string | null;
  in_reply_to?: string | null;
}

interface EmailListItem {
  id: string;
  address: string;
  toAddress: string;
  sender: string;
  replyTo: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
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

const v4MailColumns = ['reply_to', 'message_id', 'thread_references'] as const;
const threadColumns = [...v4MailColumns, 'in_reply_to'] as const;
type ThreadColumn = (typeof threadColumns)[number];

async function withThreadColumns<T>(run: (columns: readonly ThreadColumn[]) => Promise<T>): Promise<T> {
  try {
    return await run(threadColumns);
  } catch (error) {
    // Older receive-only deployments remain usable before migrations 004/005.
    // Retry only a missing optional column, not transient database failures.
    const missing = error instanceof Error
      && /no (?:such column:\s*|column named\s+)(?:emails\.)?(reply_to|message_id|thread_references|in_reply_to)\b/i.exec(error.message);
    if (!missing) throw error;
    return run(missing[1] === 'in_reply_to' ? v4MailColumns : []);
  }
}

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
      if (!(await isAuthorized(request, sending ? env.SEND_SECRET ?? env.API_SECRET : env.API_SECRET))) {
        return json({ error: 'Unauthorized' }, 401, request);
      }

      if (
        sending ||
        ((request.method === 'GET' || request.method === 'PUT') && pathname === '/api/mail/settings') ||
        (request.method === 'GET' &&
          (pathname === '/api/mail/config' || /^\/api\/sent(?:\/[^/]+)?$/.test(pathname)))
      ) {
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
  const parent = isMessageId(parsed.inReplyTo) ? parsed.inReplyTo : null;
  // RFC 5322 also permits several In-Reply-To IDs. Preserve all valid parents
  // in References, but never invent a unique inReplyTo when the source is ambiguous.
  const references = withParent([
    ...parseReferences(parsed.references),
    ...parseReferences(parsed.inReplyTo),
  ], parent);
  const thread = {
    reply_to: parsed.replyTo?.[0]?.address || parsed.from?.address || message.from,
    message_id: isMessageId(parsed.messageId) ? parsed.messageId : null,
    thread_references: references.join(' ') || null,
    in_reply_to: parent,
  };
  await withThreadColumns((extras) => {
    const columns = [...Object.keys(record), ...extras];
    // Stamp the actual database insert. MIME Date is sender-controlled and a
    // slow-to-parse or delayed email must not fall behind a poller's watermark.
    return env.DB.prepare(
      `INSERT INTO emails (received_at, ${columns.join(', ')})
       VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ${columns.map(() => '?').join(', ')})`,
    ).bind(...Object.values(record), ...extras.map((key) => thread[key])).run();
  });
}

function normalizeIncomingEmail(message: ForwardableEmailMessage, parsed: Email): Omit<EmailRecord, 'received_at'> {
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
    address: message.to.trim().toLowerCase(),
    to_address: actualTo,
    sender: stringifyAddress(parsed.from) || message.from,
    subject,
    text_body: textBody,
    html_body: htmlBody,
    is_read: 0,
    verification_code: verification.verificationCode,
    verification_link: verification.verificationLink,
  };
}

async function handleListEmails(request: Request, env: Env, url: URL): Promise<Response> {
  const pageParam = url.searchParams.get('page');
  const cursorParam = url.searchParams.get('cursor');
  const includeTotalParam = url.searchParams.get('includeTotal');

  const page = clampInteger(pageParam, 1, 1);
  const pageSize = clampInteger(url.searchParams.get('pageSize'), 20, 1, 100);
  const cursor = cursorParam === null ? null : decodeCursor(cursorParam);
  if (cursorParam !== null && !cursor) {
    return json({ error: 'Invalid cursor.' }, 400, request);
  }
  if (cursor && pageParam !== null && page > 1) {
    return json({ error: 'Use either cursor or page, not both.' }, 400, request);
  }

  let includeTotal: boolean;
  if (includeTotalParam !== null) {
    const parsed = parseOptionalBoolean(includeTotalParam);
    if (parsed === null) {
      return json({ error: 'Invalid includeTotal flag.' }, 400, request);
    }
    includeTotal = parsed;
  } else {
    includeTotal = cursor === null;
  }

  const offset = cursor ? 0 : (page - 1) * pageSize;
  const toAddress = url.searchParams.get('to_address')?.trim();
  const address = url.searchParams.get('address')?.trim().toLowerCase();
  const since = url.searchParams.get('since');
  const unreadOnly = parseBooleanFlag(url.searchParams.get('unread'));
  const baseWhereClauses: string[] = [];
  const baseWhereParams: Array<string | number> = [];

  if (toAddress) {
    baseWhereClauses.push(`to_address = ?${baseWhereParams.length + 1}`);
    baseWhereParams.push(toAddress);
  }

  if (address !== undefined) {
    // Match the envelope, not the untrusted/display-formatted MIME To header.
    if (!address || address.length > 254 || !/^[^\s@<>\x00-\x1f\x7f]+@[^\s@<>\x00-\x1f\x7f]+$/.test(address)) {
      return json({ error: 'address must be a bare envelope email address.' }, 400, request);
    }
    baseWhereClauses.push(`address COLLATE NOCASE = ?${baseWhereParams.length + 1}`);
    baseWhereParams.push(address);
  }

  if (since !== null) {
    const timestamp = parseSince(since);
    if (!timestamp) return json({ error: 'since must be an ISO timestamp with a time zone.' }, 400, request);
    baseWhereClauses.push(`received_at > ?${baseWhereParams.length + 1}`);
    baseWhereParams.push(timestamp);
  }

  if (unreadOnly) {
    baseWhereClauses.push(`is_read = ?${baseWhereParams.length + 1}`);
    baseWhereParams.push(0);
  }

  const listWhereClauses = [...baseWhereClauses];
  const listWhereParams = [...baseWhereParams];
  if (cursor) {
    const ts1 = listWhereParams.length + 1;
    const ts2 = listWhereParams.length + 2;
    const rid = listWhereParams.length + 3;
    listWhereClauses.push(`received_at <= ?${ts1} AND (received_at < ?${ts2} OR rowid > ?${rid})`);
    listWhereParams.push(cursor.timestamp, cursor.timestamp, cursor.rowid);
  }

  const baseWhereSql = baseWhereClauses.length ? `WHERE ${baseWhereClauses.join(' AND ')}` : '';
  const listWhereSql = listWhereClauses.length ? `WHERE ${listWhereClauses.join(' AND ')}` : '';
  const limitParamIndex = listWhereParams.length + 1;
  const paginationSql = cursor
    ? `LIMIT ?${limitParamIndex}`
    : `LIMIT ?${limitParamIndex} OFFSET ?${limitParamIndex + 1}`;
  const paginationParams = cursor ? [pageSize + 1] : [pageSize + 1, offset];

  type EmailListRow = Omit<EmailRecord, 'text_body' | 'html_body'> & { _rowid: number };
  type CountRow = { total: number | string };

  const countStmt = includeTotal
    ? env.DB.prepare(`SELECT COUNT(*) AS total FROM emails ${baseWhereSql}`).bind(...baseWhereParams)
    : null;

  const queryResult = await withThreadColumns(async (extras) => {
    const listStmt = env.DB
      .prepare(
        `SELECT rowid AS _rowid, id, address, to_address, sender, subject, received_at, is_read, verification_code, verification_link${extras.map((key) => ', ' + key).join('')}
         FROM emails
         ${listWhereSql}
         ORDER BY received_at DESC, rowid ASC
         ${paginationSql}`
      )
      .bind(...listWhereParams, ...paginationParams);

    if (countStmt) {
      const [rowsResult, countResult] = await env.DB.batch([listStmt, countStmt]);
      return {
        rows: (rowsResult?.results ?? []) as EmailListRow[],
        countRow: (countResult?.results?.[0] ?? null) as CountRow | null,
      };
    }

    const rowsResult = await listStmt.all<EmailListRow>();
    return {
      rows: rowsResult.results ?? [],
      countRow: null as CountRow | null,
    };
  });

  const fetchedRows = queryResult.rows;
  const hasMore = fetchedRows.length > pageSize;
  const pageRows = hasMore ? fetchedRows.slice(0, pageSize) : fetchedRows;
  const lastRow = pageRows.at(-1);
  const nextCursor = hasMore && lastRow ? encodeCursor(lastRow.received_at, lastRow._rowid) : null;

  let total: number | null;
  let totalPages: number | null;
  if (includeTotal) {
    total = Number(queryResult.countRow?.total ?? 0);
    totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  } else if (!hasMore && !cursor && (offset === 0 || pageRows.length > 0)) {
    total = offset + pageRows.length;
    totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  } else {
    total = null;
    totalPages = null;
  }

  const items = pageRows.map(mapListItem);

  return json(
    {
      page: cursor ? null : page,
      pageSize,
      total,
      totalPages,
      hasMore,
      nextCursor,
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
      ...mapListItem(record),
      textBody: record.text_body,
      htmlBody: record.html_body,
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

function mapListItem(row: Omit<EmailRecord, 'text_body' | 'html_body'>): EmailListItem {
  return {
    id: row.id,
    address: row.address,
    toAddress: row.to_address,
    sender: row.sender,
    replyTo: row.reply_to ?? null,
    messageId: isMessageId(row.message_id) ? row.message_id : null,
    inReplyTo: isMessageId(row.in_reply_to) ? row.in_reply_to : null,
    references: withParent(parseReferences(row.thread_references), row.in_reply_to),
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

function parseSince(value: string): string | null {
  // SQLite compares canonical UTC millisecond strings; reject ambiguous local dates.
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const timestamp = Date.parse(value);
  const local = new Date(match[1] + 'Z');
  if (!Number.isFinite(timestamp) || !Number.isFinite(local.getTime()) || local.toISOString().slice(0, 19) !== match[1]) return null;
  const utc = new Date(timestamp).toISOString();
  return utc.length === 24 ? utc : null; // An offset must not produce a signed, non-sortable year.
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

function parseOptionalBoolean(value: string): boolean | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return null;
}

const credentialEncoder = new TextEncoder();
async function isAuthorized(request: Request, secret: string | undefined): Promise<boolean> {
  if (!secret) return false;
  const authHeader = request.headers.get('authorization');
  const supplied = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : request.headers.get('x-api-key');
  if (supplied === null) return false;

  // Workers' timingSafeEqual requires equal-sized inputs.
  const [expected, actual] = await Promise.all([
    crypto.subtle.digest('SHA-256', credentialEncoder.encode(secret)),
    crypto.subtle.digest('SHA-256', credentialEncoder.encode(supplied)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & Pick<WorkerSubtleCrypto, 'timingSafeEqual'>;
  return subtle.timingSafeEqual(expected, actual);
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
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization, x-api-key, Idempotency-Key',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}
