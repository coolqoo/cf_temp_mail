// Replaces cloudflare:sockets in the test bundle only. No external TCP traffic.
export function connect({ hostname }, { secureTransport }) {
  const transcript = [secureTransport];
  const encoder = new TextEncoder();
  let tls = secureTransport === 'on';
  let challenge = 0;
  function socket(greeting) {
    let controller;
    const reply = (line) => controller.enqueue(encoder.encode(line + '\r\n'));
    return {
      opened: Promise.resolve(),
      readable: new ReadableStream({
        start(stream) {
          controller = stream;
          if (greeting) reply('220 smtp.test');
        },
      }),
      writable: new WritableStream({
        async write(chunk) {
          const line = new TextDecoder().decode(chunk).slice(0, -2);
          transcript.push(line);
          if (line.startsWith('EHLO')) {
            reply('250-smtp.test');
            if (!tls && hostname !== 'downgrade.test') return reply('250 STARTTLS');
            if (!tls)
              await fetch('https://mock.test/insecure', { method: 'POST', body: JSON.stringify(transcript) });
            return reply(hostname === 'login.test' ? '250 AUTH LOGIN' : '250 AUTH PLAIN');
          }
          if (line === 'STARTTLS') return reply('220 Go ahead');
          if (line.startsWith('AUTH PLAIN')) {
            return reply(hostname === 'smtp-auth-denied.test' ? '535 sensitive provider error' : '235 OK');
          }
          if (line.startsWith('MAIL FROM:') && hostname === 'smtp-sender-denied.test') {
            return reply('550 sensitive provider error');
          }
          if (line === 'AUTH LOGIN') {
            challenge = 2;
            return reply('334 Username');
          }
          if (challenge) return reply(--challenge ? '334 Password' : '235 OK');
          if (line === 'DATA') return reply('354 Send message');
          if (line === 'QUIT') {
            await fetch('https://mock.test/smtp', { method: 'POST', body: JSON.stringify(transcript) });
            return reply('221 Bye');
          }
          reply('250 OK');
        },
      }),
      startTls() {
        tls = true;
        transcript.push('upgraded');
        return socket(false);
      },
      async close() {
        controller.close();
      },
    };
  }
  return socket(true);
}
