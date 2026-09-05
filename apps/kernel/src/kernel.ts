import path from 'node:path';

import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import { createConsoleLogger } from '@narrativeos/diagnostics';

import { createKernelService, type KernelService } from './kernel-service';
import { ParentAgentRuntimeClient } from './platform/agent-runtime/parent-agent-runtime-client';
import { ParentImageGenerationRuntimeClient } from './platform/image-generation-runtime/parent-image-generation-runtime-client';
import { ParentResearchRuntimeClient } from './platform/research-runtime/parent-research-runtime-client';

interface ParentPortMessageEvent {
  readonly data: unknown;
}

interface UtilityParentPort {
  on(event: 'message', listener: (event: ParentPortMessageEvent) => void): void;
  postMessage(message: unknown): void;
}

type UtilityProcess = NodeJS.Process & { readonly parentPort?: UtilityParentPort };

const logger = createConsoleLogger('kernel');
const parentPort = (process as UtilityProcess).parentPort;

if (parentPort === undefined) {
  logger.error('kernel.parent-port-missing');
  process.exitCode = 1;
} else {
  void start(parentPort);
}

async function start(port: UtilityParentPort): Promise<void> {
  let service: KernelService;
  const agentRuntime = new ParentAgentRuntimeClient(port);
  const imageGenerationRuntime = new ParentImageGenerationRuntimeClient(port);
  const researchRuntime = new ParentResearchRuntimeClient(port);

  try {
    const workspaceRoot = readWorkspaceRoot();
    service = await createKernelService({
      agentRuntime,
      imageGenerationRuntime,
      logger,
      onCreativeDocumentsCommitted: (events) =>
        port.postMessage({ type: 'creative-documents.committed', events }),
      researchRuntime,
      workspaceRoot,
    });
  } catch {
    logger.error('kernel.startup-failed');
    process.exitCode = 1;
    return;
  }

  port.on('message', (event) => {
    if (agentRuntime.handleMessage(event.data)) return;
    if (imageGenerationRuntime.handleMessage(event.data)) return;
    if (researchRuntime.handleMessage(event.data)) return;
    void handleMessage(service, port, event.data);
  });
  process.once('SIGTERM', () => {
    void service.close().finally(() => {
      agentRuntime.close();
      imageGenerationRuntime.close();
      researchRuntime.close();
      process.exit(0);
    });
  });
  logger.info('kernel.ready', { protocolVersion: PROTOCOL_VERSION });
  port.postMessage({ type: 'creative-documents.resync' });
}

async function handleMessage(
  service: KernelService,
  port: UtilityParentPort,
  message: unknown,
): Promise<void> {
  const response = await service.handle(message);

  if (response !== undefined) {
    port.postMessage(response);
  }
}

function readWorkspaceRoot(): string {
  const workspaceRoot = process.env.NARRATIVEOS_WORKSPACE_ROOT;

  if (workspaceRoot === undefined || !path.isAbsolute(workspaceRoot)) {
    throw new Error('A trusted absolute workspace root is required.');
  }

  return workspaceRoot;
}
