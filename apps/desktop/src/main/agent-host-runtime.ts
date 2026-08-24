import { utilityProcess, type UtilityProcess } from 'electron';
import path from 'node:path';

import {
  agentRuntimeRequestSchema,
  agentRuntimeResponseSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';

export interface AgentHostRuntime {
  onResponse(listener: (message: unknown) => void): () => void;
  routeRequest(message: unknown): boolean;
  stop(): void;
}

export function startAgentHost(logger: Logger): AgentHostRuntime {
  const child = utilityProcess.fork(path.join(__dirname, 'agent-host.js'), [], {
    serviceName: 'NarrativeOS Agent Host',
    stdio: 'inherit',
  });
  let stopped = false;
  child.on('exit', (code) => {
    logger[stopped ? 'info' : 'warn'](
      stopped ? 'agent-host.exited' : 'agent-host.exited-unexpectedly',
      { code },
    );
  });
  logger.info('agent-host.started');
  return {
    onResponse: (listener) => subscribeToResponses(child, listener),
    routeRequest: (message) => {
      const request = agentRuntimeRequestSchema.safeParse(message);
      if (!request.success) return false;
      child.postMessage(request.data);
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

function subscribeToResponses(
  child: UtilityProcess,
  listener: (message: unknown) => void,
): () => void {
  const handleMessage = (message: unknown): void => {
    const response = agentRuntimeResponseSchema.safeParse(message);
    if (response.success) listener(response.data);
  };
  child.on('message', handleMessage);
  return () => child.removeListener('message', handleMessage);
}
