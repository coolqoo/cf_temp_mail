import { isObject, Rejected, type MailProvider } from '../types';

export function cloudflareProvider(binding: SendEmail): MailProvider {
  return {
    async send(message) {
      try {
        // Local Miniflare versions can resolve without a message ID.
        return (await binding.send(message))?.messageId ?? null;
      } catch (error) {
        if (isObject(error) && typeof error.code === 'string' && error.code.startsWith('E_')) {
          throw new Rejected();
        }
        throw error;
      }
    },
  };
}
