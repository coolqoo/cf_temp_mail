import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import esbuild from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';

let configMod;
let cryptoMod;
let serviceMod;
let typesMod;

const KEY_A = '0123456789abcdef0123456789abcdef';
const KEY_B = 'fedcba9876543210fedcba9876543210';

function createCryptoSpy() {
  const originalImportKey = crypto.subtle.importKey.bind(crypto.subtle);
  const originalDeriveKey = crypto.subtle.deriveKey.bind(crypto.subtle);
  const originalEncrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  const originalDecrypt = crypto.subtle.decrypt.bind(crypto.subtle);

  const counts = { importKey: 0, deriveKey: 0, encrypt: 0, decrypt: 0 };

  crypto.subtle.importKey = (...args) => {
    counts.importKey += 1;
    return originalImportKey(...args);
  };
  crypto.subtle.deriveKey = (...args) => {
    counts.deriveKey += 1;
    return originalDeriveKey(...args);
  };
  crypto.subtle.encrypt = (...args) => {
    counts.encrypt += 1;
    return originalEncrypt(...args);
  };
  crypto.subtle.decrypt = (...args) => {
    counts.decrypt += 1;
    return originalDecrypt(...args);
  };

  return {
    counts,
    reset() {
      counts.importKey = 0;
      counts.deriveKey = 0;
      counts.encrypt = 0;
      counts.decrypt = 0;
    },
    restore() {
      crypto.subtle.importKey = originalImportKey;
      crypto.subtle.deriveKey = originalDeriveKey;
      crypto.subtle.encrypt = originalEncrypt;
      crypto.subtle.decrypt = originalDecrypt;
    },
  };
}

async function buildProvidersFixture(count, key = KEY_A) {
  const derived = await cryptoMod.deriveEncryptionKey(key);
  const providers = {};
  const routes = {};
  for (let i = 0; i < count; i++) {
    const name = `provider_${i}`;
    providers[name] = {
      type: 'resend',
      encryptedSecret: await cryptoMod.encryptSecret(`re_secret_${i}`, derived),
    };
    routes[`sender${i}@example.com`] = name;
  }
  return { providers, routes };
}

function createMockDb(initialRow = null) {
  let row = initialRow;
  const sentRows = [];

  return {
    get row() {
      return row;
    },
    set row(next) {
      row = next;
    },
    sentRows,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM mail_settings')) {
            return row;
          }
          if (sql.includes('FROM sent_emails')) {
            return null;
          }
          return null;
        },
        async run() {
          if (sql.startsWith('INSERT INTO mail_settings')) {
            if (row) return { meta: { changes: 0 } };
            row = {
              enabled: bound[0],
              rate_limit: bound[1],
              config: bound[2],
              updated_at: bound[3],
            };
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE mail_settings')) {
            if (!row || row.updated_at !== bound[4]) return { meta: { changes: 0 } };
            row = {
              enabled: bound[0],
              rate_limit: bound[1],
              config: bound[2],
              updated_at: bound[3],
            };
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO sent_emails')) {
            sentRows.push({ id: bound[0], provider: bound[2], status: 'sending' });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE sent_emails')) {
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
}

function makeEnv(db, overrides = {}) {
  return {
    DB: db,
    API_SECRET: 'test-api-secret-1234',
    CONFIG_ENCRYPTION_KEY: KEY_A,
    ...overrides,
  };
}

before(async () => {
  const outdir = await mkdtemp(path.join(os.tmpdir(), 'cf-temp-mail-test-'));
  const cfSocketsPlugin = {
    name: 'stub-cloudflare-sockets',
    setup(build) {
      build.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({
        path: 'cloudflare:sockets',
        namespace: 'stub',
      }));
      build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export function connect() { throw new Error("stubbed cloudflare:sockets"); }',
        loader: 'js',
      }));
    },
  };

  await esbuild.build({
    entryPoints: [
      'src/mail/config.ts',
      'src/mail/crypto.ts',
      'src/mail/service.ts',
      'src/mail/types.ts',
    ],
    outdir,
    bundle: true,
    format: 'esm',
    platform: 'node',
    splitting: true,
    plugins: [cfSocketsPlugin],
  });

  configMod = await import(path.join(outdir, 'config.js'));
  cryptoMod = await import(path.join(outdir, 'crypto.js'));
  serviceMod = await import(path.join(outdir, 'service.js'));
  typesMod = await import(path.join(outdir, 'types.js'));
});

describe('crypto HKDF key reuse', () => {
  it('supports pre-derived CryptoKey interoperably with raw masterSecret', async () => {
    const key = await cryptoMod.deriveEncryptionKey(KEY_A);
    const encWithKey = await cryptoMod.encryptSecret('hello-secret', key);
    const encWithStr = await cryptoMod.encryptSecret('hello-secret', KEY_A);

    assert.equal(await cryptoMod.decryptSecret(encWithKey, KEY_A), 'hello-secret');
    assert.equal(await cryptoMod.decryptSecret(encWithStr, key), 'hello-secret');
    assert.equal(await cryptoMod.decryptSecret(encWithKey, key), 'hello-secret');
  });
});

describe('lazy per-route provider decryption', () => {
  it('loadMailConfig + resolve decrypts only 1 provider secret out of 32 and caches per instance', async () => {
    const fixture = await buildProvidersFixture(32, KEY_A);
    const db = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify(fixture),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const env = makeEnv(db);

    const spy = createCryptoSpy();
    try {
      const config = await configMod.loadMailConfig(env);
      assert.ok(config);
      assert.equal(config.senders.length, 32);
      // Zero decryptions during loadMailConfig without verifyEncryptionKey
      assert.equal(spy.counts.deriveKey, 0);
      assert.equal(spy.counts.decrypt, 0);

      const first = await config.resolve('sender17@example.com');
      assert.equal(first.name, 'provider_17');
      assert.equal(first.provider.kind, 'resend');
      assert.equal(spy.counts.deriveKey, 1);
      assert.equal(spy.counts.decrypt, 1);

      // Resolving the same sender again uses the per-instance cache (no extra crypto)
      const second = await config.resolve('sender17@example.com');
      assert.equal(second.provider, first.provider);
      assert.equal(spy.counts.deriveKey, 1);
      assert.equal(spy.counts.decrypt, 1);

      // Resolving a different provider on the same instance reuses the derived HKDF key
      const third = await config.resolve('sender3@example.com');
      assert.equal(third.name, 'provider_3');
      assert.equal(spy.counts.deriveKey, 1);
      assert.equal(spy.counts.decrypt, 2);
    } finally {
      spy.restore();
    }
  });

  it('GET /api/mail/config performs at most 1 HKDF derivation and 1 AES-GCM decryption at 32 providers', async () => {
    const fixture = await buildProvidersFixture(32, KEY_A);
    const db = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify(fixture),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const env = makeEnv(db);

    const spy = createCryptoSpy();
    try {
      const req = new Request('https://example.test/api/mail/config', { method: 'GET' });
      const res = await serviceMod.handleMail(req, env, new URL(req.url), '/api/mail/config');
      assert.equal(res.code, 200);
      assert.equal(res.body.senders.length, 32);
      assert.equal(spy.counts.deriveKey, 1);
      assert.equal(spy.counts.decrypt, 1);
    } finally {
      spy.restore();
    }
  });

  it('POST /api/send performs 0 decryptions for unauthorized senders and returns 403', async () => {
    const fixture = await buildProvidersFixture(32, KEY_A);
    const db = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify(fixture),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const env = makeEnv(db);

    const spy = createCryptoSpy();
    try {
      const req = new Request('https://example.test/api/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          from: 'unauthorized@other.com',
          to: ['dest@example.org'],
          subject: 'Hello',
          text: 'Body',
        }),
      });
      const res = await serviceMod.handleMail(req, env, new URL(req.url), '/api/send');
      assert.equal(res.code, 403);
      assert.equal(res.body.error, 'This sender is not authorized.');
      assert.equal(spy.counts.deriveKey, 0);
      assert.equal(spy.counts.decrypt, 0);
    } finally {
      spy.restore();
    }
  });

  it('POST /api/send performs at most 1 HKDF derivation and 1 decryption for an authorized sender', async () => {
    const fixture = await buildProvidersFixture(32, KEY_A);
    const db = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify(fixture),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const env = makeEnv(db);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'resend-123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const spy = createCryptoSpy();
    try {
      const req = new Request('https://example.test/api/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          from: 'sender25@example.com',
          to: ['dest@example.org'],
          subject: 'Hello',
          text: 'Body',
        }),
      });
      const res = await serviceMod.handleMail(req, env, new URL(req.url), '/api/send');
      assert.equal(res.code, 202);
      assert.equal(res.body.providerId, 'resend-123');
      assert.equal(spy.counts.deriveKey, 1);
      assert.equal(spy.counts.decrypt, 1);
    } finally {
      spy.restore();
      globalThis.fetch = originalFetch;
    }
  });
});

describe('fail-closed security and validation semantics', () => {
  it('returns 503 on GET /api/mail/config and POST /api/send when CONFIG_ENCRYPTION_KEY is rotated', async () => {
    const fixture = await buildProvidersFixture(8, KEY_A);
    const db = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify(fixture),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const envRotated = makeEnv(db, { CONFIG_ENCRYPTION_KEY: KEY_B });

    const configReq = new Request('https://example.test/api/mail/config', { method: 'GET' });
    const configRes = await serviceMod.handleMail(
      configReq,
      envRotated,
      new URL(configReq.url),
      '/api/mail/config',
    );
    assert.equal(configRes.code, 503);
    assert.equal(
      configRes.body.error,
      'Invalid mail settings or CONFIG_ENCRYPTION_KEY. Check Worker secrets and Admin Outbound Settings.',
    );

    const sendReq = new Request('https://example.test/api/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        from: 'sender4@example.com',
        to: ['dest@example.org'],
        subject: 'Hello',
        text: 'Body',
      }),
    });
    const sendRes = await serviceMod.handleMail(
      sendReq,
      envRotated,
      new URL(sendReq.url),
      '/api/send',
    );
    assert.equal(sendRes.code, 503);
    assert.equal(
      sendRes.body.error,
      'Invalid mail settings or CONFIG_ENCRYPTION_KEY. Check Worker secrets and Admin Outbound Settings.',
    );
  });

  it('probes the first encrypted provider even when a cloudflare provider appears first', async () => {
    const db = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify({
        providers: {
          cf: { type: 'cloudflare' },
          rs: { type: 'resend', encryptedSecret: await cryptoMod.encryptSecret('re_123', KEY_A) },
        },
        routes: {
          'a@example.com': 'cf',
          'b@example.com': 'rs',
        },
      }),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const envRotated = makeEnv(db, {
      CONFIG_ENCRYPTION_KEY: KEY_B,
      EMAIL: { send: async () => ({ messageId: '<id@example.com>' }) },
    });

    const req = new Request('https://example.test/api/mail/config', { method: 'GET' });
    const res = await serviceMod.handleMail(req, envRotated, new URL(req.url), '/api/mail/config');
    assert.equal(res.code, 503);
  });

  it('returns 503 on GET /api/mail/config when any routed provider has corrupted metadata or missing EMAIL binding', async () => {
    const validSecret = await cryptoMod.encryptSecret('re_ok', KEY_A);

    // Corrupted SMTP port on provider #2 (unprobed)
    const dbBadMeta = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify({
        providers: {
          p1: { type: 'resend', encryptedSecret: validSecret },
          p2: {
            type: 'smtp',
            host: 'smtp.example.com',
            port: 25,
            security: 'tls',
            username: 'user@example.com',
            encryptedSecret: validSecret,
          },
        },
        routes: {
          'a@example.com': 'p1',
          'b@example.com': 'p2',
        },
      }),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const req1 = new Request('https://example.test/api/mail/config', { method: 'GET' });
    const res1 = await serviceMod.handleMail(req1, makeEnv(dbBadMeta), new URL(req1.url), '/api/mail/config');
    assert.equal(res1.code, 503);

    // Missing EMAIL binding on routed cloudflare provider
    const dbNoBinding = createMockDb({
      enabled: 1,
      rate_limit: 10,
      config: JSON.stringify({
        providers: {
          p1: { type: 'resend', encryptedSecret: validSecret },
          cf: { type: 'cloudflare' },
        },
        routes: {
          'a@example.com': 'p1',
          'b@example.com': 'cf',
        },
      }),
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const req2 = new Request('https://example.test/api/mail/config', { method: 'GET' });
    const res2 = await serviceMod.handleMail(
      req2,
      makeEnv(dbNoBinding, { EMAIL: undefined }),
      new URL(req2.url),
      '/api/mail/config',
    );
    assert.equal(res2.code, 503);
  });
});

describe('saveMailSettings HKDF reuse and parallelization', () => {
  it('derives the HKDF CryptoKey only once across encryption and validation of 32 providers', async () => {
    const db = createMockDb(null);
    const env = makeEnv(db);

    const providers = {};
    const routes = {};
    for (let i = 0; i < 32; i++) {
      const name = `p${i}`;
      providers[name] = { type: 'resend', secret: `re_secret_${i}` };
      routes[`sender${i}@example.com`] = name;
    }

    const spy = createCryptoSpy();
    try {
      const view = await configMod.saveMailSettings(env, {
        updatedAt: null,
        enabled: true,
        rateLimit: 10,
        providers,
        routes,
      });
      assert.equal(view.enabled, true);
      assert.equal(Object.keys(view.providers).length, 32);
      // Single HKDF derivation reused across all 32 encryptions AND all 32 validations
      assert.equal(spy.counts.deriveKey, 1);
      assert.equal(spy.counts.encrypt, 32);
      assert.equal(spy.counts.decrypt, 32);
    } finally {
      spy.restore();
    }
  });
});
