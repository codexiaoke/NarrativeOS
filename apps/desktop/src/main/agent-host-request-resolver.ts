import { DEEPSEEK_API_BASE_URL, DEEPSEEK_CREDENTIAL_REF } from '@narrativeos/contracts';
import {
  agentHostRuntimeRequestSchema,
  type AgentRuntimeExecuteRequest,
} from '@narrativeos/contracts/internal';

import type { CredentialBroker } from './credential-broker';

export async function resolveAgentHostRequest(
  request: AgentRuntimeExecuteRequest,
  credentialBroker: CredentialBroker,
) {
  const model = request.payload.model;
  if (model.providerId === 'loopback_openai') {
    if (
      model.authentication.kind !== 'none' ||
      !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:\/.*)?$/.test(model.baseUrl)
    ) {
      throw new Error('Loopback Provider policy rejected the request.');
    }
    return agentHostRuntimeRequestSchema.parse({
      ...request,
      payload: {
        ...request.payload,
        model: { ...model, authentication: { kind: 'none' } },
      },
    });
  }

  if (
    model.providerId !== 'deepseek' ||
    model.baseUrl !== DEEPSEEK_API_BASE_URL ||
    model.authentication.kind !== 'credential_ref' ||
    model.authentication.credentialRef !== DEEPSEEK_CREDENTIAL_REF
  ) {
    throw new Error('DeepSeek Provider policy rejected the request.');
  }
  const apiKey = await credentialBroker.resolve(model.authentication.credentialRef);
  return agentHostRuntimeRequestSchema.parse({
    ...request,
    payload: {
      ...request.payload,
      model: { ...model, authentication: { apiKey, kind: 'api_key' } },
    },
  });
}
