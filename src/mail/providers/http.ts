import { isObject, Rejected, type MailProvider } from '../types';

export function httpProvider(endpoint: string, token: string, kind: 'resend' | 'custom'): MailProvider {
  return {
    async send(message, id) {
      const { replyTo, ...rest } = message;
      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': id,
        },
        body: JSON.stringify(kind === 'resend' ? { ...rest, reply_to: replyTo } : message),
      });

      if (!response.ok) {
        await response.body?.cancel();
        if (response.status < 500 && response.status !== 408) throw new Rejected();
        throw new Error('No confirmation');
      }
      const result: unknown = await response.json();
      if (
        !isObject(result) ||
        typeof result.id !== 'string' ||
        !result.id ||
        result.id.length > 512 ||
        (kind === 'custom' && result.status !== 'accepted')
      ) {
        throw new Error('Invalid acknowledgement');
      }
      return result.id;
    },
  };
}
