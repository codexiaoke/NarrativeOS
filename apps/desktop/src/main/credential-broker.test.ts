import { createHash } from 'node:crypto';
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
    await broker.save(DEEPSEEK_CREDENTIAL_REF, 'sk-private-test-value');

    const stored = await readFile(
      path.join(root, 'credentials-v1', 'deepseek-default.bin'),
      'utf8',
    );
    expect(stored).not.toContain('sk-private-test-value');
    expect(await broker.getStatus(DEEPSEEK_CREDENTIAL_REF)).toEqual({
      configured: true,
      secureStorageAvailable: true,
    });

    const restarted = new FileCredentialBroker(root, encryption);
    expect(await restarted.resolve(DEEPSEEK_CREDENTIAL_REF)).toBe('sk-private-test-value');
  });

  it('replaces and deletes a credential without returning it from status', async () => {
    const root = await createRoot(roots);
    const broker = new FileCredentialBroker(root, fakeEncryption());
    await broker.save(DEEPSEEK_CREDENTIAL_REF, 'sk-private-first');
    await broker.save(DEEPSEEK_CREDENTIAL_REF, 'sk-private-second');
    expect(await broker.resolve(DEEPSEEK_CREDENTIAL_REF)).toBe('sk-private-second');
    await broker.delete(DEEPSEEK_CREDENTIAL_REF);
    expect(await broker.getStatus(DEEPSEEK_CREDENTIAL_REF)).toEqual({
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
    await expect(
      unavailable.save(DEEPSEEK_CREDENTIAL_REF, 'sk-private-value'),
    ).rejects.toMatchObject({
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
    await expect(broker.save(DEEPSEEK_CREDENTIAL_REF, 'sk-private-value')).rejects.toBeInstanceOf(
      CredentialBrokerError,
    );
  });

  it('isolates credentials by Profile and uses path-safe hashed file names', async () => {
    const root = await createRoot(roots);
    const broker = new FileCredentialBroker(root, fakeEncryption());
    const firstRef = 'nos.credential.ai-provider.openrouter-personal';
    const secondRef = 'nos.credential.ai-provider.anthropic-work';
    await broker.save(firstRef, 'sk-openrouter-private');
    await broker.save(secondRef, 'sk-anthropic-private');

    expect(await broker.resolve(firstRef)).toBe('sk-openrouter-private');
    expect(await broker.resolve(secondRef)).toBe('sk-anthropic-private');
    expect(
      await readFile(
        path.join(
          root,
          'credentials-v1',
          `${createHash('sha256').update(firstRef).digest('hex')}.bin`,
        ),
        'utf8',
      ),
    ).not.toContain('sk-openrouter-private');

    await broker.delete(firstRef);
    await expect(broker.resolve(firstRef)).rejects.toMatchObject({
      code: 'CREDENTIAL_NOT_CONFIGURED',
    });
    await expect(broker.resolve(secondRef)).resolves.toBe('sk-anthropic-private');
    await expect(broker.save('nos.credential.ai-provider../escape', 'secret')).rejects.toThrow();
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
