import { BrowserWindow, utilityProcess, type UtilityProcess } from 'electron';
import {
  CREATIVE_DOCUMENT_CHANGES_CHANNEL,
  creativeDocumentNotificationSchema,
} from '@narrativeos/contracts';
import path from 'node:path';

import type { Logger } from '@narrativeos/diagnostics';
import { KernelClient, type KernelTransport } from '@narrativeos/kernel-client';

import { AgentRuntimeRouter, type AgentRuntimeHandler } from './agent-runtime-router';
import {
  ImageGenerationRuntimeRouter,
  type ImageGenerationRuntimeHandler,
} from './image-generation-runtime-router';

export interface KernelRuntime {
  readonly client: KernelClient;
  setAgentRuntimeHandler(handler: AgentRuntimeHandler | undefined): void;
  setImageGenerationRuntimeHandler(handler: ImageGenerationRuntimeHandler | undefined): void;
  stop(): void;
}

export function startKernel(logger: Logger, workspaceRoot: string): KernelRuntime {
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
  const transport = createTransport(child);
  const client = new KernelClient(transport);
  const agentRuntimeRouter = new AgentRuntimeRouter();
  const imageGenerationRuntimeRouter = new ImageGenerationRuntimeRouter();
  let stopped = false;

  const handleInternalMessage = (message: unknown): void => {
    if (stopped) return;
    const notification = creativeDocumentNotificationSchema.safeParse(message);
    if (notification.success) {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed())
          window.webContents.send(CREATIVE_DOCUMENT_CHANGES_CHANNEL, notification.data);
      }
      return;
    }
    void Promise.all([
      agentRuntimeRouter.handle(message),
      imageGenerationRuntimeRouter.handle(message),
    ]).then((responses) => {
      const response = responses.find((candidate) => candidate !== undefined);
      if (response !== undefined && !stopped) child.postMessage(response);
    });
  };
  child.on('message', handleInternalMessage);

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
    setAgentRuntimeHandler: (handler) => agentRuntimeRouter.setHandler(handler),
    setImageGenerationRuntimeHandler: (handler) => imageGenerationRuntimeRouter.setHandler(handler),
    stop: () => {
      if (stopped) {
        return;
      }

      stopped = true;
      agentRuntimeRouter.setHandler(undefined);
      imageGenerationRuntimeRouter.setHandler(undefined);
      child.removeListener('message', handleInternalMessage);
      client.close();
      child.kill();
      logger.info('kernel.stopped');
    },
  };
}

function createTransport(child: UtilityProcess): KernelTransport {
  return {
    onExit: (listener) => {
      const handleExit = (): void => {
        listener();
      };
      child.on('exit', handleExit);
      return () => child.removeListener('exit', handleExit);
    },
    onMessage: (listener) => {
      const handleMessage = (message: unknown): void => {
        listener(message);
      };
      child.on('message', handleMessage);
      return () => child.removeListener('message', handleMessage);
    },
    postMessage: (message) => child.postMessage(message),
  };
}
