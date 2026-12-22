import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    appConfig: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

vi.mock('../db', () => ({ db: mockDb }));

vi.mock('../secrets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../secrets')>();
  return {
    ...actual,
    getEncryptionKey: vi.fn(async () => Buffer.from('ab'.repeat(32), 'hex')),
  };
});

import {
  isSensitiveKey,
  isEncryptedValue,
  readConfigValue,
  hasConfigValue,
  writeConfigValue,
} from '../config-store';

beforeEach(() => {
  vi.clearAllMocks();
  mockDb.appConfig.findUnique.mockReset();
  mockDb.appConfig.upsert.mockReset();
});

describe('isSensitiveKey / isEncryptedValue', () => {
  it('classifies sensitive keys', () => {
    expect(isSensitiveKey('github_token')).toBe(true);
    expect(isSensitiveKey('ai_api_key')).toBe(true);
    expect(isSensitiveKey('gitlab_webhook_secret')).toBe(true);
    expect(isSensitiveKey('ai_temperature')).toBe(false);
    expect(isSensitiveKey('github_app_id')).toBe(false);
  });

  it('detects envelope values', () => {
    expect(isEncryptedValue('enc:v1:whatever')).toBe(true);
    expect(isEncryptedValue('ghp_plain')).toBe(false);
  });
});

describe('writeConfigValue', () => {
  it('stores sensitive values as encrypted envelopes', async () => {
    await writeConfigValue('github_token', 'ghp_supersecretvalue');

    expect(mockDb.appConfig.upsert).toHaveBeenCalledTimes(1);
    const arg = mockDb.appConfig.upsert.mock.calls[0][0];
    const stored = arg.update.value;
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain('ghp_supersecretvalue');
  });

  it('stores non-sensitive values as plaintext', async () => {
    await writeConfigValue('ai_temperature', '0.3');

    const arg = mockDb.appConfig.upsert.mock.calls[0][0];
    expect(arg.update.value).toBe('0.3');
    expect(arg.create.value).toBe('0.3');
  });

  it('stores empty sensitive values as empty strings (clears the setting)', async () => {
    await writeConfigValue('gitlab_token', '');

    const arg = mockDb.appConfig.upsert.mock.calls[0][0];
    expect(arg.update.value).toBe('');
  });

  it('upserts with the same key in create and update branches', async () => {
    await writeConfigValue('webhook_secret', 's3cr3t');
    const arg = mockDb.appConfig.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ key: 'webhook_secret' });
    expect(arg.create.key).toBe('webhook_secret');
  });
});

describe('readConfigValue', () => {
  it('round-trips a sensitive value through encrypt + decrypt', async () => {
    let stored: string | null = null;
    mockDb.appConfig.upsert.mockImplementation(async ({ update }: { update: { value: string } }) => {
      stored = update.value;
    });
    mockDb.appConfig.findUnique.mockImplementation(async () => ({ value: stored }));

    await writeConfigValue('ai_api_key', 'sk-abcdef1234567890abcdef');
    const result = await readConfigValue('ai_api_key');
    expect(result).toBe('sk-abcdef1234567890abcdef');
  });

  it('passes legacy plaintext through unchanged', async () => {
    mockDb.appConfig.findUnique.mockResolvedValue({ value: 'ghp_legacy_plain' });
    expect(await readConfigValue('github_token')).toBe('ghp_legacy_plain');
  });

  it('returns null for missing keys', async () => {
    mockDb.appConfig.findUnique.mockResolvedValue(null);
    expect(await readConfigValue('github_token')).toBeNull();
  });

  it('returns null for empty values', async () => {
    mockDb.appConfig.findUnique.mockResolvedValue({ value: '' });
    expect(await readConfigValue('github_token')).toBeNull();
  });

  it('returns null instead of throwing on undecryptable ciphertext', async () => {
    mockDb.appConfig.findUnique.mockResolvedValue({ value: 'enc:v1:garbage-not-base64!!' });
    expect(await readConfigValue('github_token')).toBeNull();
  });
});

describe('hasConfigValue', () => {
  it('reports presence without decrypting', async () => {
    mockDb.appConfig.findUnique.mockResolvedValue({ value: 'enc:v1:xyz' });
    expect(await hasConfigValue('github_token')).toBe(true);

    mockDb.appConfig.findUnique.mockResolvedValue(null);
    expect(await hasConfigValue('github_token')).toBe(false);
  });
});
