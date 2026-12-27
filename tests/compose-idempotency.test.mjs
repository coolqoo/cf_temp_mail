import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['admin/src/submissionKeys.ts'],
  bundle: true,
  format: 'esm',
  write: false,
});
const { reserveSubmission } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const message = {
  from: 'support@example.com',
  to: ['buyer@example.net'],
  subject: 'Reply',
  text: 'Thank you',
};
test('an unconfirmed payload keeps its key after edits, including a different send attempt', () => {
  const keys = new Map();
  const first = reserveSubmission(keys, message);
  assert.equal(reserveSubmission(keys, { ...message }).key, first.key);
  const different = reserveSubmission(keys, { ...message, text: 'Correction' });
  assert.notEqual(different.key, first.key);
  assert.equal(reserveSubmission(keys, { ...message }).key, first.key);
  assert.equal(reserveSubmission(keys, { ...message, text: 'Correction' }).key, different.key);
  assert.notEqual(reserveSubmission(keys, { ...message, text: undefined, html: message.text }).key, first.key);
  assert.notEqual(reserveSubmission(keys, { ...message, replyToId: 'different-thread' }).key, first.key);
});
test('a confirmed failure releases only that submission; a fresh compose is independent', () => {
  const keys = new Map();
  const first = reserveSubmission(keys, message);
  const other = reserveSubmission(keys, { ...message, subject: 'Different' });
  first.clearFailed();
  const retry = reserveSubmission(keys, message);
  assert.notEqual(retry.key, first.key);
  assert.equal(reserveSubmission(keys, { ...message, subject: 'Different' }).key, other.key);
  first.clearFailed();
  assert.equal(reserveSubmission(keys, message).key, retry.key);
  assert.notEqual(reserveSubmission(new Map(), message).key, retry.key);
});
