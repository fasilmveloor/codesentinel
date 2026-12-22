import { db } from '@/lib/db';
import { encryptWithSecret, decryptWithSecret } from '@/lib/secrets';

/**
 * Config storage layer with encryption at rest for sensitive values.
 *
 * - Sensitive keys (tokens, private keys, API keys, webhook secrets) are
 *   stored as `enc:v1:<ciphertext>` envelopes, encrypted with AES-256-GCM
 *   using the instance encryption key kept in a separate AppConfig row.
 * - Non-sensitive values are stored as-is.
 * - Reads transparently decrypt envelopes and pass legacy plaintext through,
 *   so existing instances keep working and re-saving a secret migrates it.
 */

const ENVELOPE_PREFIX = 'enc:v1:';

/** Keys whose values must never be stored in plaintext */
export const SENSITIVE_KEYS = [
  'github_token',
  'github_app_private_key',
  'gitlab_token',
  'gitlab_webhook_secret',
  'webhook_secret',
  'ai_api_key',
];

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.includes(key);
}

export function isEncryptedValue(value: string): boolean {
  return value.startsWith(ENVELOPE_PREFIX);
}

// Memoize the derived master secret for the process lifetime
let masterSecretPromise: Promise<string> | null = null;

function getMasterSecret(): Promise<string> {
  if (!masterSecretPromise) {
    masterSecretPromise = (async () => {
      const { getEncryptionKey } = await import('./secrets');
      const key = await getEncryptionKey();
      return key.toString('hex');
    })();
  }
  return masterSecretPromise;
}

/**
 * Read a config value, decrypting the envelope when present.
 * Returns null when the key is missing, empty, or the ciphertext cannot be
 * decrypted (e.g. the encryption key was rotated).
 */
export async function readConfigValue(key: string): Promise<string | null> {
  const row = await db.appConfig.findUnique({ where: { key } });
  if (!row?.value) return null;
  if (!isEncryptedValue(row.value)) return row.value;

  try {
    const master = await getMasterSecret();
    return decryptWithSecret(row.value.slice(ENVELOPE_PREFIX.length), master);
  } catch {
    return null;
  }
}

/**
 * Read the stored value WITHOUT decrypting — for presence checks and
 * non-sensitive keys only.
 */
export async function hasConfigValue(key: string): Promise<boolean> {
  const row = await db.appConfig.findUnique({ where: { key }, select: { value: true } });
  return Boolean(row?.value);
}

/**
 * Persist a config value. Sensitive keys are encrypted before hitting the
 * database; empty values are stored as empty strings (clears the setting).
 */
export async function writeConfigValue(key: string, value: string): Promise<void> {
  let payload = value;
  if (isSensitiveKey(key) && value !== '') {
    const master = await getMasterSecret();
    payload = ENVELOPE_PREFIX + encryptWithSecret(value, master);
  }
  await db.appConfig.upsert({
    where: { key },
    update: { value: payload },
    create: { key, value: payload },
  });
}

/**
 * True when the stored value is an encrypted envelope (regardless of whether
 * it decrypts) — used to decide masking in the API without exposing material.
 */
export async function isStoredEncrypted(key: string): Promise<boolean> {
  const row = await db.appConfig.findUnique({ where: { key }, select: { value: true } });
  return Boolean(row?.value && isEncryptedValue(row.value));
}
