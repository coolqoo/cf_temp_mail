import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';

const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import worker from './src/index.ts';
      const errors = [];
      console.error = (...args) => errors.push(args);
      export default {
        async fetch(request, env) {
          const path = new URL(request.url).pathname;
          if (path === '/fixture/logs') return Response.json(errors);
          if (path === '/fixture/incoming') {
            const tasks = [];
            await worker.email({
              from: 'sender@example.org', to: request.headers.get('x-fixture-envelope-to') ?? 'shop@example.com', raw: request.body
            }, env, { waitUntil: task => tasks.push(task) });
            await Promise.all(tasks);
            return new Response('stored');
          }
          return worker.fetch(request, env);
        }
      };`,
  },
  bundle: true,
  format: 'esm',
  write: false,
  alias: { 'cloudflare:sockets': './tests/socket.mjs' },
});

export const schema = await readFile('schema/init.sql', 'utf8');
export const testEncryptionKey = 'test-master-encryption-key-32-bytes';

export async function execute(db, sql) {
  for (const statement of sql.split(';')) {
    if (statement.trim()) await db.prepare(statement).run();
  }
}

export async function configureMail(api, payload) {
  const response = await api('/api/mail/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`configureMail failed (${response.status}): ${await response.text()}`);
  }
  return response.json();
}

export async function fixture(bindings = {}, init = schema) {
  const calls = [];
  const mf = new Miniflare({
    script: outputFiles[0].text,
    modules: true,
    compatibilityDate: '2026-03-30',
    bindings: {
      API_SECRET: 'inbox',
      CONFIG_ENCRYPTION_KEY: testEncryptionKey,
      ...bindings,
    },
    d1Databases: ['DB'],
    email: { send_email: [{ name: 'EMAIL', allowed_sender_addresses: ['info@example.net'] }] },
    outboundService: async (request) => {
      const body = await request.json();
      calls.push({ url: request.url, headers: request.headers, body });
      if (body.subject === 'reject') return new Response('sensitive provider error', { status: 403 });
      if (body.subject === 'timeout') return new Response('unconfirmed', { status: 504 });
      return Response.json({ id: 'upstream-123', status: 'accepted',
        ...(body.subject === 'contract-gateway-rfc-id' && new URL(request.url).hostname === 'gateway.test'
          ? { messageId: '<confirmed@gateway.test>' } : {}),
      });
    },
  });
  const db = await mf.getD1Database('DB');
  await execute(db, init);
  const api = (path, { method = 'GET', token = 'inbox', headers, body } = {}) =>
    mf.dispatchFetch('http://localhost' + path, {
      method,
      body,
      redirect: 'manual',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...headers },
    });
  const send = (message, key, token) =>
    api('/api/send', {
      method: 'POST',
      body: JSON.stringify(message),
      token,
      headers: key ? { 'Idempotency-Key': key } : {},
    });
  return { mf, db, calls, api, send };
}
