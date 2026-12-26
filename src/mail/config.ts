import { cloudflareProvider } from './providers/cloudflare';
import { httpProvider } from './providers/http';
import { smtpProvider } from './providers/smtp';
import { isDomain, isMailbox, isObject, MailError, type MailEnv, type MailProvider } from './types';

function invalid(): never {
  throw new MailError(503, 'Invalid mail configuration. Check the Worker settings.');
}

function required(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) invalid();
  return value;
}

function provider(env: MailEnv, options: Record<string, unknown>): MailProvider {
  function secret(name: unknown) {
    const key = required(name);
    if (!/^[A-Z][A-Z0-9_]*$/.test(key) || ['SEND_SECRET', 'API_SECRET'].includes(key)) invalid();
    return required(env[key]);
  }

  switch (options.type) {
    case 'resend':
      return httpProvider(
        'https://api.resend.com/emails',
        secret(options.apiKeySecret ?? 'RESEND_API_KEY'),
        'resend',
      );
    case 'custom': {
      const url = URL.parse(required(options.endpoint));
      if (!url || url.protocol !== 'https:' || url.username || url.password) invalid();
      return httpProvider(url.href, secret(options.tokenSecret ?? 'MAIL_TOKEN'), 'custom');
    }
    case 'cloudflare': {
      const binding = env.EMAIL;
      if (!binding?.send) invalid();
      return cloudflareProvider(binding);
    }
    case 'smtp': {
      const host = required(options.host);
      const port = Number(options.port ?? 465);
      const security = options.security ?? (port === 587 ? 'starttls' : 'tls');
      if (
        !isDomain(host) ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        port === 25 ||
        (security !== 'tls' && security !== 'starttls')
      )
        invalid();
      return smtpProvider({
        host,
        port,
        security,
        username: required(options.username),
        password: secret(options.passwordSecret ?? 'SMTP_PASSWORD'),
      });
    }
    default:
      invalid();
  }
}

function singleProvider(env: MailEnv) {
  if (!!env.MAIL_FROM === !!env.MAIL_FROM_DOMAIN) invalid();
  if (env.MAIL_FROM && !isMailbox(env.MAIL_FROM)) invalid();
  if (env.MAIL_FROM_DOMAIN && !isDomain(env.MAIL_FROM_DOMAIN)) invalid();
  const pattern = env.MAIL_FROM || `*@${env.MAIL_FROM_DOMAIN}`;
  return {
    routes: { [pattern]: 'default' },
    providers: {
      default: {
        type: env.MAIL_PROVIDER,
        endpoint: env.MAIL_ENDPOINT,
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        security: env.SMTP_SECURITY,
        username: env.SMTP_USERNAME,
      },
    },
  };
}

export function getMailConfig(env: MailEnv) {
  if (!env.MAIL_PROVIDER && env.MAIL_CONFIG === undefined) return null;
  if (env.MAIL_PROVIDER && env.MAIL_CONFIG !== undefined) invalid();
  let config: unknown = env.MAIL_CONFIG === undefined ? singleProvider(env) : env.MAIL_CONFIG;
  if (typeof config === 'string') {
    try {
      config = JSON.parse(config);
    } catch {
      invalid();
    }
  }
  if (!isObject(config) || !isObject(config.routes) || !isObject(config.providers)) invalid();

  const routes = new Map<string, { name: string; provider: MailProvider }>();
  for (const [address, name] of Object.entries(config.routes)) {
    const pattern = address.toLowerCase();
    if (
      routes.has(pattern) ||
      !((pattern.startsWith('*@') && isDomain(pattern.slice(2))) || isMailbox(pattern))
    )
      invalid();
    if (typeof name !== 'string' || !Object.hasOwn(config.providers, name)) invalid();
    const options = config.providers[name];
    if (!isObject(options)) invalid();
    routes.set(pattern, { name, provider: provider(env, options) });
  }
  const limit = Number(env.MAIL_RATE_LIMIT ?? 10);
  if (!routes.size || !Number.isSafeInteger(limit) || limit < 1) invalid();

  return {
    limit,
    senders: [...routes.keys()],
    resolve(from: string) {
      const address = from.toLowerCase();
      const route = routes.get(address) ?? routes.get(`*${address.slice(address.indexOf('@'))}`);
      if (!route) throw new MailError(403, 'This sender is not authorized.');
      return route;
    },
  };
}
