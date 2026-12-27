import assert from 'node:assert/strict';
import test from 'node:test';
import PostalMime from 'postal-mime';
import { configureMail, fixture, schema } from './worker.mjs';

const message = { from: 'support@example.com', to: ['customer@example.org'], subject: 'Ticket 25', text: 'Thanks' };
const smtpSettings = (overrides = {}) => ({
  enabled: true,
  rateLimit: 10,
  providers: {
    smtp: {
      type: 'smtp',
      host: 'smtp.test',
      port: 465,
      security: 'tls',
      username: 'test-user',
      secret: 'fixture-password',
      ...overrides,
    },
  },
  routes: { [message.from]: 'smtp' },
});
const resendSettings = {
  enabled: true,
  rateLimit: 10,
  providers: { resend: { type: 'resend', secret: 'fixture-token' } },
  routes: { '*@example.com': 'resend' },
};

async function setup(t, mailSettings, bindings = {}) {
  const app = await fixture(bindings, schema);
  t.after(() => app.mf.dispose());
  if (mailSettings) await configureMail(app.api, mailSettings);
  return app;
}

test('SMTP receipt, replay and sent details expose the actual MIME ID; envelope stays bare', async (t) => {
  const { send, calls, api } = await setup(t, smtpSettings());
  const input = { ...message, fromName: 'Support, "Team"', inReplyTo: '<parent@example.org>',
    references: ['<parent@example.org>', '<root@example.org>'] };
  const first = await send(input, 'smtp-submit');
  assert.equal(first.status, 202);
  const result = await first.json();
  assert.equal(result.messageId, '<' + result.id + '@example.com>');
  assert.equal(result.providerId, result.messageId);
  assert.deepEqual(await (await send(input, 'smtp-submit')).json(), result);
  assert.equal(calls.length, 1);
  const session = calls[0].body;
  assert.ok(session.includes('MAIL FROM:<support@example.com>'));
  const wire = session.find((line) => line.startsWith('From:')).slice(0, -3);
  const mime = await PostalMime.parse(wire);
  assert.deepEqual(mime.from, { name: input.fromName, address: message.from });
  assert.equal(mime.messageId, result.messageId);
  assert.equal(mime.inReplyTo, input.inReplyTo);
  assert.equal(mime.references, '<root@example.org> <parent@example.org>');
  assert.match(wire, /^Subject: Ticket 25\r?$/m);
  assert.match(wire, /^Date: [^\r\n]+ \+0000\r?$/m);
  const stored = await (await api('/api/sent/' + result.id)).json();
  assert.equal(stored.providerId, result.providerId);
  assert.equal(stored.messageId, result.messageId);
  assert.equal(stored.message.from, message.from);
  assert.equal(stored.message.fromName, input.fromName);

  const followup = { ...message, fromName: '客服团队', inReplyTo: result.messageId, subject: '更新通知' };
  assert.equal((await send(followup)).status, 202);
  const nextWire = calls[1].body.find((line) => line.startsWith('From:')).slice(0, -3);
  const nextMime = await PostalMime.parse(nextWire);
  assert.equal(nextMime.from.name, followup.fromName);
  assert.equal(nextMime.subject, followup.subject);
  assert.equal(nextMime.inReplyTo, result.messageId);
  assert.equal(nextMime.references, result.messageId);
});

test('a valid long sender domain yields an SMTP ID that can be used to follow up', async (t) => {
  const domain = Array(4).fill('a'.repeat(60)).join('.');
  const from = 'x@' + domain;
  const { send } = await setup(t, {
    ...smtpSettings(),
    routes: { [from]: 'smtp' },
  });
  const first = await send({ ...message, from });
  assert.equal(first.status, 202);
  const { id, messageId } = await first.json();
  assert.equal(messageId, '<' + id + '@' + domain + '>');
  assert.equal((await send({ ...message, from, inReplyTo: messageId })).status, 202);
});

test('HTTP and native bindings distinguish a tracking receipt from a confirmed Message-ID', async (t) => {
  const { send, calls, api } = await setup(t, {
    enabled: true,
    rateLimit: 10,
    providers: {
      gw: { type: 'custom', endpoint: 'https://gateway.test/send', secret: 'gateway-token' },
      resend: { type: 'resend', secret: 'fixture-token' },
      native: { type: 'cloudflare' },
    },
    routes: { 'support@example.com': 'gw', '*@example.com': 'resend', 'info@example.net': 'native' },
  });
  const body = { ...message, fromName: 'ACME, Support', subject: 'contract-gateway-rfc-id' };
  const custom = await (await send(body, 'custom')).json();
  assert.equal(custom.status, 'accepted');
  assert.equal(custom.providerId, 'upstream-123');
  assert.equal(custom.messageId, '<confirmed@gateway.test>');
  assert.equal(calls[0].body.from, message.from);
  assert.equal(calls[0].body.fromName, body.fromName);
  assert.deepEqual(await (await send(body, 'custom')).json(), custom);
  assert.equal((await (await api('/api/sent/' + custom.id)).json()).messageId, custom.messageId);

  // Existing gateways need only return { id, status }; no fabricated RFC ID.
  const oldGateway = await (await send(message)).json();
  assert.equal(oldGateway.messageId, null);
  assert.equal(oldGateway.providerId, 'upstream-123');
  const other = { ...body, from: 'HELLO@Example.com', inReplyTo: custom.messageId };
  const ordinary = await (await send(other)).json();
  assert.equal(ordinary.messageId, null);
  assert.equal(ordinary.providerId, 'upstream-123');
  assert.equal(calls[2].body.from, '"ACME, Support" <HELLO@Example.com>');
  assert.ok(!Object.hasOwn(calls[2].body, 'fromName'));
  assert.equal(calls[2].body.headers['In-Reply-To'], custom.messageId);

  // Miniflare accepts a named native binding address locally; no email leaves the fixture.
  assert.equal((await send({ ...body, from: 'info@example.net' })).status, 202);
  const scoped = await (await api('/api/sent?from=hello%40example.com')).json();
  assert.deepEqual(scoped.items.map((item) => item.id), [ordinary.id]);
  assert.deepEqual((await (await api('/api/sent?from=absent%40example.com')).json()).items, []);
  assert.equal((await api('/api/sent?from=')).status, 400);
});

test('thread metadata and display names are validated before reservation or transport', async (t) => {
  const { send, calls, db } = await setup(t, resendSettings);
  const parent = '<p@example.org>';
  for (const invalid of [
    { inReplyTo: 'upstream-uuid' }, { inReplyTo: '<x @example.org>' }, { inReplyTo: parent + '\n' },
    { references: parent }, { references: [17] }, { references: Array(33).fill(parent) },
    { references: Array.from({ length: 8 }, (_, i) => '<' + 'x'.repeat(110) + i + '@test>') },
    { replyToId: 'inbox-id', inReplyTo: parent }, { replyToId: 'inbox-id', references: [] },
    { fromName: 'first\nsecond' }, { fromName: 'x'.repeat(129) }, { fromName: '  ' },
  ]) {
    assert.equal((await send({ ...message, ...invalid })).status, 400, JSON.stringify(invalid));
  }
  assert.equal(calls.length, 0);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM sent_emails').first('n'), 0);
});

test('auditable provider failures expose only a fixed diagnostic stage and upstream status', async (t) => {
  for (const [settings, input, provider, reason, upstreamStatus, status] of [
    [smtpSettings({ host: 'smtp-auth-denied.test' }), message, 'smtp', 'smtp_auth', 535, 'failed'],
    [smtpSettings({ host: 'smtp-sender-denied.test' }), message, 'smtp', 'smtp_envelope_from', 550, 'failed'],
    [resendSettings, { ...message, subject: 'reject' }, 'resend', 'http_response', 403, 'failed'],
    [resendSettings, { ...message, subject: 'timeout' }, 'resend', 'http_response', 504, 'unknown'],
  ]) {
    const { send, api } = await setup(t, settings);
    const res = await send(input);
    assert.equal(res.status, 502);
    const result = await res.json();
    assert.equal(result.status, status);
    assert.equal(result.providerId, null);
    assert.equal(result.messageId, null);
    // Exact log shape: no upstream reply, request data, host or credentials.
    assert.deepEqual(await (await api('/fixture/logs')).json(), [[{
      id: result.id, provider, status, reason, upstreamStatus,
    }]]);
    assert.ok(!Object.hasOwn(result, 'reason'));
    assert.ok(!Object.hasOwn(result, 'upstreamStatus'));
  }
});

test('pre-005 outbound schema fails closed before contacting the provider', async (t) => {
  const { send, db, calls } = await setup(t, resendSettings);
  await db.prepare('ALTER TABLE sent_emails DROP COLUMN message_id').run();
  assert.equal((await send(message)).status, 500);
  assert.equal(calls.length, 0);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM sent_emails').first('n'), 0);
});

test('a reply replays its receipt after the original is deleted without bypassing send authentication', async (t) => {
  const { api, send, calls } = await setup(t, resendSettings, { SEND_SECRET: 'sender' });
  await api('/fixture/incoming', {
    method: 'POST',
    body: 'From: customer@example.org\r\nMessage-ID: <original@example.org>\r\nSubject: Ticket\r\n\r\nHello',
  });
  const original = (await (await api('/api/emails')).json()).items[0].id;
  const input = { ...message, replyToId: original };
  const first = await send(input, 'reply', 'sender');
  assert.equal(first.status, 202);
  const receipt = await first.json();
  assert.equal((await api('/api/emails/' + original, { method: 'DELETE' })).status, 204);
  assert.equal((await api('/api/send', { method: 'POST', headers: { 'Idempotency-Key': 'reply' } })).status, 401);
  const retry = await send(input, 'reply', 'sender');
  assert.equal(retry.status, 202);
  assert.deepEqual(await retry.json(), receipt);
  assert.equal((await send({ ...input, subject: 'Changed' }, 'reply', 'sender')).status, 409);
  assert.equal((await send({ ...input, replyToId: 'different' }, 'reply', 'sender')).status, 409);
  assert.equal((await send({ ...input, inReplyTo: '<original@example.org>' }, 'reply', 'sender')).status, 400);
  assert.equal((await send(input, 'fresh', 'sender')).status, 404);
  assert.equal(calls.length, 1);
});

test('legacy reservations are replayable despite disabled, changed or invalid sender settings', async (t) => {
  const input = { ...message, replyToId: 'deleted' };
  const cases = [
    { settings: undefined, corrupt: false, freshStatus: 403 },
    {
      settings: { ...resendSettings, routes: { '*@new-domain.example.net': 'resend' } },
      corrupt: false,
      freshStatus: 403,
    },
    { settings: undefined, corrupt: true, freshStatus: 503 },
  ];
  for (const { settings, corrupt, freshStatus } of cases) {
    const { db, send, calls } = await setup(t, settings);
    if (corrupt) {
      await db
        .prepare(
          'INSERT INTO mail_settings (id, enabled, rate_limit, config, updated_at) VALUES (1, 1, 10, ?, ?)',
        )
        .bind(
          JSON.stringify({
            providers: { bad: { type: 'unsupported' } },
            routes: { '*@example.com': 'bad' },
          }),
          '2026-01-01T00:00:00.000Z',
        )
        .run();
    }
    // A migration-004 reply stored its derived headers separately from replyToId.
    const { replyToId, ...body } = input;
    const saved = JSON.stringify({ ...body, headers: {
      'In-Reply-To': '<old-parent@example.org>', References: '<old-parent@example.org>',
    }, replyToId });
    await db.prepare(
      'INSERT INTO sent_emails (id, request_key, provider, provider_id, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind('legacy', 'replay', 'default', 'legacy-receipt', saved, 'accepted', '2001-01-01T00:00:00.000Z').run();
    const replay = await send(input, 'replay');
    assert.equal(replay.status, 202);
    assert.deepEqual(await replay.json(), {
      id: 'legacy', status: 'accepted', providerId: 'legacy-receipt', messageId: null,
    });
    assert.equal((await send({ ...input, text: 'different' }, 'replay')).status, 409);
    assert.equal((await send(input, 'fresh')).status, freshStatus);
    assert.equal(calls.length, 0);
  }
});

test('explicit thread headers remain part of the idempotency comparison', async (t) => {
  const { send, calls } = await setup(t, resendSettings);
  const input = { ...message, inReplyTo: '<parent@example.org>', references: ['<root@example.org>'] };
  const first = await send(input, 'thread');
  assert.equal(first.status, 202);
  assert.equal((await send({ ...input, inReplyTo: '<different@example.org>' }, 'thread')).status, 409);
  assert.equal((await send({ ...input, references: ['<another@example.org>'] }, 'thread')).status, 409);
  assert.equal(calls.length, 1);
});

test('disabled old receive-only schemas and pre-005 receipts remain safe to replay', async (t) => {
  const { db, send, calls } = await setup(t);
  await db.prepare('DROP INDEX idx_sent_sender_created').run();
  await db.prepare('ALTER TABLE sent_emails DROP COLUMN message_id').run();
  await db.prepare(
    'INSERT INTO sent_emails (id, request_key, provider, provider_id, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind('legacy', 'old-key', 'default', 'old-receipt', JSON.stringify(message), 'accepted', '2001-01-01T00:00:00.000Z').run();
  assert.equal((await send(message, 'old-key')).status, 202);
  await db.prepare("UPDATE sent_emails SET status = 'sending', created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").run();
  const pending = await send(message, 'old-key');
  assert.equal(pending.status, 409);
  assert.equal((await pending.json()).status, 'sending');
  await db.prepare("UPDATE sent_emails SET created_at = '2001-01-01T00:00:00.000Z'").run();
  const expired = await send(message, 'old-key');
  assert.equal(expired.status, 502);
  assert.equal((await expired.json()).status, 'unknown');
  assert.equal((await send(message, 'fresh')).status, 403);
  await db.prepare('DROP TABLE sent_emails').run();
  assert.equal((await send(message, 'fresh')).status, 403);
  assert.equal(calls.length, 0);
});
