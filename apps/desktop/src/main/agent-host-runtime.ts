import { utilityProcess } from 'electron';
import path from 'node:path';

import {
  AGENT_RUNTIME_CANCEL_OPERATION,
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentHostRuntimeRequestSchema,
  agentRuntimeRequestSchema,
  agentRuntimeResponseSchema,
  researchRuntimeSearchRequestSchema,
  researchRuntimeSearchResponseSchema,
  type AgentRuntimeResponse,
  type ResearchRuntimeSearchResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';

import type { CredentialBroker } from './credential-broker';
import { resolveAgentHostRequest } from './agent-host-request-resolver';

export interface AgentHostRuntime {
  onResponse(listener: (message: unknown) => void): () => void;
  routeRequest(message: unknown): boolean;
  stop(): void;
}

export function startAgentHost(
  logger: Logger,
  credentialBroker: CredentialBroker,
): AgentHostRuntime {
  const child = utilityProcess.fork(path.join(__dirname, 'agent-host.js'), [], {
    serviceName: 'NarrativeOS Agent Host',
    stdio: 'inherit',
  });
  let stopped = false;
  const responseListeners = new Set<(message: unknown) => void>();
  const emitResponse = (message: AgentRuntimeResponse | ResearchRuntimeSearchResponse): void => {
    for (const listener of responseListeners) listener(message);
  };
  child.on('message', (message) => {
    const response = agentRuntimeResponseSchema.safeParse(message);
    if (response.success) {
      emitResponse(response.data);
      return;
    }
    const researchResponse = researchRuntimeSearchResponseSchema.safeParse(message);
    if (researchResponse.success) emitResponse(researchResponse.data);
  });
  child.on('exit', (code) => {
    logger[stopped ? 'info' : 'warn'](
      stopped ? 'agent-host.exited' : 'agent-host.exited-unexpectedly',
      { code },
    );
  });
  logger.info('agent-host.started');
  return {
    onResponse: (listener) => {
      responseListeners.add(listener);
      return () => responseListeners.delete(listener);
    },
    routeRequest: (message) => {
      const researchRequest = researchRuntimeSearchRequestSchema.safeParse(message);
      if (researchRequest.success) {
        child.postMessage(researchRequest.data);
        return true;
      }
      const request = agentRuntimeRequestSchema.safeParse(message);
      if (!request.success) return false;
      if (request.data.operation === AGENT_RUNTIME_CANCEL_OPERATION) {
        child.postMessage(agentHostRuntimeRequestSchema.parse(request.data));
        return true;
      }
      const executeRequest = request.data;
      void resolveAgentHostRequest(executeRequest, credentialBroker)
        .then((resolved) => child.postMessage(resolved))
        .catch(() => {
          logger.warn('agent-host.credential-resolution-rejected', {
            providerId: executeRequest.payload.model.providerId,
            runId: executeRequest.payload.runId,
          });
          emitResponse({
            error: {
              code: 'CREDENTIAL_UNAVAILABLE',
              message: 'The selected Provider credential is unavailable.',
            },
            ok: false,
            operation: AGENT_RUNTIME_EXECUTE_OPERATION,
            requestId: executeRequest.requestId,
          });
        });
      return true;
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      child.kill();
      logger.info('agent-host.stopped');
    },
  };
}
