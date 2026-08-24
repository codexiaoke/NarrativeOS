import { mkdtemp, readFile, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { DEEPSEEK_CREDENTIAL_REF } from '@narrativeos/contracts';

import {
  CredentialBrokerError,
  FileCredentialBroker,
  type SecretEncryption,
} from './credential-broker';

describe('FileCredentialBroker', () => {
  const roots: string[] = [];

  afterEach(async () => {
    const { rm } = await import('node:fs/promises');
    await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
  });

  it('persists only encrypted bytes and resolves the fixed credential reference after restart', async () => {
    const root = await createRoot(roots);
    const encryption = fakeEncryption();
    const broker = new FileCredentialBroker(root, encryption);
    await broker.saveDeepSeekCredential('sk-private-test-value');

    const stored = await readFile(
      path.join(root, 'credentials-v1', 'deepseek-default.bin'),
      'utf8',
    );
    expect(stored).not.toContain('sk-private-test-value');
    expect(await broker.getDeepSeekStatus()).toEqual({
      configured: true,
      secureStorageAvailable: true,
    });

    const restarted = new FileCredentialBroker(root, encryption);
    expect(await restarted.resolve(DEEPSEEK_CREDENTIAL_REF)).toBe('sk-private-test-value');
  });

  it('replaces and deletes a credential without returning it from status', async () => {
    const root = await createRoot(roots);
    const broker = new FileCredentialBroker(root, fakeEncryption());
    await broker.saveDeepSeekCredential('sk-private-first');
    await broker.saveDeepSeekCredential('sk-private-second');
    expect(await broker.resolve(DEEPSEEK_CREDENTIAL_REF)).toBe('sk-private-second');
    await broker.deleteDeepSeekCredential();
    expect(await broker.getDeepSeekStatus()).toEqual({
      configured: false,
      secureStorageAvailable: true,
    });
  });

  it('rejects unavailable secure storage and symbolic-link credential files', async () => {
    const root = await createRoot(roots);
    const unavailable = new FileCredentialBroker(root, {
      ...fakeEncryption(),
      isSecureStorageAvailable: () => false,
    });
    await expect(unavailable.saveDeepSeekCredential('sk-private-value')).rejects.toMatchObject({
      code: 'CREDENTIAL_STORAGE_UNAVAILABLE',
    });

    const credentialDirectory = path.join(root, 'credentials-v1');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(credentialDirectory, { recursive: true });
    await symlink(
      path.join(root, 'outside'),
      path.join(credentialDirectory, 'deepseek-default.bin'),
    );
    const broker = new FileCredentialBroker(root, fakeEncryption());
    await expect(broker.saveDeepSeekCredential('sk-private-value')).rejects.toBeInstanceOf(
      CredentialBrokerError,
    );
  });
});

async function createRoot(roots: string[]): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-credential-test-'));
  roots.push(root);
  return root;
}

function fakeEncryption(): SecretEncryption {
  return {
    decryptString: (encrypted) =>
      Buffer.from(encrypted.toString('utf8').replace(/^encrypted:/, ''), 'base64').toString('utf8'),
    encryptString: (plainText) =>
      Buffer.from(`encrypted:${Buffer.from(plainText).toString('base64')}`, 'utf8'),
    isSecureStorageAvailable: () => true,
  };
}
