import { isMessageId } from '../threading';
import { formatNamedAddress, isObject, ProviderFailure, type MailProvider } from '../types';

export function httpProvider(endpoint: string, token: string, kind: 'resend' | 'custom'): MailProvider {
  return {
    kind,
    async send(message, id) {
      const { fromName, from, replyTo, ...rest } = message;
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.timeout(15000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'Idempotency-Key': id,
          },
          body: JSON.stringify(kind === 'resend'
            ? { ...rest, from: fromName ? formatNamedAddress(fromName, from) : from, reply_to: replyTo }
            : message),
        });
      } catch {
        throw new ProviderFailure('unknown', 'http_request');
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const status = response.status < 500 && response.status !== 408 ? 'failed' : 'unknown';
        throw new ProviderFailure(status, 'http_response', response.status);
      }
      let result: unknown;
      try {
        result = await response.json();
      } catch {
        throw new ProviderFailure('unknown', 'http_acknowledgement', response.status);
      }
      if (
        !isObject(result) ||
        typeof result.id !== 'string' ||
        !result.id ||
        result.id.length > 512 ||
        /[\x00-\x1f\x7f]/.test(result.id) ||
        (kind === 'custom' && result.status !== 'accepted')
      ) {
        throw new ProviderFailure('unknown', 'http_acknowledgement', response.status);
      }
      // The standard Resend POST receipt contains only its opaque email UUID.
      // A custom gateway may separately confirm the actual on-wire Message-ID.
      const headerId = kind === 'custom' ? result.messageId : result.message_id;
      return { providerId: result.id, messageId: isMessageId(headerId) ? headerId : null };
    },
  };
}
