import { connect } from 'cloudflare:sockets';
import { formatNamedAddress, ProviderFailure, type FailureReason, type MailProvider, type Message } from '../types';

interface SmtpSettings {
  host: string;
  port: number;
  security: 'tls' | 'starttls';
  username: string;
  password: string;
}

const encoder = new TextEncoder();

function base64(text: string) {
  const bytes = encoder.encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function encodedWords(value: string) {
  // Fold between characters and keep each RFC 2047 encoded word under 75 bytes.
  const words: string[] = [];
  let word = '';
  for (const char of value) {
    if (encoder.encode(word + char).length > 42) {
      words.push(word);
      word = '';
    }
    word += char;
  }
  words.push(word);
  return words.map((value) => `=?UTF-8?B?${base64(value)}?=`).join('\r\n ');
}

const nonAscii = /[^\x20-\x7e]/;

function mimeFrom({ from, fromName }: Message) {
  if (!fromName) return from;
  // RFC 2047 encoded words make an unquoted phrase; plain names use a quoted-string.
  return nonAscii.test(fromName) ? encodedWords(fromName) + ' <' + from + '>' : formatNamedAddress(fromName, from);
}

// Only the two supported body types are emitted. Base64 keeps all body lines
// below SMTP's limit and prevents user content from terminating DATA.
function mime(message: Message, messageId: string) {
  const lines = [
    `From: ${mimeFrom(message)}`,
    `To: ${message.to.join(',\r\n ')}`,
    `Subject: ${nonAscii.test(message.subject) ? encodedWords(message.subject) : message.subject}`,
    `Date: ${new Date().toUTCString().replace(/GMT$/, '+0000')}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
  ];
  if (message.replyTo) lines.push(`Reply-To: ${message.replyTo}`);
  for (const [name, value] of Object.entries(message.headers ?? {})) {
    lines.push(`${name}: ${value}`);
  }
  const boundary = message.text && message.html ? crypto.randomUUID() : '';
  if (boundary) lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`, '');
  function part(type: string, value: string) {
    if (boundary) lines.push(`--${boundary}`);
    lines.push(
      `Content-Type: text/${type}; charset=utf-8`,
      'Content-Transfer-Encoding: base64',
      '',
      base64(value.replace(/\r\n?|\n/g, '\r\n'))
        .match(/.{1,76}/g)!
        .join('\r\n'),
    );
  }
  if (message.text) part('plain', message.text);
  if (message.html) part('html', message.html);
  if (boundary) lines.push(`--${boundary}--`);
  return lines.join('\r\n');
}

export function smtpProvider(settings: SmtpSettings): MailProvider {
  return {
    kind: 'smtp',
    async send(message, id) {
      const { host, port, security, username, password } = settings;
      const domain = message.from.split('@')[1];
      const messageId = `<${id}@${domain}>`;
      let socket: ReturnType<typeof connect>;
      try {
        socket = connect(
          { hostname: host, port },
          { allowHalfOpen: false, secureTransport: security === 'tls' ? 'on' : 'starttls' },
        );
      } catch {
        throw new ProviderFailure('failed', 'smtp_connect');
      }
      let reader = socket.readable.getReader();
      let writer = socket.writable.getWriter();
      const decoder = new TextDecoder();
      const close = () => {
        void socket.close().catch(() => {});
      };
      const timeout = setTimeout(close, 15000);
      let submitted = false;
      let stage: FailureReason = security === 'tls' ? 'smtp_tls' : 'smtp_connect';

      // A multiline reply may span multiple packets or arrive in a single read.
      async function command(line: string | null, ...expected: number[]) {
        if (line !== null) await writer.write(encoder.encode(line + '\r\n'));
        let reply = '';
        while (reply.length < 16384) {
          const { value, done } = await reader.read();
          if (done) break;
          reply += decoder.decode(value, { stream: true });
          if (!reply.endsWith('\r\n')) continue;
          const last = reply.slice(0, -2).split('\r\n').at(-1)!;
          if (/^\d{3}-/.test(last)) continue;
          if (!/^\d{3}( |$)/.test(last)) break;
          const code = Number(last.slice(0, 3));
          if (expected.includes(code)) return reply;
          if (code >= 400 && code < 600) throw new ProviderFailure('failed', stage, code);
          break;
        }
        throw new Error('Incomplete SMTP reply');
      }

      try {
        await socket.opened;
        stage = 'smtp_greeting';
        await command(null, 220);
        stage = 'smtp_ehlo';
        let capabilities = await command(`EHLO ${domain}`, 250);
        if (security === 'starttls') {
          stage = 'smtp_tls';
          if (!/^250[ -]STARTTLS\b/im.test(capabilities)) throw new ProviderFailure('failed', stage);
          await command('STARTTLS', 220);
          reader.releaseLock();
          writer.releaseLock();
          socket = socket.startTls();
          reader = socket.readable.getReader();
          writer = socket.writable.getWriter();
          await socket.opened;
          stage = 'smtp_ehlo';
          capabilities = await command(`EHLO ${domain}`, 250);
        }
        stage = 'smtp_auth';
        const auth = capabilities.match(/^250[ -]AUTH[ =]([^\r\n]+)/im)?.[1] ?? '';
        if (/\bPLAIN\b/i.test(auth)) {
          await command(`AUTH PLAIN ${base64(`\0${username}\0${password}`)}`, 235);
        } else if (/\bLOGIN\b/i.test(auth)) {
          await command('AUTH LOGIN', 334);
          await command(base64(username), 334);
          await command(base64(password), 235);
        } else {
          throw new ProviderFailure('failed', stage);
        }
        stage = 'smtp_envelope_from';
        await command(`MAIL FROM:<${message.from}>`, 250);
        stage = 'smtp_recipient';
        for (const address of message.to) await command(`RCPT TO:<${address}>`, 250, 251);
        stage = 'smtp_data';
        await command('DATA', 354);
        stage = 'smtp_submission';
        submitted = true;
        await command(mime(message, messageId) + '\r\n.', 250);
        // An error during teardown cannot undo the server's acceptance.
        await writer.write(encoder.encode('QUIT\r\n')).catch(() => {});
        return { providerId: messageId, messageId };
      } catch (error) {
        if (error instanceof ProviderFailure) throw error;
        throw new ProviderFailure(submitted ? 'unknown' : 'failed', stage);
      } finally {
        clearTimeout(timeout);
        reader.releaseLock();
        writer.releaseLock();
        close();
      }
    },
  };
}
