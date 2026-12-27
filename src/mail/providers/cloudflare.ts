import { isMessageId } from '../threading';
import { isObject, ProviderFailure, type MailProvider } from '../types';

// An arbitrary binding error (including its message or code) might contain private data.
const knownErrors = new Set([
  'E_SENDER_NOT_VERIFIED', 'E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_SENDER_DOMAIN_NOT_CONFIGURED',
  'E_EMAIL_SENDING_NOT_READY', 'E_RECIPIENT_NOT_ALLOWED', 'E_RECIPIENT_PLAN_RESTRICTED',
  'E_RECIPIENT_SUPPRESSED', 'E_ACCOUNT_SUSPENDED', 'E_RATE_LIMIT_EXCEEDED', 'E_DAILY_LIMIT_EXCEEDED',
  'E_VALIDATION_ERROR', 'E_HEADER_NOT_ALLOWED', 'E_HEADER_VALUE_INVALID', 'E_DELIVERY_FAILED',
]);

export function cloudflareProvider(binding: SendEmail): MailProvider {
  return {
    kind: 'cloudflare',
    async send({ from, fromName, ...rest }) {
      try {
        // Cloudflare assigns its own Message-ID; do not send a platform-controlled header.
        // The Miniflare binding can also acknowledge without an ID.
        const receipt = await binding.send({ ...rest, from: fromName ? { email: from, name: fromName } : from });
        const id = receipt?.messageId ?? null;
        return { providerId: id, messageId: isMessageId(id) ? id : null };
      } catch (error) {
        if (isObject(error) && typeof error.code === 'string' && error.code.startsWith('E_')) {
          if (error.code === 'E_INTERNAL_SERVER_ERROR') {
            throw new ProviderFailure('unknown', 'cloudflare_unconfirmed', 'E_INTERNAL_SERVER_ERROR');
          }
          throw new ProviderFailure('failed', 'cloudflare_rejected', knownErrors.has(error.code) ? error.code : undefined);
        }
        throw new ProviderFailure('unknown', 'cloudflare_unconfirmed');
      }
    },
  };
}
