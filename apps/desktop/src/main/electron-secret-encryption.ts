import { safeStorage } from 'electron';

import type { SecretEncryption } from './credential-broker';

export function createElectronSecretEncryption(): SecretEncryption {
  return {
    decryptString: (encrypted) => safeStorage.decryptString(encrypted),
    encryptString: (plainText) => safeStorage.encryptString(plainText),
    isSecureStorageAvailable: () => {
      if (!safeStorage.isEncryptionAvailable()) return false;
      return (
        process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'
      );
    },
  };
}
