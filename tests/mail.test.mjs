import PostalMime from 'postal-mime';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { configureMail, execute, fixture, schema } from './worker.mjs';

const resendSettings = {
  enabled: true,
  rateLimit: 10,
  providers: { default: { type: 'resend', secret: 'resend-test' } },
  routes: { '*@example.com': 'default' },
};
const message = {
  from: 'shop@example.com',
  to: ['buyer@example.org'],
  subject: 'Receipt',
  text: 'Thanks!',
};

async function setup(t, bindings = {}, init = schema, mailSettings) {
  const app = await fixture(bindings, init);
  t.after(() => app.mf.dispose());
  if (mailSettings) await configureMail(app.api, mailSettings);
  return app;
}

test('disabled by default and inbox survives migration from an old database', async (t) => {
  const old = schema
    .split('CREATE TABLE IF NOT EXISTS sent_emails')[0]
    .replace(/verification_link TEXT,[^)]*/, 'verification_link TEXT\n')
    .replace(/CREATE INDEX IF NOT EXISTS idx_emails_envelope_received[^;]+;/, '');
  const { db, send, api, calls } = await setup(t, {}, old);
  assert.equal((await send(message)).status, 403);
  assert.deepEqual((await (await api('/api/mail/config')).json()).senders, []);
  assert.equal((await api('/api/mail/settings')).status, 503);
  assert.equal(
    (await api('/fixture/incoming', { method: 'POST', body: 'Subject: Hello\r\n\r\nBody' })).status,
    200,
  );
  await execute(db, await readFile('schema/migration_004_outbound.sql', 'utf8'));
  const list = await (await api('/api/emails')).json();
  assert.equal(list.items[0].subject, 'Hello');
  assert.equal((await (await api('/api/emails/' + list.items[0].id)).json()).replyTo, null);
  await execute(db, await readFile('schema/migration_005_mail_threads.sql', 'utf8'));
  const migrated = (await (await api('/api/emails?address=shop%40example.com')).json()).items[0];
  assert.equal(migrated.id, list.items[0].id);
  assert.equal(migrated.messageId, null);
  assert.deepEqual(migrated.references, []);
  await execute(db, await readFile('schema/migration_006_mail_settings.sql', 'utf8'));
  const settings = await (await api('/api/mail/settings')).json();
  assert.equal(settings.enabled, false);
  assert.equal(settings.rateLimit, 10);
  assert.deepEqual(settings.providers, {});
  assert.deepEqual(settings.routes, {});
  assert.equal(settings.capabilities.encryptionConfigured, true);
  assert.equal(calls.length, 0);
});

test('separate send key, CORS, exact route precedence, wildcard and Cloudflare binding', async (t) => {
  const { send, api, calls, db } = await setup(
    t,
    { SEND_SECRET: 'sender' },
    schema,
    {
      enabled: true,
      rateLimit: 10,
      providers: {
        special: { type: 'custom', endpoint: 'https://gateway.test/send', secret: 'custom-key' },
        common: { type: 'resend', secret: 'key' },
        native: { type: 'cloudflare' },
      },
      routes: {
        '*@example.com': 'common',
        'shop@example.com': 'special',
        'info@example.net': 'native',
      },
    },
  );
  const options = await api('/api/send', { method: 'OPTIONS' });
  assert.match(options.headers.get('access-control-allow-methods'), /POST/);
  assert.match(options.headers.get('access-control-allow-methods'), /PUT/);
  assert.match(options.headers.get('access-control-allow-headers'), /Idempotency-Key/);
  assert.equal((await api('/api/send', { method: 'POST' })).status, 401);
  assert.equal((await api('/api/sent', { token: 'sender' })).status, 401);
  assert.equal((await api('/api/mail/settings', { token: 'sender' })).status, 401);
  assert.deepEqual(await (await api('/api/mail/config')).json(), {
    senders: ['*@example.com', 'shop@example.com', 'info@example.net'],
    separateSecret: true,
  });
  const post = (from) => send({ ...message, from, replyTo: 'help@example.com' }, null, 'sender');
  assert.equal((await post('shop@sub.example.com')).status, 403);
  for (const from of ['Shop@Example.com', 'other@example.com', 'info@example.net']) {
    assert.equal((await post(from)).status, 202);
  }
  assert.equal(calls[0].url, 'https://gateway.test/send');
  assert.equal(calls[0].headers.get('Authorization'), 'Bearer custom-key');
  assert.equal(calls[0].body.replyTo, 'help@example.com');
  assert.equal(calls[1].url, 'https://api.resend.com/emails');
  assert.equal(calls[1].headers.get('Authorization'), 'Bearer key');
  assert.equal(calls[1].body.reply_to, 'help@example.com');
  assert.equal(calls.length, 2);
  assert.equal(
    (await db.prepare("SELECT status FROM sent_emails WHERE provider = 'native'").first()).status,
    'accepted',
  );
});

test('reply uses trusted thread headers, history is separate and paginated', async (t) => {
  const { api, send, calls } = await setup(t, {}, schema, resendSettings);
  const raw = [
    'From: Alice <alice@example.org>',
    'Reply-To: Sales <sales@example.org>',
    'To: Someone else <public@example.com>',
    'Subject: Order',
    'Message-ID: <parent@example.org>',
    'References: <root@example.org>',
    '',
    'Hello',
  ].join('\r\n');
  await api('/fixture/incoming', { method: 'POST', body: raw });
  const { items } = await (await api('/api/emails')).json();
  const original = await (await api('/api/emails/' + items[0].id)).json();
  assert.equal(original.address, 'shop@example.com');
  assert.equal(original.replyTo, 'sales@example.org');
  const reply = { ...message, replyToId: original.id, to: [original.replyTo], html: '<b>Thanks!</b>' };
  const res = await send(reply, 'one');
  assert.equal(res.status, 202);
  const { id, status } = await res.json();
  assert.equal(status, 'accepted');
  assert.equal(calls[0].headers.get('Idempotency-Key'), id);
  assert.deepEqual(calls[0].body.headers, {
    'In-Reply-To': '<parent@example.org>',
    References: '<root@example.org> <parent@example.org>',
  });
  assert.equal(calls[0].body.replyToId, undefined);
  const sent = await (await api('/api/sent')).json();
  assert.deepEqual(sent.items[0].to, [original.replyTo]);
  assert.equal(sent.items[0].id, id);
  assert.equal(sent.hasMore, false);
  assert.equal((await (await api('/api/sent/' + id)).json()).message.html, reply.html);
  assert.equal((await (await api('/api/emails')).json()).total, 1);
  assert.equal((await send({ ...reply, replyToId: 'deleted' })).status, 404);
});

test('reject invalid messages, injection, unconfigured senders and oversized requests before sending', async (t) => {
  const { send, calls } = await setup(t, {}, schema, {
    enabled: true,
    rateLimit: 10,
    providers: { default: { type: 'resend', secret: 'resend-test' } },
    routes: { [message.from]: 'default' },
  });
  for (const input of [
    { from: 'user@example.org\r\nBcc: user@example.com' },
    { to: [] },
    { to: ['a@example.com,foo@example.com'] },
    { subject: 'Test\r\nBcc: x@y.com' },
    { text: '  ' },
    { headers: { From: 'anyone' } },
    { attachments: [] },
    { replyTo: 'bad' },
    { to: Array(11).fill('a@example.com') },
  ]) {
    assert.equal((await send({ ...message, ...input })).status, 400);
  }
  assert.equal((await send({ ...message, from: 'other@example.com' })).status, 403);
  assert.equal((await send({ ...message, text: 'x'.repeat(262144) })).status, 413);
  assert.equal(calls.length, 0);
});

test('atomic quota, idempotency and uncertain outcomes never trigger automatic retries', async (t) => {
  const { send, calls } = await setup(t, {}, schema, { ...resendSettings, rateLimit: 3 });
  const pair = await Promise.all([send(message, 'same'), send(message, 'same')]);
  assert.ok(pair.some((r) => r.status === 202));
  const accepted = await pair.find((r) => r.status === 202).json();
  assert.deepEqual(await (await send(message, 'same')).json(), accepted);
  assert.equal((await send({ ...message, subject: 'other' }, 'same')).status, 409);
  assert.equal(calls.length, 1);
  for (const [subject, status] of [
    ['reject', 'failed'],
    ['timeout', 'unknown'],
  ]) {
    const response = await send({ ...message, subject }, subject);
    const result = await response.json();
    assert.equal(result.status, status);
    assert.doesNotMatch(result.error, /sensitive/);
    assert.deepEqual(await (await send({ ...message, subject }, subject)).json(), result);
  }
  assert.equal((await send(message)).status, 429);
  assert.equal(calls.length, 3);
});

test('invalid provider settings fail closed without disclosing credentials', async (t) => {
  const { api, db, send, calls } = await setup(t);
  const badSave = await api('/api/mail/settings', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: true,
      rateLimit: 10,
      providers: {
        gw: { type: 'custom', endpoint: 'http://insecure.test', secret: 'sensitive' },
      },
      routes: { [message.from]: 'gw' },
    }),
  });
  assert.equal(badSave.status, 400);
  assert.doesNotMatch(await badSave.text(), /sensitive/);

  await db
    .prepare(
      `INSERT INTO mail_settings (id, enabled, rate_limit, config, updated_at)
       VALUES (1, 1, 10, ?, '2026-01-01T00:00:00.000Z')`,
    )
    .bind(
      JSON.stringify({
        providers: { gw: { type: 'custom', endpoint: 'http://insecure.test', encryptedSecret: 'sensitive' } },
        routes: { [message.from]: 'gw' },
      }),
    )
    .run();
  const response = await send(message);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /sensitive/);
  assert.equal(calls.length, 0);
});

const smtpProviderConfig = {
  type: 'smtp',
  host: 'smtp.test',
  port: 465,
  security: 'tls',
  username: 'user',
  secret: 'password',
};

test('implicit TLS and AUTH PLAIN submit a Unicode MIME message without DATA injection', async (t) => {
  const { calls, send } = await setup(t, {}, schema, {
    enabled: true,
    rateLimit: 10,
    providers: { smtp: smtpProviderConfig },
    routes: { [message.from]: 'smtp' },
  });
  const body = {
    ...message,
    subject: '一封很长的测试邮件 📧'.repeat(5),
    text: 'Hello\n.\nQUIT\n你好',
    html: '<b>Hello</b>',
    replyTo: 'alice@example.com',
    to: ['one@example.org', 'two@example.org'],
  };
  const res = await send(body);
  assert.equal(res.status, 202);
  const lines = calls[0].body;
  assert.deepEqual(lines.slice(0, 7), [
    'on',
    'EHLO example.com',
    'AUTH PLAIN ' + btoa('\0user\0password'),
    'MAIL FROM:<shop@example.com>',
    'RCPT TO:<one@example.org>',
    'RCPT TO:<two@example.org>',
    'DATA',
  ]);
  assert.equal(lines.at(-1), 'QUIT');
  assert.equal(lines[7].split('\r\n.').length, 2);
  const parsed = await PostalMime.parse(lines[7].slice(0, -3));
  assert.equal(parsed.subject, body.subject);
  assert.equal(parsed.text.trim(), body.text.replaceAll('\n', '\r\n'));
  assert.equal(parsed.html.trim(), body.html);
  assert.equal(parsed.replyTo[0].address, body.replyTo);
  assert.deepEqual(
    parsed.to.map((item) => item.address),
    body.to,
  );
});

test('STARTTLS reissues EHLO before AUTH LOGIN and refuses downgrade', async (t) => {
  const tls = await setup(t, {}, schema, {
    enabled: true,
    rateLimit: 10,
    providers: {
      smtp: { ...smtpProviderConfig, host: 'login.test', port: 587, security: 'starttls' },
    },
    routes: { [message.from]: 'smtp' },
  });
  assert.equal((await tls.send(message)).status, 202);
  assert.deepEqual(tls.calls[0].body.slice(0, 8), [
    'starttls',
    'EHLO example.com',
    'STARTTLS',
    'upgraded',
    'EHLO example.com',
    'AUTH LOGIN',
    btoa('user'),
    btoa('password'),
  ]);
  const insecure = await setup(t, {}, schema, {
    enabled: true,
    rateLimit: 10,
    providers: {
      smtp: { ...smtpProviderConfig, host: 'downgrade.test', port: 587, security: 'starttls' },
    },
    routes: { [message.from]: 'smtp' },
  });
  assert.equal((await (await insecure.send(message)).json()).status, 'failed');
  assert.equal(insecure.calls.length, 1);
  assert.deepEqual(insecure.calls[0].body, ['starttls', 'EHLO example.com']);
});

test('old reservations become unknown and remain protected across pages and retries', async (t) => {
  const { db, api, calls, send } = await setup(t, {}, schema, resendSettings);
  const { id } = await (await send(message, 'stale')).json();
  await db
    .prepare("UPDATE sent_emails SET status = 'sending', created_at = '2001-01-01T00:00:00.000Z'")
    .run();
  await db
    .prepare(
      `WITH RECURSIVE seq(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM seq WHERE x < 20)
    INSERT INTO sent_emails(id, provider, message, status, created_at)
    SELECT x, 'default', ?, 'accepted', '2002-01-01T00:00:00.000Z' FROM seq`,
    )
    .bind(JSON.stringify(message))
    .run();
  assert.equal((await (await api('/api/sent')).json()).hasMore, true);
  const { items } = await (await api('/api/sent?page=2')).json();
  assert.equal(items[0].id, id);
  assert.equal(items[0].status, 'unknown');
  assert.equal((await (await send(message, 'stale')).json()).status, 'unknown');
  assert.equal(calls.length, 1);
});
