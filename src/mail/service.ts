import { getMailConfig } from './config';
import { isMessageId, maxReferenceCount, maxReferencesLength, parseReferences, withParent } from './threading';
import { isMailbox, isObject, MailError, ProviderFailure, type MailEnv, type Message, type Receipt } from './types';

type Config = NonNullable<ReturnType<typeof getMailConfig>>;
const fields = new Set([
  'from', 'fromName', 'to', 'subject', 'text', 'html', 'replyTo', 'replyToId', 'inReplyTo', 'references',
]);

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
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new MailError(415, 'Send a JSON message.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new MailError(400, 'Message required.');
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 256 * 1024) {
      await reader.cancel();
      throw new MailError(413, 'Message exceeds 256 KiB.');
    }
    body += decoder.decode(value, { stream: true });
  }
  let data: unknown;
  try {
    data = JSON.parse(body + decoder.decode());
  } catch {
    throw new MailError(400, 'Invalid JSON.');
  }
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
const noReceipt: Receipt = { providerId: null, messageId: null };
const idsColumn = 'provider_id AS providerId, message_id AS messageId';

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

async function send(request: Request, db: D1Database, config: Config) {
  const key = request.headers.get('Idempotency-Key');
  if (key !== null && !/^[\x21-\x7e]{1,128}$/.test(key)) {
    throw new MailError(400, 'Invalid Idempotency-Key.');
  }
  const { message, replyToId } = await readMessage(request);
  const route = config.resolve(message.from);
  if (replyToId) message.headers = await threadHeaders(db, replyToId);

  const id = crypto.randomUUID();
  const payload = JSON.stringify({ ...message, replyToId });
  const now = Date.now();
  // Reserve before external I/O. The unique key and rolling limit are checked
  // in the same SQLite statement, including for simultaneous submissions.
  const reserved = await db
    .prepare(
      `INSERT INTO sent_emails (id, request_key, provider, message, status, created_at, message_id)
     SELECT ?, ?, ?, ?, 'sending', ?, NULL
     WHERE (SELECT count(*) FROM sent_emails WHERE created_at > ?) < ?
     ON CONFLICT(request_key) DO NOTHING`,
    )
    .bind(
      id,
      key,
      route.name,
      payload,
      new Date(now).toISOString(),
      new Date(now - 60000).toISOString(),
      config.limit,
    )
    .run();
  if (!reserved.meta.changes) {
    const prior =
      key &&
      (await db
        .prepare(`SELECT id, message, ${statusColumn}, ${idsColumn} FROM sent_emails WHERE request_key = ?`)
        .bind(key)
        .first<Attempt>());
    if (!prior) throw new MailError(429, 'Sending limit reached. Wait one minute.');
    if (prior.message !== payload)
      throw new MailError(409, 'Idempotency-Key already used for another message.');
    return result(prior.id, prior.status, prior);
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

async function history(db: D1Database, url: URL, id?: string) {
  if (id) {
    const row = await db
      .prepare(`SELECT id, ${statusColumn}, ${idsColumn}, created_at AS createdAt, message FROM sent_emails WHERE id = ?`)
      .bind(id)
      .first<Attempt & { createdAt: string }>();
    if (!row) throw new MailError(404, 'Sent message not found.');
    return { ...row, message: JSON.parse(row.message) };
  }
  const page = Math.max(1, Math.min(1000000, parseInt(url.searchParams.get('page') ?? '', 10) || 1));
  const from = url.searchParams.get('from');
  if (from !== null && !isMailbox(from)) throw new MailError(400, 'Invalid from filter.');
  const filter = from === null ? '' : " WHERE json_extract(message, '$.from') COLLATE NOCASE = ?";
  const rows = await db
    .prepare(
      `SELECT id, ${statusColumn}, ${idsColumn}, created_at AS createdAt, json_extract(message, '$.from') AS sender,
       json_extract(message, '$.to') AS recipients, json_extract(message, '$.subject') AS subject
     FROM sent_emails${filter} ORDER BY created_at DESC, rowid DESC LIMIT 21 OFFSET ?`,
    )
    .bind(...(from === null ? [] : [from]), (page - 1) * 20)
    .all<{ recipients: string }>();
  const items = rows.results
    .slice(0, 20)
    .map(({ recipients, ...row }) => ({ ...row, to: JSON.parse(recipients) }));
  return { items, page, hasMore: rows.results.length > 20 };
}

export async function handleMail(request: Request, env: MailEnv, url: URL, path: string) {
  try {
    if (request.method === 'GET' && (path === '/api/sent' || path.startsWith('/api/sent/'))) {
      if (!env.MAIL_PROVIDER && env.MAIL_CONFIG === undefined)
        throw new MailError(403, 'Sending is disabled.');
      return { code: 200, body: await history(env.DB, url, path.split('/')[3]) };
    }
    const config = getMailConfig(env);
    if (request.method === 'GET' && path === '/api/mail/config') {
      return { code: 200, body: { senders: config?.senders ?? [], separateSecret: !!env.SEND_SECRET } };
    }
    if (!config) throw new MailError(403, 'Sending is disabled.');
    if (request.method === 'POST' && path === '/api/send') return await send(request, env.DB, config);
    throw new MailError(404, 'Not found.');
  } catch (error) {
    if (error instanceof MailError) return { code: error.status, body: { error: error.message } };
    return {
      code: 500,
      body: { error: 'Mail service unavailable. Check the D1 migration and Worker settings.' },
    };
  }
}
