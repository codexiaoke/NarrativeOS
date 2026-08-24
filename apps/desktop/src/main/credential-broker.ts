import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { DEEPSEEK_CREDENTIAL_REF, deepSeekApiKeySchema } from '@narrativeos/contracts';

const CREDENTIAL_DIRECTORY = 'credentials-v1';
const DEEPSEEK_CREDENTIAL_FILE = 'deepseek-default.bin';
const MAX_ENCRYPTED_CREDENTIAL_BYTES = 4_096;

export type CredentialBrokerErrorCode =
  'CREDENTIAL_NOT_CONFIGURED' | 'CREDENTIAL_STORAGE_INVALID' | 'CREDENTIAL_STORAGE_UNAVAILABLE';

export class CredentialBrokerError extends Error {
  public constructor(public readonly code: CredentialBrokerErrorCode) {
    super(code);
    this.name = 'CredentialBrokerError';
  }
}

export interface SecretEncryption {
  decryptString(encrypted: Buffer): string;
  encryptString(plainText: string): Buffer;
  isSecureStorageAvailable(): boolean;
}

export interface CredentialBroker {
  deleteDeepSeekCredential(): Promise<void>;
  getDeepSeekStatus(): Promise<{
    readonly configured: boolean;
    readonly secureStorageAvailable: boolean;
  }>;
  resolve(credentialRef: string): Promise<string>;
  saveDeepSeekCredential(apiKey: string): Promise<void>;
}

export class FileCredentialBroker implements CredentialBroker {
  readonly #credentialDirectory: string;
  readonly #deepSeekCredentialPath: string;

  public constructor(
    userDataRoot: string,
    private readonly encryption: SecretEncryption,
  ) {
    if (!path.isAbsolute(userDataRoot)) throw new Error('Credential root must be absolute.');
    this.#credentialDirectory = path.join(userDataRoot, CREDENTIAL_DIRECTORY);
    this.#deepSeekCredentialPath = path.join(this.#credentialDirectory, DEEPSEEK_CREDENTIAL_FILE);
  }

  public async getDeepSeekStatus(): Promise<{
    readonly configured: boolean;
    readonly secureStorageAvailable: boolean;
  }> {
    const secureStorageAvailable = this.encryption.isSecureStorageAvailable();
    return {
      configured:
        secureStorageAvailable &&
        (await this.#isRegularCredentialFile(this.#deepSeekCredentialPath)),
      secureStorageAvailable,
    };
  }

  public async saveDeepSeekCredential(apiKeyInput: string): Promise<void> {
    this.#assertSecureStorage();
    const apiKey = deepSeekApiKeySchema.parse(apiKeyInput);
    await this.#ensureCredentialDirectory();
    await this.#assertCredentialFileSafeOrMissing(this.#deepSeekCredentialPath);
    const encrypted = this.encryption.encryptString(apiKey);
    if (encrypted.byteLength === 0 || encrypted.byteLength > MAX_ENCRYPTED_CREDENTIAL_BYTES) {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    }
    const noFollow = 'O_NOFOLLOW' in constants ? constants.O_NOFOLLOW : 0;
    const file = await open(
      this.#deepSeekCredentialPath,
      constants.O_CREAT | constants.O_TRUNC | constants.O_WRONLY | noFollow,
      0o600,
    ).catch(() => {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    });
    try {
      await file.writeFile(encrypted);
      await file.sync();
    } finally {
      await file.close();
    }
    await chmod(this.#deepSeekCredentialPath, 0o600);
  }

  public async deleteDeepSeekCredential(): Promise<void> {
    await this.#assertCredentialFileSafeOrMissing(this.#deepSeekCredentialPath);
    await rm(this.#deepSeekCredentialPath, { force: true });
  }

  public async resolve(credentialRef: string): Promise<string> {
    if (credentialRef !== DEEPSEEK_CREDENTIAL_REF) {
      throw new CredentialBrokerError('CREDENTIAL_NOT_CONFIGURED');
    }
    this.#assertSecureStorage();
    if (!(await this.#isRegularCredentialFile(this.#deepSeekCredentialPath))) {
      throw new CredentialBrokerError('CREDENTIAL_NOT_CONFIGURED');
    }
    const encrypted = await readFile(this.#deepSeekCredentialPath);
    if (encrypted.byteLength === 0 || encrypted.byteLength > MAX_ENCRYPTED_CREDENTIAL_BYTES) {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    }
    try {
      return deepSeekApiKeySchema.parse(this.encryption.decryptString(encrypted));
    } catch {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    }
  }

  #assertSecureStorage(): void {
    if (!this.encryption.isSecureStorageAvailable()) {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_UNAVAILABLE');
    }
  }

  async #ensureCredentialDirectory(): Promise<void> {
    await mkdir(this.#credentialDirectory, { mode: 0o700, recursive: true });
    const metadata = await lstat(this.#credentialDirectory);
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    }
    await chmod(this.#credentialDirectory, 0o700);
  }

  async #assertCredentialFileSafeOrMissing(filePath: string): Promise<void> {
    try {
      const metadata = await lstat(filePath);
      if (!metadata.isFile() || metadata.isSymbolicLink()) {
        throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
      }
    } catch (error) {
      if (isMissing(error)) return;
      if (error instanceof CredentialBrokerError) throw error;
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    }
  }

  async #isRegularCredentialFile(filePath: string): Promise<boolean> {
    try {
      const metadata = await lstat(filePath);
      if (!metadata.isFile() || metadata.isSymbolicLink()) {
        throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
      }
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      if (error instanceof CredentialBrokerError) throw error;
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_INVALID');
    }
  }
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: unknown }).code === 'ENOENT'
  );
}
