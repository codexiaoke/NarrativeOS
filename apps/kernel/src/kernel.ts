import { QueryBus } from '@narrativeos/command-bus';
import {
  PROTOCOL_VERSION,
  SYSTEM_GET_HEALTH_OPERATION,
  createSystemHealthErrorResponse,
  systemHealthRequestSchema,
  systemHealthResponseSchema,
  systemHealthResultSchema,
} from '@narrativeos/contracts';
import { createConsoleLogger } from '@narrativeos/diagnostics';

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
const queryBus = new QueryBus();
const startedAt = new Date().toISOString();

queryBus.register(SYSTEM_GET_HEALTH_OPERATION, () =>
  systemHealthResultSchema.parse({
    protocolVersion: PROTOCOL_VERSION,
    service: 'production-kernel',
    startedAt,
    status: 'ready',
  }),
);

if (parentPort === undefined) {
  logger.error('kernel.parent-port-missing');
  process.exitCode = 1;
} else {
  parentPort.on('message', (event) => {
    void handleMessage(parentPort, event.data);
  });
  logger.info('kernel.ready', { protocolVersion: PROTOCOL_VERSION });
}

async function handleMessage(port: UtilityParentPort, message: unknown): Promise<void> {
  const parsedRequest = systemHealthRequestSchema.safeParse(message);

  if (!parsedRequest.success) {
    logger.warn('kernel.request-rejected');
    return;
  }

  const { operation, payload, requestId } = parsedRequest.data;

  try {
    const result = systemHealthResultSchema.parse(await queryBus.execute(operation, payload));
    const response = systemHealthResponseSchema.parse({
      ok: true,
      operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result,
    });
    port.postMessage(response);
  } catch {
    logger.error('kernel.query-failed', { operation, requestId });
    port.postMessage(
      createSystemHealthErrorResponse(requestId, {
        code: 'INTERNAL_ERROR',
        message: 'Production Kernel could not complete the request.',
        retryable: false,
        traceId: requestId,
      }),
    );
  }
}
