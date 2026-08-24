import { utilityProcess, type UtilityProcess } from 'electron';
import path from 'node:path';

import type { Logger } from '@narrativeos/diagnostics';
import { KernelClient, type KernelTransport } from '@narrativeos/kernel-client';

import type { AgentHostRuntime } from './agent-host-runtime';

export interface KernelRuntime {
  readonly client: KernelClient;
  stop(): void;
}

export function startKernel(
  logger: Logger,
  workspaceRoot: string,
  agentHost: AgentHostRuntime,
): KernelRuntime {
  if (!path.isAbsolute(workspaceRoot)) {
    throw new Error('Kernel workspace root must be absolute.');
  }

  const child = utilityProcess.fork(path.join(__dirname, 'kernel.js'), [], {
    env: {
      ...process.env,
      NARRATIVEOS_WORKSPACE_ROOT: workspaceRoot,
    },
    serviceName: 'NarrativeOS Production Kernel',
    stdio: 'inherit',
  });
  const transport = createTransport(child, agentHost);
  const client = new KernelClient(transport);
  let stopped = false;

  child.on('exit', (code) => {
    if (stopped) {
      logger.info('kernel.exited', { code });
      return;
    }

    logger.warn('kernel.exited-unexpectedly', { code });
  });
  logger.info('kernel.started');

  return {
    client,
    stop: () => {
      if (stopped) {
        return;
      }

      stopped = true;
      client.close();
      child.kill();
      logger.info('kernel.stopped');
    },
  };
}

function createTransport(child: UtilityProcess, agentHost: AgentHostRuntime): KernelTransport {
  const removeAgentHostListener = agentHost.onResponse((message) => child.postMessage(message));
  return {
    onExit: (listener) => {
      const handleExit = (): void => {
        removeAgentHostListener();
        listener();
      };
      child.on('exit', handleExit);
      return () => child.removeListener('exit', handleExit);
    },
    onMessage: (listener) => {
      const handleMessage = (message: unknown): void => {
        if (!agentHost.routeRequest(message)) listener(message);
      };
      child.on('message', handleMessage);
      return () => child.removeListener('message', handleMessage);
    },
    postMessage: (message) => child.postMessage(message),
  };
}
