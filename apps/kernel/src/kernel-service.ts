import { CommandBus, QueryBus } from '@narrativeos/command-bus';
import {
  PROTOCOL_VERSION,
  PROJECT_CREATE_OPERATION,
  PROJECT_LIST_OPERATION,
  PROJECT_OPEN_OPERATION,
  SYSTEM_GET_HEALTH_OPERATION,
  createKernelErrorResponse,
  kernelRequestSchema,
  kernelResponseSchema,
  projectCreateRequestSchema,
  projectListRequestSchema,
  projectOpenRequestSchema,
  systemHealthResultSchema,
  type KernelRequest,
  type KernelResponse,
  type ProtocolError,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { createWorkspaceProjectService, WorkspaceProjectError } from './modules/workspace-project';

export interface KernelService {
  close(): Promise<void>;
  handle(message: unknown): Promise<KernelResponse | undefined>;
}

export async function createKernelService(options: {
  readonly logger: Logger;
  readonly startedAt?: string;
  readonly workspaceRoot: string;
}): Promise<KernelService> {
  const commandBus = new CommandBus();
  const queryBus = new QueryBus();
  const startedAt = options.startedAt ?? new Date().toISOString();
  const workspaceProjects = await createWorkspaceProjectService({
    logger: options.logger,
    workspaceRoot: options.workspaceRoot,
  });

  commandBus.register(PROJECT_CREATE_OPERATION, async (payload) => {
    const input = projectCreateRequestSchema.shape.payload.parse(payload);
    return workspaceProjects.createProject(input);
  });
  queryBus.register(PROJECT_LIST_OPERATION, async (payload) => {
    const input = projectListRequestSchema.shape.payload.parse(payload);
    return { items: await workspaceProjects.listProjects(input.limit) };
  });
  queryBus.register(PROJECT_OPEN_OPERATION, async (payload) => {
    const input = projectOpenRequestSchema.shape.payload.parse(payload);
    return workspaceProjects.openProject(input.projectId);
  });
  queryBus.register(SYSTEM_GET_HEALTH_OPERATION, () =>
    systemHealthResultSchema.parse({
      protocolVersion: PROTOCOL_VERSION,
      service: 'production-kernel',
      startedAt,
      status: 'ready',
    }),
  );

  return {
    close: () => workspaceProjects.close(),
    handle: async (message) => {
      const parsedRequest = kernelRequestSchema.safeParse(message);

      if (!parsedRequest.success) {
        options.logger.warn('kernel.request-rejected');
        return undefined;
      }

      return handleRequest(commandBus, queryBus, parsedRequest.data, options.logger);
    },
  };
}

async function handleRequest(
  commandBus: CommandBus,
  queryBus: QueryBus,
  request: KernelRequest,
  logger: Logger,
): Promise<KernelResponse> {
  try {
    const result =
      request.operation === PROJECT_CREATE_OPERATION
        ? await commandBus.execute(request.operation, request.payload)
        : await queryBus.execute(request.operation, request.payload);

    return kernelResponseSchema.parse({
      ok: true,
      operation: request.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: request.requestId,
      result,
    });
  } catch (error) {
    const protocolError = mapProtocolError(error, request.requestId);
    logger.error('kernel.request-failed', {
      code: protocolError.code,
      operation: request.operation,
      requestId: request.requestId,
    });
    return createKernelErrorResponse(request, protocolError);
  }
}

function mapProtocolError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof WorkspaceProjectError) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      traceId,
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: 'Production Kernel could not complete the request.',
    retryable: false,
    traceId,
  };
}
