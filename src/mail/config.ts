import { decryptSecret, deriveEncryptionKey, encryptSecret, hasValidEncryptionKey } from './crypto';
import { cloudflareProvider } from './providers/cloudflare';
import { httpProvider } from './providers/http';
import { smtpProvider } from './providers/smtp';
import { isPublicSmtpHost, validateCustomEndpoint } from './ssrf';
import {
  isDomain,
  isMailbox,
  isObject,
  MailError,
  type MailEnv,
  type MailProvider,
  type MailProviderView,
  type MailSettingsView,
  type StoredMailConfig,
  type StoredProvider,
} from './types';

const DEFAULT_RATE_LIMIT = 10;
const MAX_RATE_LIMIT = 10000;
const MAX_PROVIDERS = 32;
const MAX_ROUTES = 200;
const MAX_SECRET_LENGTH = 2048;
const MAX_USERNAME_LENGTH = 256;

const PROVIDER_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const TOP_LEVEL_KEYS = new Set(['enabled', 'rateLimit', 'providers', 'routes', 'updatedAt']);
const RESEND_KEYS = new Set(['type', 'secret']);
const SMTP_KEYS = new Set(['type', 'host', 'port', 'security', 'username', 'secret']);
const CUSTOM_KEYS = new Set(['type', 'endpoint', 'secret']);
const CLOUDFLARE_KEYS = new Set(['type']);

interface SettingsRow {
  enabled: number;
  rate_limit: number;
  config: string;
  updated_at: string;
}

export interface ResolvedMailConfig {
  updatedAt: string;
  limit: number;
  senders: string[];
  resolve(from: string): Promise<{ name: string; provider: MailProvider }>;
}

export interface LoadMailConfigOptions {
  verifyEncryptionKey?: boolean;
}

function isMissingSettingsTable(error: unknown): boolean {
  return error instanceof Error && /no such table:\s*mail_settings\b/i.test(error.message);
}

async function readSettingsRow(
  db: D1Database,
): Promise<{ missingTable: true } | { missingTable: false; row: SettingsRow | null }> {
  try {
    const row = await db
      .prepare('SELECT enabled, rate_limit, config, updated_at FROM mail_settings WHERE id = 1')
      .first<SettingsRow>();
    return { missingTable: false, row: row ?? null };
  } catch (error) {
    if (isMissingSettingsTable(error)) return { missingTable: true };
    throw error;
  }
}

function getCapabilities(env: MailEnv) {
  return {
    encryptionConfigured: hasValidEncryptionKey(env.CONFIG_ENCRYPTION_KEY),
    cloudflareBinding: Boolean(env.EMAIL?.send),
    separateSecret: Boolean(env.SEND_SECRET),
  };
}

function parseStoredConfig(raw: string): StoredMailConfig | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || !isObject(parsed.providers) || !isObject(parsed.routes)) return null;
    return parsed as unknown as StoredMailConfig;
  } catch {
    return null;
  }
}

function toProviderView(provider: unknown): MailProviderView {
  if (!isObject(provider) || typeof provider.type !== 'string') {
    throw new MailError(503, 'Stored mail settings are corrupted.');
  }
  const hasSecret =
    typeof provider.encryptedSecret === 'string' && provider.encryptedSecret.startsWith('enc:v1:');
  switch (provider.type) {
    case 'resend':
      return { type: 'resend', hasSecret };
    case 'smtp':
      if (
        typeof provider.host !== 'string' ||
        typeof provider.port !== 'number' ||
        (provider.security !== 'tls' && provider.security !== 'starttls') ||
        typeof provider.username !== 'string'
      ) {
        throw new MailError(503, 'Stored mail settings are corrupted.');
      }
      return {
        type: 'smtp',
        host: provider.host,
        port: provider.port,
        security: provider.security,
        username: provider.username,
        hasSecret,
      };
    case 'custom':
      if (typeof provider.endpoint !== 'string') {
        throw new MailError(503, 'Stored mail settings are corrupted.');
      }
      return { type: 'custom', endpoint: provider.endpoint, hasSecret };
    case 'cloudflare':
      return { type: 'cloudflare', hasSecret: false };
    default:
      throw new MailError(503, 'Stored mail settings are corrupted.');
  }
}

function invalidStoredConfig(): never {
  throw new MailError(
    503,
    'Invalid mail settings or CONFIG_ENCRYPTION_KEY. Check Worker secrets and Admin Outbound Settings.',
  );
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: Set<string>, label: string) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) throw new MailError(400, `Unsupported field "${key}" in ${label}.`);
  }
}

function isRoutePattern(pattern: string): boolean {
  return (pattern.startsWith('*@') && isDomain(pattern.slice(2))) || isMailbox(pattern);
}

function settingsView(env: MailEnv, row: SettingsRow | null): MailSettingsView {
  const capabilities = getCapabilities(env);
  if (!row) {
    return {
      enabled: false, rateLimit: DEFAULT_RATE_LIMIT, providers: {}, routes: {},
      updatedAt: null, capabilities,
    };
  }
  const parsed = parseStoredConfig(row.config);
  if (!parsed) throw new MailError(503, 'Stored mail settings are corrupted.');
  const providers: Record<string, MailProviderView> = Object.create(null);
  for (const [name, value] of Object.entries(parsed.providers)) {
    providers[name] = toProviderView(value);
  }
  const routes: Record<string, string> = Object.create(null);
  for (const [pattern, target] of Object.entries(parsed.routes)) {
    if (typeof target === 'string') routes[pattern] = target;
  }
  return {
    enabled: Boolean(row.enabled), rateLimit: row.rate_limit, providers, routes,
    updatedAt: row.updated_at, capabilities,
  };
}

export async function getMailSettingsView(env: MailEnv): Promise<MailSettingsView> {
  const result = await readSettingsRow(env.DB);
  if (result.missingTable) {
    throw new MailError(503, 'Mail settings table not found. Apply migration 006.');
  }
  return settingsView(env, result.row);
}

function revisionConflict(): never {
  throw new MailError(409, 'Mail settings were changed. Reload before saving.');
}

function isRevision(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

type SecretResolution =
  | { kind: 'encrypt'; plaintext: string }
  | { kind: 'reuse'; encryptedSecret: string };

function planEncryptedSecret(
  name: string,
  type: 'resend' | 'smtp' | 'custom',
  rawSecret: unknown,
  existing: StoredProvider | undefined,
  encryptionKey: unknown,
): SecretResolution {
  if (rawSecret !== undefined && typeof rawSecret !== 'string') {
    throw new MailError(400, `Secret for provider "${name}" must be a string.`);
  }
  if (typeof rawSecret === 'string' && rawSecret.length > MAX_SECRET_LENGTH) {
    throw new MailError(400, `Secret for provider "${name}" is too long.`);
  }
  if (type === 'smtp' && typeof rawSecret === 'string' && /[\r\n\0]/.test(rawSecret)) {
    throw new MailError(400, `SMTP password for provider "${name}" contains invalid characters.`);
  }

  if (typeof rawSecret === 'string' && rawSecret.length > 0) {
    if (!hasValidEncryptionKey(encryptionKey)) {
      throw new MailError(
        503,
        'Set CONFIG_ENCRYPTION_KEY (at least 16 characters) in Worker Secrets before saving credentials.',
      );
    }
    return { kind: 'encrypt', plaintext: rawSecret };
  }

  if (existing && existing.type === type && typeof existing.encryptedSecret === 'string' &&
      existing.encryptedSecret.startsWith('enc:v1:')) {
    // Unused or disabled providers may be retained without access to their credentials.
    return { kind: 'reuse', encryptedSecret: existing.encryptedSecret };
  }

  throw new MailError(400, `Secret is required for provider "${name}".`);
}

export async function saveMailSettings(env: MailEnv, input: unknown): Promise<MailSettingsView> {
  if (!isObject(input)) throw new MailError(400, 'Settings body must be a JSON object.');
  assertAllowedKeys(input, TOP_LEVEL_KEYS, 'settings');

  const { enabled, rateLimit = DEFAULT_RATE_LIMIT, providers, routes, updatedAt } = input;
  if (updatedAt !== null && !isRevision(updatedAt)) {
    throw new MailError(400, 'updatedAt must be the current settings revision or null.');
  }
  if (typeof enabled !== 'boolean') {
    throw new MailError(400, 'enabled must be a boolean.');
  }
  if (
    typeof rateLimit !== 'number' ||
    !Number.isInteger(rateLimit) ||
    rateLimit < 1 ||
    rateLimit > MAX_RATE_LIMIT
  ) {
    throw new MailError(400, `rateLimit must be an integer between 1 and ${MAX_RATE_LIMIT}.`);
  }
  if (!isObject(providers)) throw new MailError(400, 'providers must be an object.');
  if (!isObject(routes)) throw new MailError(400, 'routes must be an object.');

  const providerEntries = Object.entries(providers);
  if (providerEntries.length > MAX_PROVIDERS) {
    throw new MailError(400, `At most ${MAX_PROVIDERS} providers are allowed.`);
  }
  const routeEntries = Object.entries(routes);
  if (routeEntries.length > MAX_ROUTES) {
    throw new MailError(400, `At most ${MAX_ROUTES} sender routes are allowed.`);
  }

  const existingResult = await readSettingsRow(env.DB);
  if (existingResult.missingTable) {
    throw new MailError(503, 'Mail settings table not found. Apply migration 006.');
  }
  if ((existingResult.row?.updated_at ?? null) !== updatedAt) revisionConflict();
  const existingConfig = existingResult.row ? parseStoredConfig(existingResult.row.config) : null;

  type PendingProvider =
    | { name: string; secret: SecretResolution; build: (encryptedSecret: string) => StoredProvider }
    | { name: string; secret?: undefined; provider: StoredProvider };

  const pendingProviders: PendingProvider[] = [];
  let needsEncryption = false;

  for (const [name, raw] of providerEntries) {
    if (!PROVIDER_NAME_RE.test(name) || name === '__proto__') {
      throw new MailError(
        400,
        `Invalid provider name "${name}". Use 1-64 letters, digits, hyphens or underscores.`,
      );
    }
    if (!isObject(raw) || typeof raw.type !== 'string') {
      throw new MailError(400, `Provider "${name}" must specify a valid type.`);
    }
    const existingProvider =
      existingConfig && Object.hasOwn(existingConfig.providers, name)
        ? existingConfig.providers[name]
        : undefined;

    switch (raw.type) {
      case 'resend': {
        assertAllowedKeys(raw, RESEND_KEYS, `provider "${name}"`);
        const secret = planEncryptedSecret(
          name,
          'resend',
          raw.secret,
          existingProvider,
          env.CONFIG_ENCRYPTION_KEY,
        );
        if (secret.kind === 'encrypt') needsEncryption = true;
        pendingProviders.push({
          name,
          secret,
          build: (encryptedSecret) => ({ type: 'resend', encryptedSecret }),
        });
        break;
      }
      case 'smtp': {
        assertAllowedKeys(raw, SMTP_KEYS, `provider "${name}"`);
        const host = typeof raw.host === 'string' ? raw.host.trim() : '';
        if (!isPublicSmtpHost(host)) {
          throw new MailError(400, `Provider "${name}" requires a valid public SMTP hostname.`);
        }
        const port = raw.port === undefined ? 465 : Number(raw.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 25) {
          throw new MailError(
            400,
            `Provider "${name}" port must be between 1 and 65535 (excluding port 25).`,
          );
        }
        const security = raw.security ?? (port === 587 ? 'starttls' : 'tls');
        if (security !== 'tls' && security !== 'starttls') {
          throw new MailError(400, `Provider "${name}" security must be "tls" or "starttls".`);
        }
        const username = typeof raw.username === 'string' ? raw.username : '';
        if (!username.trim() || username.length > MAX_USERNAME_LENGTH || /[\r\n\0]/.test(username)) {
          throw new MailError(400, `Provider "${name}" requires a valid SMTP username.`);
        }
        const secret = planEncryptedSecret(
          name,
          'smtp',
          raw.secret,
          existingProvider,
          env.CONFIG_ENCRYPTION_KEY,
        );
        if (secret.kind === 'encrypt') needsEncryption = true;
        pendingProviders.push({
          name,
          secret,
          build: (encryptedSecret) => ({
            type: 'smtp',
            host,
            port,
            security,
            username,
            encryptedSecret,
          }),
        });
        break;
      }
      case 'custom': {
        assertAllowedKeys(raw, CUSTOM_KEYS, `provider "${name}"`);
        const endpoint = typeof raw.endpoint === 'string' ? validateCustomEndpoint(raw.endpoint) : null;
        if (!endpoint) {
          throw new MailError(
            400,
            `Provider "${name}" requires a public https:// endpoint without embedded credentials.`,
          );
        }
        const secret = planEncryptedSecret(
          name,
          'custom',
          raw.secret,
          existingProvider,
          env.CONFIG_ENCRYPTION_KEY,
        );
        if (secret.kind === 'encrypt') needsEncryption = true;
        pendingProviders.push({
          name,
          secret,
          build: (encryptedSecret) => ({ type: 'custom', endpoint, encryptedSecret }),
        });
        break;
      }
      case 'cloudflare': {
        assertAllowedKeys(raw, CLOUDFLARE_KEYS, `provider "${name}"`);
        if (!env.EMAIL?.send && existingProvider?.type !== 'cloudflare') {
          throw new MailError(400, 'Cloudflare EMAIL binding is not configured on this Worker.');
        }
        pendingProviders.push({ name, provider: { type: 'cloudflare' } });
        break;
      }
      default:
        throw new MailError(400, `Unsupported provider type "${raw.type}" for "${name}".`);
    }
  }

  let derivedKeyPromise: Promise<CryptoKey> | undefined;
  const getDerivedKey = (): Promise<CryptoKey> => {
    if (!derivedKeyPromise) {
      derivedKeyPromise = deriveEncryptionKey(env.CONFIG_ENCRYPTION_KEY as string);
    }
    return derivedKeyPromise;
  };

  const encryptionKey = needsEncryption ? await getDerivedKey() : undefined;
  const builtProviders = await Promise.all(
    pendingProviders.map(async (entry): Promise<[string, StoredProvider]> => {
      if (!entry.secret) return [entry.name, entry.provider];
      const encryptedSecret =
        entry.secret.kind === 'encrypt'
          ? await encryptSecret(entry.secret.plaintext, encryptionKey!)
          : entry.secret.encryptedSecret;
      return [entry.name, entry.build(encryptedSecret)];
    }),
  );

  const storedProviders: Record<string, StoredProvider> = Object.create(null);
  for (const [name, provider] of builtProviders) {
    storedProviders[name] = provider;
  }

  const storedRoutes: Record<string, string> = Object.create(null);
  for (const [rawPattern, target] of routeEntries) {
    const pattern = rawPattern.trim().toLowerCase();
    if (!isRoutePattern(pattern)) {
      throw new MailError(
        400,
        `Invalid sender route "${rawPattern}". Use an exact address or *@domain.`,
      );
    }
    if (Object.hasOwn(storedRoutes, pattern)) {
      throw new MailError(400, `Duplicate sender route "${pattern}".`);
    }
    if (typeof target !== 'string' || !Object.hasOwn(storedProviders, target)) {
      throw new MailError(400, `Route "${pattern}" references unknown provider "${String(target)}".`);
    }
    storedRoutes[pattern] = target;
  }

  if (enabled) {
    if (Object.keys(storedRoutes).length === 0)
      throw new MailError(400, 'Add at least one sender route before enabling outbound mail.');
    // Validate each active provider, but do not require unavailable credentials or
    // bindings for saved providers that have no sender route.
    const activeProviderNames = [...new Set(Object.values(storedRoutes))];
    let needsDecryption = false;
    for (const name of activeProviderNames) {
      const provider = storedProviders[name];
      if (provider.type === 'cloudflare' && !env.EMAIL?.send)
        throw new MailError(400, 'Cloudflare EMAIL binding is not configured on this Worker.');
      if (provider.type !== 'cloudflare') {
        if (!hasValidEncryptionKey(env.CONFIG_ENCRYPTION_KEY))
          throw new MailError(503, 'Set CONFIG_ENCRYPTION_KEY before enabling outbound mail.');
        needsDecryption = true;
      }
    }
    const validationKey = needsDecryption ? await getDerivedKey() : undefined;
    await Promise.all(
      activeProviderNames.map(async (name) => {
        const provider = storedProviders[name];
        try {
          await instantiateProvider(
            env,
            provider,
            provider.type === 'cloudflare' ? undefined : validationKey,
          );
        } catch (error) {
          if (error instanceof MailError)
            throw new MailError(503, `Re-enter the secret for provider "${name}" before enabling outbound mail.`);
          throw error;
        }
      }),
    );
  }

  const storedConfig: StoredMailConfig = {
    providers: storedProviders,
    routes: storedRoutes,
  };

  // A revision is monotonic even for writes within the same millisecond.
  const nextRevision = new Date(Math.max(Date.now(), updatedAt === null ? 0 : Date.parse(updatedAt) + 1)).toISOString();
  const row = {
    enabled: enabled ? 1 : 0, rate_limit: rateLimit,
    config: JSON.stringify(storedConfig), updated_at: nextRevision,
  };
  const saved = updatedAt === null
    ? await env.DB.prepare(
        'INSERT INTO mail_settings (id, enabled, rate_limit, config, updated_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      ).bind(row.enabled, row.rate_limit, row.config, row.updated_at).run()
    : await env.DB.prepare(
        'UPDATE mail_settings SET enabled = ?, rate_limit = ?, config = ?, updated_at = ? WHERE id = 1 AND updated_at = ?',
      ).bind(row.enabled, row.rate_limit, row.config, row.updated_at, updatedAt).run();
  if (!saved.meta.changes) revisionConflict();

  return settingsView(env, row);
}

type ValidatedProvider =
  | { type: 'resend'; encryptedSecret: string }
  | { type: 'custom'; endpoint: string; encryptedSecret: string }
  | { type: 'cloudflare'; email: SendEmail }
  | {
      type: 'smtp';
      host: string;
      port: number;
      security: 'tls' | 'starttls';
      username: string;
      encryptedSecret: string;
    };

function validateStoredProvider(env: MailEnv, stored: unknown): ValidatedProvider {
  if (!isObject(stored) || typeof stored.type !== 'string') invalidStoredConfig();

  const requireEncryptedSecret = (): string => {
    if (
      !hasValidEncryptionKey(env.CONFIG_ENCRYPTION_KEY) ||
      typeof stored.encryptedSecret !== 'string' ||
      !stored.encryptedSecret.startsWith('enc:v1:')
    ) {
      invalidStoredConfig();
    }
    return stored.encryptedSecret;
  };

  switch (stored.type) {
    case 'resend':
      return { type: 'resend', encryptedSecret: requireEncryptedSecret() };
    case 'custom': {
      const endpoint = typeof stored.endpoint === 'string' ? validateCustomEndpoint(stored.endpoint) : null;
      if (!endpoint) invalidStoredConfig();
      return { type: 'custom', endpoint, encryptedSecret: requireEncryptedSecret() };
    }
    case 'cloudflare':
      if (!env.EMAIL?.send) invalidStoredConfig();
      return { type: 'cloudflare', email: env.EMAIL };
    case 'smtp': {
      const host = typeof stored.host === 'string' ? stored.host.trim() : '';
      const port = Number(stored.port);
      const security = stored.security;
      const username = typeof stored.username === 'string' ? stored.username : '';
      if (
        !isPublicSmtpHost(host) ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        port === 25 ||
        (security !== 'tls' && security !== 'starttls') ||
        !username.trim() ||
        /[\r\n\0]/.test(username)
      ) {
        invalidStoredConfig();
      }
      return {
        type: 'smtp',
        host,
        port,
        security,
        username,
        encryptedSecret: requireEncryptedSecret(),
      };
    }
    default:
      invalidStoredConfig();
  }
}

async function instantiateValidatedProvider(
  validated: ValidatedProvider,
  keyOrSecret?: string | CryptoKey,
): Promise<MailProvider> {
  if (validated.type === 'cloudflare') {
    return cloudflareProvider(validated.email);
  }

  let secret: string;
  try {
    if (keyOrSecret === undefined) invalidStoredConfig();
    secret = await decryptSecret(validated.encryptedSecret, keyOrSecret);
    if (!secret) invalidStoredConfig();
  } catch {
    invalidStoredConfig();
  }

  switch (validated.type) {
    case 'resend':
      return httpProvider('https://api.resend.com/emails', secret, 'resend');
    case 'custom':
      return httpProvider(validated.endpoint, secret, 'custom');
    case 'smtp':
      if (/[\r\n\0]/.test(secret)) invalidStoredConfig();
      return smtpProvider({
        host: validated.host,
        port: validated.port,
        security: validated.security,
        username: validated.username,
        password: secret,
      });
  }
}

async function instantiateProvider(
  env: MailEnv,
  stored: unknown,
  derivedKey?: CryptoKey,
): Promise<MailProvider> {
  const validated = validateStoredProvider(env, stored);
  return instantiateValidatedProvider(validated, derivedKey ?? env.CONFIG_ENCRYPTION_KEY);
}

export async function loadMailConfig(
  env: MailEnv,
  options?: LoadMailConfigOptions,
): Promise<ResolvedMailConfig | null> {
  const result = await readSettingsRow(env.DB);
  if (result.missingTable || !result.row || !result.row.enabled) return null;

  const limit = result.row.rate_limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_RATE_LIMIT) invalidStoredConfig();

  const parsed = parseStoredConfig(result.row.config);
  if (!parsed) invalidStoredConfig();

  const validatedProviders = new Map<string, ValidatedProvider>();
  const routes = new Map<string, string>();
  let firstEncryptedProviderName: string | undefined;

  for (const [address, name] of Object.entries(parsed.routes)) {
    const pattern = address.toLowerCase();
    if (
      routes.has(pattern) ||
      !isRoutePattern(pattern) ||
      typeof name !== 'string' ||
      !Object.hasOwn(parsed.providers, name)
    ) {
      invalidStoredConfig();
    }
    if (!validatedProviders.has(name)) {
      const validated = validateStoredProvider(env, parsed.providers[name]);
      validatedProviders.set(name, validated);
      if (firstEncryptedProviderName === undefined && validated.type !== 'cloudflare') {
        firstEncryptedProviderName = name;
      }
    }
    routes.set(pattern, name);
  }

  if (!routes.size) invalidStoredConfig();

  const instances = new Map<string, Promise<MailProvider>>();
  let derivedKeyPromise: Promise<CryptoKey> | undefined;

  const getProvider = (name: string): Promise<MailProvider> => {
    const cached = instances.get(name);
    if (cached) return cached;

    const validated = validatedProviders.get(name)!;
    const promise = (async () => {
      if (validated.type === 'cloudflare') {
        return instantiateValidatedProvider(validated);
      }
      if (!derivedKeyPromise) {
        if (!hasValidEncryptionKey(env.CONFIG_ENCRYPTION_KEY)) invalidStoredConfig();
        derivedKeyPromise = deriveEncryptionKey(env.CONFIG_ENCRYPTION_KEY);
      }
      const key = await derivedKeyPromise;
      return instantiateValidatedProvider(validated, key);
    })().catch((error) => {
      instances.delete(name);
      throw error;
    });

    instances.set(name, promise);
    return promise;
  };

  if (options?.verifyEncryptionKey && firstEncryptedProviderName !== undefined) {
    await getProvider(firstEncryptedProviderName);
  }

  return {
    updatedAt: result.row.updated_at,
    limit,
    senders: [...routes.keys()],
    async resolve(from: string) {
      const address = from.toLowerCase();
      const name = routes.get(address) ?? routes.get(`*${address.slice(address.indexOf('@'))}`);
      if (!name) throw new MailError(403, 'This sender is not authorized.');
      const provider = await getProvider(name);
      return { name, provider };
    },
  };
}
