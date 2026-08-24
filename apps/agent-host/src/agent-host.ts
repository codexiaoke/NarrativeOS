import {
  AGENT_RUNTIME_CANCEL_OPERATION,
  agentRuntimeRequestSchema,
  agentRuntimeResponseSchema,
} from '@narrativeos/contracts/internal';
import { createConsoleLogger } from '@narrativeos/diagnostics';

import { PiAgentRunner } from './runtime/pi-agent-runner';

interface ParentPortMessageEvent {
  readonly data: unknown;
}

interface UtilityParentPort {
  on(event: 'message', listener: (event: ParentPortMessageEvent) => void): void;
  postMessage(message: unknown): void;
}

type UtilityProcess = NodeJS.Process & { readonly parentPort?: UtilityParentPort };

const logger = createConsoleLogger('agent-host');
const port = (process as UtilityProcess).parentPort;
const runner = new PiAgentRunner();

if (port === undefined) {
  logger.error('agent-host.parent-port-missing');
  process.exitCode = 1;
} else {
  port.on('message', (event) => void handleMessage(port, event.data));
  process.once('SIGTERM', () => {
    runner.close();
    process.exit(0);
  });
  logger.info('agent-host.ready');
}

async function handleMessage(targetPort: UtilityParentPort, message: unknown): Promise<void> {
  const request = agentRuntimeRequestSchema.safeParse(message);
  if (!request.success) {
    logger.warn('agent-host.request-rejected');
    return;
  }

  if (request.data.operation === AGENT_RUNTIME_CANCEL_OPERATION) {
    targetPort.postMessage(
      agentRuntimeResponseSchema.parse({
        ok: true,
        operation: request.data.operation,
        requestId: request.data.requestId,
        result: { cancelled: runner.cancel(request.data.payload.runId) },
      }),
    );
    return;
  }

  try {
    const result = await runner.execute(request.data.payload);
    targetPort.postMessage(
      agentRuntimeResponseSchema.parse({
        ok: true,
        operation: request.data.operation,
        requestId: request.data.requestId,
        result,
      }),
    );
  } catch (error) {
    logger.error('agent-host.run-failed', { runId: request.data.payload.runId });
    targetPort.postMessage(
      agentRuntimeResponseSchema.parse({
        error: {
          code: 'AGENT_EXECUTION_FAILED',
          message: error instanceof Error ? error.message.slice(0, 300) : 'Agent execution failed.',
        },
        ok: false,
        operation: request.data.operation,
        requestId: request.data.requestId,
      }),
    );
  }
}
