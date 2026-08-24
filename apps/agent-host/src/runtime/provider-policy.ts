import { DEEPSEEK_API_BASE_URL } from '@narrativeos/contracts';
import type { AgentHostRuntimeExecuteRequest } from '@narrativeos/contracts/internal';

import { assertAllowedLoopbackBaseUrl } from './loopback-policy';

type ResolvedModel = AgentHostRuntimeExecuteRequest['payload']['model'];

export function assertAllowedProvider(model: ResolvedModel): void {
  if (model.providerId === 'loopback_openai') {
    assertAllowedLoopbackBaseUrl(model.baseUrl);
    if (model.authentication.kind !== 'none') {
      throw new Error('Loopback Provider must not receive a credential.');
    }
    return;
  }

  if (
    model.providerId !== 'deepseek' ||
    model.baseUrl !== DEEPSEEK_API_BASE_URL ||
    model.authentication.kind !== 'api_key'
  ) {
    throw new Error('DeepSeek Provider policy rejected the request.');
  }
}

export function resolveProviderApiKey(model: ResolvedModel): string {
  assertAllowedProvider(model);
  return model.authentication.kind === 'api_key' ? model.authentication.apiKey : 'local-loopback';
}
