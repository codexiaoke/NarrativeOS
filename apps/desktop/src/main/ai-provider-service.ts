import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  type AiProviderCatalog,
} from '@narrativeos/contracts';

import type { CredentialBroker } from './credential-broker';

export class AiProviderService {
  public constructor(private readonly credentialBroker: CredentialBroker) {}

  public async getCatalog(): Promise<AiProviderCatalog> {
    const status = await this.credentialBroker.getDeepSeekStatus();
    return {
      providers: [
        {
          baseUrl: DEEPSEEK_API_BASE_URL,
          configured: status.configured,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          displayName: 'DeepSeek',
          providerId: 'deepseek',
          recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
          secureStorageAvailable: status.secureStorageAvailable,
        },
      ],
    };
  }

  public async saveDeepSeekCredential(apiKey: string): Promise<AiProviderCatalog> {
    await this.credentialBroker.saveDeepSeekCredential(apiKey);
    return this.getCatalog();
  }

  public async deleteDeepSeekCredential(): Promise<AiProviderCatalog> {
    await this.credentialBroker.deleteDeepSeekCredential();
    return this.getCatalog();
  }
}
