const ENCRYPTION_PREFIX = 'enc:v1:';
const MIN_KEY_LENGTH = 16;
const IV_LENGTH = 12;
const GCM_TAG_MIN_BYTES = 16;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hkdfSalt = encoder.encode('temp-mail:outbound-settings:v1');
const hkdfInfo = encoder.encode('aes-256-gcm');
const additionalData = encoder.encode('mail_settings:v1');

export function hasValidEncryptionKey(key: unknown): key is string {
  return typeof key === 'string' && key.trim().length >= MIN_KEY_LENGTH;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) throw new Error('Invalid base64url value');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padding));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function deriveEncryptionKey(masterSecret: string): Promise<CryptoKey> {
  if (!hasValidEncryptionKey(masterSecret)) throw new Error('Invalid encryption key');
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(masterSecret.trim()),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: hkdfSalt,
      info: hkdfInfo,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function resolveCryptoKey(keyOrSecret: string | CryptoKey): Promise<CryptoKey> {
  return typeof keyOrSecret === 'string' ? deriveEncryptionKey(keyOrSecret) : keyOrSecret;
}

export async function encryptSecret(
  plaintext: string,
  keyOrSecret: string | CryptoKey,
): Promise<string> {
  const key = await resolveCryptoKey(keyOrSecret);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    key,
    encoder.encode(plaintext),
  );
  return `${ENCRYPTION_PREFIX}${toBase64Url(iv)}:${toBase64Url(new Uint8Array(ciphertext))}`;
}

export async function decryptSecret(
  encoded: string,
  keyOrSecret: string | CryptoKey,
): Promise<string> {
  if (typeof keyOrSecret === 'string' && !hasValidEncryptionKey(keyOrSecret)) {
    throw new Error('Invalid encryption key');
  }
  if (typeof encoded !== 'string' || !encoded.startsWith(ENCRYPTION_PREFIX)) {
    throw new Error('Invalid encrypted secret format');
  }
  const rest = encoded.slice(ENCRYPTION_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Invalid encrypted secret envelope');
  }
  const iv = fromBase64Url(parts[0]);
  const ciphertext = fromBase64Url(parts[1]);
  if (iv.byteLength !== IV_LENGTH || ciphertext.byteLength < GCM_TAG_MIN_BYTES) {
    throw new Error('Invalid encrypted secret payload');
  }
  const key = await resolveCryptoKey(keyOrSecret);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData },
    key,
    ciphertext,
  );
  return decoder.decode(plaintext);
}
