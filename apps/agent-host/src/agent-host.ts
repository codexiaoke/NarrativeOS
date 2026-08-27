import {
  AGENT_RUNTIME_CANCEL_OPERATION,
  agentHostRuntimeRequestSchema,
  agentRuntimeResponseSchema,
  researchRuntimeSearchRequestSchema,
  researchRuntimeSearchResponseSchema,
} from '@narrativeos/contracts/internal';
import { createConsoleLogger } from '@narrativeos/diagnostics';

import {
  getPiAgentFailureCode,
  getPiAgentFailureDiagnostic,
  PiAgentRunner,
} from './runtime/pi-agent-runner';
import { BingResearchProvider, ResearchProviderError } from './runtime/bing-research-provider';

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
const researchProvider = new BingResearchProvider();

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
  const researchRequest = researchRuntimeSearchRequestSchema.safeParse(message);
  if (researchRequest.success) {
    try {
      const sources = await researchProvider.search(researchRequest.data.payload);
      targetPort.postMessage(
        researchRuntimeSearchResponseSchema.parse({
          ok: true,
          operation: researchRequest.data.operation,
          requestId: researchRequest.data.requestId,
          result: { sources },
        }),
      );
    } catch (error) {
      const providerError =
        error instanceof ResearchProviderError
          ? error
          : new ResearchProviderError('RESEARCH_PROVIDER_FAILED', true);
      logger.warn('research-provider.search-failed', {
        code: providerError.code,
        taskId: researchRequest.data.payload.taskId,
      });
      targetPort.postMessage(
        researchRuntimeSearchResponseSchema.parse({
          error: {
            code: providerError.code,
            message: 'Research Provider execution failed.',
            retryable: providerError.retryable,
          },
          ok: false,
          operation: researchRequest.data.operation,
          requestId: researchRequest.data.requestId,
        }),
      );
    }
    return;
  }

  const request = agentHostRuntimeRequestSchema.safeParse(message);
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
    const failureCode = getPiAgentFailureCode(error);
    logger.error('agent-host.run-failed', {
      diagnostic: getPiAgentFailureDiagnostic(error) ?? null,
      failureCode,
      runId: request.data.payload.runId,
    });
    targetPort.postMessage(
      agentRuntimeResponseSchema.parse({
        error: {
          code: failureCode,
          message: 'Agent Provider execution failed.',
        },
        ok: false,
        operation: request.data.operation,
        requestId: request.data.requestId,
      }),
    );
  }
}
