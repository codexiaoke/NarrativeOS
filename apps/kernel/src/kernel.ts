import path from 'node:path';

import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import { createConsoleLogger } from '@narrativeos/diagnostics';

import { createKernelService, type KernelService } from './kernel-service';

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

  try {
    const workspaceRoot = readWorkspaceRoot();
    service = await createKernelService({ logger, workspaceRoot });
  } catch {
    logger.error('kernel.startup-failed');
    process.exitCode = 1;
    return;
  }

  port.on('message', (event) => {
    void handleMessage(service, port, event.data);
  });
  process.once('SIGTERM', () => {
    void service.close().finally(() => process.exit(0));
  });
  logger.info('kernel.ready', { protocolVersion: PROTOCOL_VERSION });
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
