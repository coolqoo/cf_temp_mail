import assert from 'node:assert/strict';
import test from 'node:test';
import PostalMime from 'postal-mime';
import { fixture } from './worker.mjs';

const message = { from: 'support@example.com', to: ['customer@example.org'], subject: 'Ticket 25', text: 'Thanks' };
const smtp = {
  MAIL_PROVIDER: 'smtp', MAIL_FROM: message.from, SMTP_HOST: 'smtp.test',
  SMTP_USERNAME: 'test-user', SMTP_PASSWORD: 'fixture-password',
};
const resend = { MAIL_PROVIDER: 'resend', MAIL_FROM_DOMAIN: 'example.com', RESEND_API_KEY: 'fixture-token' };

async function setup(t, bindings) {
  const app = await fixture(bindings);
  t.after(() => app.mf.dispose());
  return app;
}

test('SMTP receipt, replay and sent details expose the actual MIME ID; envelope stays bare', async (t) => {
  const { send, calls, api } = await setup(t, smtp);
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
  const { send } = await setup(t, { ...smtp, MAIL_FROM: from });
  const first = await send({ ...message, from });
  assert.equal(first.status, 202);
  const { id, messageId } = await first.json();
  assert.equal(messageId, '<' + id + '@' + domain + '>');
  assert.equal((await send({ ...message, from, inReplyTo: messageId })).status, 202);
});

test('HTTP and native bindings distinguish a tracking receipt from a confirmed Message-ID', async (t) => {
  const { send, calls, api } = await setup(t, {
    MAIL_CONFIG: JSON.stringify({
      providers: { gw: { type: 'custom', endpoint: 'https://gateway.test/send', tokenSecret: 'TOKEN' },
        resend: { type: 'resend' }, native: { type: 'cloudflare' } },
      routes: { 'support@example.com': 'gw', '*@example.com': 'resend', 'info@example.net': 'native' },
    }),
    TOKEN: 'gateway-token', RESEND_API_KEY: 'fixture-token',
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
  const { send, calls, db } = await setup(t, resend);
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
    [{ ...smtp, SMTP_HOST: 'smtp-auth-denied.test' }, message, 'smtp', 'smtp_auth', 535, 'failed'],
    [{ ...smtp, SMTP_HOST: 'smtp-sender-denied.test' }, message, 'smtp', 'smtp_envelope_from', 550, 'failed'],
    [resend, { ...message, subject: 'reject' }, 'resend', 'http_response', 403, 'failed'],
    [resend, { ...message, subject: 'timeout' }, 'resend', 'http_response', 504, 'unknown'],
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
  const { send, db, calls } = await setup(t, resend);
  await db.prepare('ALTER TABLE sent_emails DROP COLUMN message_id').run();
  assert.equal((await send(message)).status, 500);
  assert.equal(calls.length, 0);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM sent_emails').first('n'), 0);
});
