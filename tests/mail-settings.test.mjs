import assert from 'node:assert/strict';
import test from 'node:test';
import { configureMail, fixture } from './worker.mjs';

const sampleMessage = {
  from: 'admin@example.com',
  to: ['user@example.org'],
  subject: 'Settings test',
  text: 'Hello',
};

async function setup(t, bindings = {}) {
  const app = await fixture(bindings);
  t.after(() => app.mf.dispose());
  return app;
}

test('unconfigured defaults report capabilities and keep sending disabled', async (t) => {
  const { api, send } = await setup(t, { SEND_SECRET: 'send-only' });
  const view = await (await api('/api/mail/settings')).json();
  assert.equal(view.enabled, false);
  assert.equal(view.rateLimit, 10);
  assert.deepEqual(view.providers, {});
  assert.deepEqual(view.routes, {});
  assert.equal(view.updatedAt, null);
  assert.deepEqual(view.capabilities, {
    encryptionConfigured: true,
    cloudflareBinding: true,
    separateSecret: true,
  });
  assert.equal((await send(sampleMessage, null, 'send-only')).status, 403);
  assert.equal((await api('/api/sent')).status, 403);
  assert.equal((await api('/api/mail/settings', { token: 'send-only' })).status, 401);
  assert.equal(
    (await api('/api/mail/settings', { method: 'PUT', token: 'send-only' })).status,
    401,
  );
});

test('secrets are encrypted at rest, never echoed, preserved on partial update, and required on type change', async (t) => {
  const { api, db, send, calls } = await setup(t);
  const rawSecret = 're_super_secret_value_12345';
  const saved = await configureMail(api, {
    enabled: true,
    rateLimit: 25,
    providers: {
      mail: { type: 'resend', secret: rawSecret },
    },
    routes: { 'Admin@Example.COM': 'mail' },
  });
  assert.equal(saved.enabled, true);
  assert.equal(saved.rateLimit, 25);
  assert.deepEqual(saved.providers, { mail: { type: 'resend', hasSecret: true } });
  assert.deepEqual(saved.routes, { 'admin@example.com': 'mail' });
  assert.ok(saved.updatedAt);

  // Confirm raw secret never appears in GET response or D1 row.
  const viewText = await (await api('/api/mail/settings')).text();
  assert.doesNotMatch(viewText, /re_super_secret_value_12345|encryptedSecret|enc:v1:/);
  const dbRow = await db.prepare('SELECT config FROM mail_settings WHERE id = 1').first();
  assert.doesNotMatch(dbRow.config, /re_super_secret_value_12345/);
  const stored = JSON.parse(dbRow.config);
  assert.ok(stored.providers.mail.encryptedSecret.startsWith('enc:v1:'));

  // Partial update omitting secret keeps the original credential working.
  const updated = await configureMail(api, {
    enabled: true,
    rateLimit: 15,
    providers: { mail: { type: 'resend' } },
    routes: { '*@example.com': 'mail' },
  });
  assert.equal(updated.rateLimit, 15);
  assert.equal(updated.providers.mail.hasSecret, true);
  assert.equal((await send(sampleMessage)).status, 202);
  assert.equal(calls[0].headers.get('Authorization'), `Bearer ${rawSecret}`);

  // Changing provider type without supplying a new secret is rejected.
  const changeType = await api('/api/mail/settings', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: true,
      rateLimit: 15,
      providers: {
        mail: {
          type: 'smtp',
          host: 'smtp.test',
          port: 465,
          security: 'tls',
          username: 'admin@example.com',
        },
      },
      routes: { '*@example.com': 'mail' },
    }),
  });
  assert.equal(changeType.status, 400);
});

test('missing or rotated CONFIG_ENCRYPTION_KEY fails closed while keeping settings readable', async (t) => {
  const missingKey = await setup(t, { CONFIG_ENCRYPTION_KEY: '' });
  const view = await (await missingKey.api('/api/mail/settings')).json();
  assert.equal(view.capabilities.encryptionConfigured, false);
  const blocked = await missingKey.api('/api/mail/settings', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: true,
      rateLimit: 10,
      providers: { r: { type: 'resend', secret: 'secret-value' } },
      routes: { '*@example.com': 'r' },
    }),
  });
  assert.equal(blocked.status, 503);
  assert.doesNotMatch(await blocked.text(), /secret-value/);

  // Simulate master key rotation after saving settings.
  const valid = await setup(t);
  await configureMail(valid.api, {
    enabled: true,
    rateLimit: 10,
    providers: { r: { type: 'resend', secret: 'original-secret' } },
    routes: { '*@example.com': 'r' },
  });
  const savedRow = await valid.db
    .prepare('SELECT enabled, rate_limit, config, updated_at FROM mail_settings WHERE id = 1')
    .first();

  const rotated = await setup(t, { CONFIG_ENCRYPTION_KEY: 'different-master-key-over-16-chars' });
  await rotated.db
    .prepare(
      'INSERT INTO mail_settings (id, enabled, rate_limit, config, updated_at) VALUES (1, ?, ?, ?, ?)',
    )
    .bind(savedRow.enabled, savedRow.rate_limit, savedRow.config, savedRow.updated_at)
    .run();

  // Sending fails closed, while GET /api/mail/settings remains usable for recovery.
  const failSend = await rotated.send(sampleMessage);
  assert.equal(failSend.status, 503);
  assert.doesNotMatch(await failSend.text(), /original-secret/);
  assert.equal(rotated.calls.length, 0);
  const recoveryView = await (await rotated.api('/api/mail/settings')).json();
  assert.equal(recoveryView.providers.r.hasSecret, true);

  // Re-entering the secret with the new key restores sending.
  await configureMail(rotated.api, {
    enabled: true,
    rateLimit: 10,
    providers: { r: { type: 'resend', secret: 'new-secret' } },
    routes: { '*@example.com': 'r' },
  });
  assert.equal((await rotated.send(sampleMessage)).status, 202);
  assert.equal(rotated.calls[0].headers.get('Authorization'), 'Bearer new-secret');
});

test('SSRF protection rejects local, private, metadata, and non-https dynamic targets', async (t) => {
  const { api } = await setup(t);
  const blockedEndpoints = [
    'http://gateway.example.com/send',
    'https://user:pass@gateway.example.com/send',
    'https://localhost/send',
    'https://api.localhost/send',
    'https://service.local/send',
    'https://internal.corp/send',
    'https://metadata.google.internal/send',
    'https://127.0.0.1/send',
    'https://10.0.0.1/send',
    'https://169.254.169.254/latest/meta-data',
    'https://172.16.0.1/send',
    'https://192.168.1.1/send',
    'https://100.64.0.1/send',
    'https://[::1]/send',
    'https://[fc00::1]/send',
    'https://[fe80::1]/send',
    'https://[::ffff:127.0.0.1]/send',
    'https://2130706433/send',
  ];
  for (const endpoint of blockedEndpoints) {
    const res = await api('/api/mail/settings', {
      method: 'PUT',
      body: JSON.stringify({
        enabled: true,
        rateLimit: 10,
        providers: { gw: { type: 'custom', endpoint, secret: 'tok' } },
        routes: { '*@example.com': 'gw' },
      }),
    });
    assert.equal(res.status, 400, `expected 400 for endpoint ${endpoint}`);
  }

  const blockedHosts = [
    'localhost',
    'mail.localhost',
    'smtp.local',
    'smtp.internal',
    'metadata.google.internal',
    '127.0.0.1',
    '10.0.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '8.8.8.8',
    '::1',
    '2130706433',
  ];
  for (const host of blockedHosts) {
    const res = await api('/api/mail/settings', {
      method: 'PUT',
      body: JSON.stringify({
        enabled: true,
        rateLimit: 10,
        providers: {
          s: { type: 'smtp', host, port: 465, security: 'tls', username: 'u', secret: 'p' },
        },
        routes: { '*@example.com': 's' },
      }),
    });
    assert.equal(res.status, 400, `expected 400 for SMTP host ${host}`);
  }
});

test('disabling outbound mail keeps sent history accessible and legacy env vars are ignored', async (t) => {
  const { api, send } = await setup(t, {
    MAIL_PROVIDER: 'resend',
    MAIL_FROM_DOMAIN: 'example.com',
    RESEND_API_KEY: 'legacy-key',
    MAIL_CONFIG: '{"providers":{},"routes":{}}',
  });
  // Legacy env vars must be completely ignored.
  assert.equal((await send(sampleMessage)).status, 403);
  assert.deepEqual((await (await api('/api/mail/config')).json()).senders, []);

  // Configure and send one message, then disable sending.
  await configureMail(api, {
    enabled: true,
    rateLimit: 10,
    providers: { r: { type: 'resend', secret: 'live-key' } },
    routes: { '*@example.com': 'r' },
  });
  assert.equal((await send(sampleMessage)).status, 202);

  await configureMail(api, {
    enabled: false,
    rateLimit: 10,
    providers: { r: { type: 'resend' } },
    routes: { '*@example.com': 'r' },
  });
  assert.equal((await send(sampleMessage)).status, 403);
  assert.deepEqual((await (await api('/api/mail/config')).json()).senders, []);
  const sent = await (await api('/api/sent')).json();
  assert.equal(sent.items.length, 1);
});

test('CORS preflight permits PUT and validation rejects missing routes when enabled', async (t) => {
  const { api } = await setup(t);
  const preflight = await api('/api/mail/settings', { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-methods'), /\bPUT\b/);

  const noRoutes = await api('/api/mail/settings', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: true,
      rateLimit: 10,
      providers: { r: { type: 'resend', secret: 'tok' } },
      routes: {},
    }),
  });
  assert.equal(noRoutes.status, 400);

  const dupRoutes = await api('/api/mail/settings', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: true,
      rateLimit: 10,
      providers: { r: { type: 'resend', secret: 'tok' } },
      routes: { 'Admin@Example.com': 'r', 'admin@example.com': 'r' },
    }),
  });
  assert.equal(dupRoutes.status, 400);
});
