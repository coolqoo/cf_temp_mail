import { decodeCursor, encodeCursor } from '../cursor';
import {
  getMailSettingsView,
  loadMailConfig,
  saveMailSettings,
  type ResolvedMailConfig,
} from './config';
import { isMessageId, maxReferenceCount, maxReferencesLength, parseReferences, withParent } from './threading';
import { isMailbox, isObject, MailError, ProviderFailure, type MailEnv, type Message, type Receipt } from './types';

const fields = new Set([
  'from', 'fromName', 'to', 'subject', 'text', 'html', 'replyTo', 'replyToId', 'inReplyTo', 'references',
]);

async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new MailError(415, 'Send a JSON body.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new MailError(400, 'Request body required.');
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new MailError(413, `Request exceeds ${Math.round(maxBytes / 1024)} KiB.`);
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(body + decoder.decode());
  } catch {
    throw new MailError(400, 'Invalid JSON.');
  }
}

function explicitThread(inReplyTo: unknown, references: unknown): Message['headers'] {
  if (inReplyTo !== undefined && !isMessageId(inReplyTo)) {
    throw new MailError(400, 'Invalid inReplyTo Message-ID.');
  }
  if (references !== undefined && (!Array.isArray(references) ||
    references.length > maxReferenceCount || !references.every(isMessageId) ||
    references.join(' ').length > maxReferencesLength)) {
    throw new MailError(400, 'Invalid References list.');
  }
  const ids = [...new Set<string>((references ?? []).filter((entry: string) => entry !== inReplyTo))];
  if (inReplyTo) ids.push(inReplyTo);
  if (ids.length > maxReferenceCount || ids.join(' ').length > maxReferencesLength) {
    throw new MailError(400, 'References including parent exceed the limit.');
  }
  if (ids.length) return { ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}), References: ids.join(' ') };
}

async function readMessage(request: Request) {
  const data = await readJsonBody(request, 256 * 1024);
  if (!isObject(data) || Object.keys(data).some((key) => !fields.has(key))) {
    throw new MailError(400, 'Unsupported message fields.');
  }
  const { from, fromName, to, subject, text, html, replyTo, replyToId, inReplyTo, references } = data;
  if (!isMailbox(from) || (replyTo !== undefined && !isMailbox(replyTo))) {
    throw new MailError(400, 'Invalid From or Reply-To address.');
  }
  if (fromName !== undefined && (typeof fromName !== 'string' || !fromName.trim() ||
    fromName.length > 128 || /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(fromName))) {
    throw new MailError(400, 'Provide a single-line From display name of up to 128 characters.');
  }
  if (!Array.isArray(to) || !to.length || to.length > 10 || !to.every(isMailbox)) {
    throw new MailError(400, 'Include 1–10 recipient email addresses.');
  }
  if (
    typeof subject !== 'string' ||
    !subject.trim() ||
    subject.length > 255 ||
    /[\x00-\x1f\x7f]/.test(subject)
  ) {
    throw new MailError(400, 'Provide a single-line subject of up to 255 characters.');
  }
  if (
    (text !== undefined && typeof text !== 'string') ||
    (html !== undefined && typeof html !== 'string') ||
    (!text?.trim() && !html?.trim())
  ) {
    throw new MailError(400, 'Include a text or HTML body.');
  }
  if (replyToId !== undefined && (typeof replyToId !== 'string' || !replyToId || replyToId.length > 128)) {
    throw new MailError(400, 'Invalid original message ID.');
  }
  if (replyToId !== undefined && (inReplyTo !== undefined || references !== undefined)) {
    throw new MailError(400, 'Use replyToId or explicit thread IDs, not both.');
  }
  const message: Message = {
    from, fromName, to: [...new Set(to)], subject, text, html, replyTo,
    headers: explicitThread(inReplyTo, references),
  };
  return { message, replyToId };
}

async function threadHeaders(db: D1Database, id: string) {
  const source = await db
    .prepare('SELECT message_id, thread_references FROM emails WHERE id = ?')
    .bind(id)
    .first<{ message_id: string | null; thread_references: string | null }>();
  if (!source) throw new MailError(404, 'The original message was deleted.');
  const parent = source.message_id;
  if (!isMessageId(parent)) return;
  const refs = withParent(parseReferences(source.thread_references), parent);
  return { 'In-Reply-To': parent, References: refs.join(' ') };
}

type Attempt = Receipt & { id: string; message: string; status: 'sending' | 'accepted' | 'failed' | 'unknown' };
type HistoryColumns = {
  ids: string;
  metadata: string;
  senderFilter: string;
};
const noReceipt: Receipt = { providerId: null, messageId: null };
const idsColumn = 'provider_id AS providerId, message_id AS messageId';
const legacyIdsColumn = 'provider_id AS providerId, NULL AS messageId';
const metadataColumns = 'sender, recipients, subject';
const legacyMetadataColumns =
  "json_extract(message, '$.from') AS sender, json_extract(message, '$.to') AS recipients, json_extract(message, '$.subject') AS subject";
const senderFilterColumn = 'sender COLLATE NOCASE = ?';
const legacySenderFilterColumn = "json_extract(message, '$.from') COLLATE NOCASE = ?";

// A disconnected Worker may be interrupted after the provider accepts DATA.
// An expired reservation is never released for another send.
const statusColumn = `CASE WHEN status = 'sending' AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 minutes')
  THEN 'unknown' ELSE status END AS status`;

function result(id: string, status: Attempt['status'], { providerId, messageId }: Receipt) {
  const body = { id, status, providerId, messageId };
  switch (status) {
    case 'accepted':
      return { code: 202, body };
    case 'failed':
      return {
        code: 502,
        body: { ...body, error: 'Sending failed. Check the address and provider settings.' },
      };
    case 'sending':
      return { code: 409, body: { ...body, error: 'Submission already in progress. Check Sent.' } };
    case 'unknown':
      return {
        code: 502,
        body: { ...body, error: 'Submission unconfirmed. Check the provider before resending.' },
      };
  }
}

async function send(request: Request, env: MailEnv) {
  const db = env.DB;
  const key = request.headers.get('Idempotency-Key');
  if (key !== null && !/^[\x21-\x7e]{1,128}$/.test(key)) {
    throw new MailError(400, 'Invalid Idempotency-Key.');
  }

  let preloadedConfig: ResolvedMailConfig | null | undefined;
  if (key === null) {
    preloadedConfig = await loadMailConfig(env);
    if (!preloadedConfig) throw new MailError(403, 'Sending is disabled.');
  }

  const { message, replyToId } = await readMessage(request);
  const original = JSON.stringify({ ...message, replyToId });

  // Replay the reserved request itself, not mutable inbox metadata or routing.
  // Legacy replies already store replyToId and the headers derived during sending.
  async function replay() {
    if (key === null) return;
    let prior: Attempt | null;
    const lookup = (columns: string) => db
      .prepare(`SELECT id, message, ${statusColumn}, ${columns} FROM sent_emails WHERE request_key = ?`)
      .bind(key)
      .first<Attempt>();
    try {
      prior = await lookup(idsColumn);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (/no such table:\s*sent_emails\b/i.test(error.message)) return;
      // 004 receipts are safe to read while awaiting 005, without inventing a header ID.
      if (!/no such column:\s*message_id\b/i.test(error.message)) throw error;
      prior = await lookup(legacyIdsColumn);
    }
    if (!prior) return;
    const saved = JSON.parse(prior.message);
    if (saved.replyToId) delete saved.headers;
    if (JSON.stringify(saved) !== original) {
      throw new MailError(409, 'Idempotency-Key already used for another message.');
    }
    return result(prior.id, prior.status, prior);
  }

  const previous = await replay();
  if (previous) return previous;

  let config: ResolvedMailConfig;
  let route: ReturnType<ResolvedMailConfig['resolve']>;
  try {
    const resolved = preloadedConfig === undefined ? await loadMailConfig(env) : preloadedConfig;
    if (!resolved) throw new MailError(403, 'Sending is disabled.');
    config = resolved;
    route = config.resolve(message.from);
    if (replyToId) message.headers = await threadHeaders(db, replyToId);
  } catch (error) {
    // Another identical request may have reserved the key during the lookup.
    const previous = await replay();
    if (previous) return previous;
    throw error;
  }

  const id = crypto.randomUUID();
  const payload = JSON.stringify({ ...message, replyToId });
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const rateWindowStart = new Date(now - 60000).toISOString();
  // Reserve before external I/O. Check the same enabled configuration revision
  // that authorized this send, together with the unique key and rolling limit.
  // An admin may disable or edit routing while we await the message body.
  let reserved: D1Result;
  try {
    reserved = await db
      .prepare(
        `INSERT INTO sent_emails (id, request_key, provider, message, status, created_at, message_id, sender, recipients, subject)
     SELECT ?, ?, ?, ?, 'sending', ?, NULL, ?, ?, ?
     WHERE EXISTS(SELECT 1 FROM mail_settings WHERE id = 1 AND enabled = 1 AND updated_at = ?)
       AND (SELECT count(*) FROM sent_emails WHERE created_at > ?) < ?
     ON CONFLICT(request_key) DO NOTHING`,
      )
      .bind(
        id,
        key,
        route.name,
        payload,
        createdAt,
        message.from,
        JSON.stringify(message.to),
        message.subject,
        config.updatedAt,
        rateWindowStart,
        config.limit,
      )
      .run();
  } catch (error) {
    if (!(error instanceof Error) || !/has no column named\s+(sender|recipients|subject)\b/i.test(error.message)) {
      throw error;
    }
    reserved = await db
      .prepare(
        `INSERT INTO sent_emails (id, request_key, provider, message, status, created_at, message_id)
     SELECT ?, ?, ?, ?, 'sending', ?, NULL
     WHERE EXISTS(SELECT 1 FROM mail_settings WHERE id = 1 AND enabled = 1 AND updated_at = ?)
       AND (SELECT count(*) FROM sent_emails WHERE created_at > ?) < ?
     ON CONFLICT(request_key) DO NOTHING`,
      )
      .bind(
        id,
        key,
        route.name,
        payload,
        createdAt,
        config.updatedAt,
        rateWindowStart,
        config.limit,
      )
      .run();
  }
  if (!reserved.meta.changes) {
    const previous = await replay();
    if (previous) return previous;
    const current = await db
      .prepare('SELECT enabled, updated_at FROM mail_settings WHERE id = 1')
      .first<{ enabled: number; updated_at: string }>();
    if (!current?.enabled) throw new MailError(403, 'Sending is disabled.');
    if (current.updated_at !== config.updatedAt) {
      throw new MailError(409, 'Mail settings changed. Retry the original request.');
    }
    throw new MailError(429, 'Sending limit reached. Wait one minute.');
  }

  let status: Attempt['status'] = 'accepted';
  let receipt = noReceipt;
  try {
    receipt = await route.provider.send(message, id);
  } catch (error) {
    const failure = error instanceof ProviderFailure ? error : undefined;
    status = failure?.status ?? 'unknown';
    console.error({
      id, provider: route.provider.kind, status,
      reason: failure?.reason ?? 'provider_unconfirmed', upstreamStatus: failure?.upstreamStatus,
    });
  }
  try {
    await db
      .prepare('UPDATE sent_emails SET status = ?, provider_id = ?, message_id = ? WHERE id = ?')
      .bind(status, receipt.providerId, receipt.messageId, id)
      .run();
  } catch {
    // Keep the reservation even when the final update couldn't be persisted.
    console.error({ id, provider: route.provider.kind, status: 'unknown', reason: 'd1_finalize' });
    return result(id, 'unknown', noReceipt);
  }
  return result(id, status, receipt);
}

// History does not depend on a configured/enabled provider. Databases on
// migrations 004–006 fall back to json_extract metadata (and NULL messageId on
// 004) until migration 007 is applied. Only a database with no outbound table
// is receive-only.
async function withHistoryColumns<T>(query: (columns: HistoryColumns) => Promise<T>): Promise<T> {
  const full: HistoryColumns = {
    ids: idsColumn,
    metadata: metadataColumns,
    senderFilter: senderFilterColumn,
  };
  const pre007: HistoryColumns = {
    ids: idsColumn,
    metadata: legacyMetadataColumns,
    senderFilter: legacySenderFilterColumn,
  };
  const pre005: HistoryColumns = {
    ids: legacyIdsColumn,
    metadata: legacyMetadataColumns,
    senderFilter: legacySenderFilterColumn,
  };
  try {
    try {
      return await query(full);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (/no such column:\s*(sender|recipients|subject)\b/i.test(error.message)) {
        try {
          return await query(pre007);
        } catch (inner) {
          if (!(inner instanceof Error) || !/no such column:\s*message_id\b/i.test(inner.message)) throw inner;
          return await query(pre005);
        }
      }
      if (/no such column:\s*message_id\b/i.test(error.message)) {
        return await query(pre005);
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof Error && /no such table:\s*sent_emails\b/i.test(error.message)) {
      throw new MailError(403, 'Sent history is unavailable. Apply outbound mail migrations.');
    }
    throw error;
  }
}

async function history(db: D1Database, url: URL, id?: string) {
  if (id) {
    const row = await withHistoryColumns((columns) => db
      .prepare(`SELECT id, ${statusColumn}, ${columns.ids}, created_at AS createdAt, message FROM sent_emails WHERE id = ?`)
      .bind(id)
      .first<Attempt & { createdAt: string }>());
    if (!row) throw new MailError(404, 'Sent message not found.');
    return { ...row, message: JSON.parse(row.message) };
  }
  const pageParam = url.searchParams.get('page');
  const cursorParam = url.searchParams.get('cursor');
  const page = Math.max(1, Math.min(1000000, parseInt(pageParam ?? '', 10) || 1));
  const cursor = cursorParam === null ? null : decodeCursor(cursorParam);
  if (cursorParam !== null && !cursor) throw new MailError(400, 'Invalid cursor.');
  if (cursor && pageParam !== null && page > 1) {
    throw new MailError(400, 'Use either cursor or page, not both.');
  }
  const from = url.searchParams.get('from');
  if (from !== null && !isMailbox(from)) throw new MailError(400, 'Invalid from filter.');
  const rows = await withHistoryColumns((columns) => {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (from !== null) {
      clauses.push(columns.senderFilter);
      params.push(from);
    }
    if (cursor) {
      clauses.push('created_at <= ? AND (created_at < ? OR rowid > ?)');
      params.push(cursor.timestamp, cursor.timestamp, cursor.rowid);
    }
    const filter = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    const pagination = cursor ? 'LIMIT 21' : 'LIMIT 21 OFFSET ?';
    return db
      .prepare(
        `SELECT rowid AS _rowid, id, ${statusColumn}, ${columns.ids}, created_at AS createdAt, ${columns.metadata}
       FROM sent_emails${filter} ORDER BY created_at DESC, rowid ASC ${pagination}`,
      )
      .bind(...params, ...(cursor ? [] : [(page - 1) * 20]))
      .all<{ _rowid: number; createdAt: string; recipients: string }>();
  });
  const hasMore = rows.results.length > 20;
  const pageRows = rows.results.slice(0, 20);
  const lastRow = pageRows.at(-1);
  const nextCursor = hasMore && lastRow ? encodeCursor(lastRow.createdAt, lastRow._rowid) : null;
  const items = pageRows.map(({ _rowid: _, recipients, ...row }) => ({
    ...row,
    to: JSON.parse(recipients),
  }));
  return { items, page: cursor ? null : page, hasMore, nextCursor };
}

export async function handleMail(request: Request, env: MailEnv, url: URL, path: string) {
  try {
    if (path === '/api/mail/settings') {
      if (request.method === 'GET') {
        return { code: 200, body: await getMailSettingsView(env) };
      }
      if (request.method === 'PUT') {
        const data = await readJsonBody(request, 64 * 1024);
        return { code: 200, body: await saveMailSettings(env, data) };
      }
    }
    if (request.method === 'GET' && (path === '/api/sent' || path.startsWith('/api/sent/'))) {
      return { code: 200, body: await history(env.DB, url, path.split('/')[3]) };
    }
    if (request.method === 'GET' && path === '/api/mail/config') {
      const config = await loadMailConfig(env);
      return { code: 200, body: { senders: config?.senders ?? [], separateSecret: !!env.SEND_SECRET } };
    }
    if (request.method === 'POST' && path === '/api/send') return await send(request, env);
    throw new MailError(404, 'Not found.');
  } catch (error) {
    if (error instanceof MailError) return { code: error.status, body: { error: error.message } };
    return {
      code: 500,
      body: { error: 'Mail service unavailable. Check the D1 migration and Worker settings.' },
    };
  }
}
