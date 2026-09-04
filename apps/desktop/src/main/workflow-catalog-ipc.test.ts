import {
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
  EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL,
  EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL,
  PROTOCOL_VERSION,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MediaGenerationIpcDependencies } from './media-generation-ipc';
import { registerWorkflowCatalogIpc } from './workflow-catalog-ipc';

type IpcHandler = (event: unknown, payload: unknown) => Promise<unknown>;
const electron = vi.hoisted(() => ({ handlers: new Map<string, IpcHandler>() }));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: IpcHandler) => electron.handlers.set(channel, handler),
    removeHandler: (channel: string) => electron.handlers.delete(channel),
  },
}));

beforeEach(() => electron.handlers.clear());

describe('workflow catalog IPC', () => {
  it('registers only named workflow capabilities', () => {
    const dispose = registerWorkflowCatalogIpc(kernelClient(vi.fn()), logger());
    expect([...electron.handlers.keys()].sort()).toEqual(
      [
        EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
        EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
        EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL,
        EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL,
      ].sort(),
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('reads runtime capabilities from the selected connection before validating a draft', async () => {
    const request = vi.fn(async (message: { operation: string; requestId: string }) => {
      if (message.operation === 'mediaGeneration.getWorkspace') {
        return success(message, {
          assets: [],
          bindings: [],
          connections: [connection],
          jobs: [],
          presets: [],
          projectId,
          promptTemplates: [],
        });
      }
      if (message.operation === 'execution.validateWorkflowCandidate') {
        return success(message, {
          candidateId,
          createdAt: now,
          findings: [],
          projectId,
          runtime: {
            adapterContractVersion: 1,
            dryRunPassed: false,
            runtimeKind: 'comfyui',
            runtimeSnapshotId: '96c07d61-4a50-4ff1-9e20-fc43324586fb',
            runtimeVersion: '0.33.1',
            status: 'compatible',
            validatedAt: now,
          },
          staticValidationPassed: true,
          status: 'blocked',
          validationReportId: '43a68ba4-dcb8-4677-b0e5-f68ec2cefe51',
          validatorVersion: 'nos.workflow-registration:v1',
        });
      }
      throw new Error(`Unexpected operation: ${message.operation}`);
    });
    const inspectWorkflowRuntime = vi.fn(async () => runtimeSnapshot);
    const ensureLocalProxy = vi.fn(async () => undefined);
    registerWorkflowCatalogIpc(kernelClient(request), logger(), {
      connector: { inspectWorkflowRuntime },
      credentialBroker: {
        delete: vi.fn(),
        getStatus: vi.fn(),
        resolve: vi.fn(),
        save: vi.fn(),
      },
      proxyManager: { ensureLocalProxy },
    } as unknown as MediaGenerationIpcDependencies);

    const response = await getHandler(EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL)(undefined, {
      candidateId,
      connectionId: connection.id,
      projectId,
    });

    expect(response).toMatchObject({ ok: true, result: { runtime: { status: 'compatible' } } });
    expect(ensureLocalProxy).toHaveBeenCalledWith(connection);
    expect(inspectWorkflowRuntime).toHaveBeenCalledWith(connection, undefined);
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: 'execution.validateWorkflowCandidate',
        payload: expect.objectContaining({ candidateId, projectId, runtimeSnapshot }),
      }),
    );
  });
});

const now = '2026-09-04T10:00:00.000Z';
const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const candidateId = 'f68d48e8-1e6f-4926-a13a-2f705fe24c86';
const connection = {
  baseUrl: 'http://192.168.1.100:8288',
  capabilitySnapshot: {},
  connectorType: 'comfyui' as const,
  createdAt: now,
  credentialConfigured: false,
  deploymentMode: 'local' as const,
  id: '9f7b914c-afc4-4fdc-8c6c-33c813a75ada',
  isDefault: true,
  lastCheckedAt: now,
  name: '局域网 ComfyUI',
  proxyUrl: 'http://127.0.0.1:8189',
  status: 'available' as const,
  updatedAt: now,
};
const runtimeSnapshot = {
  availableModels: ['z_image_turbo_int8_convrot.safetensors'],
  availableNodeTypes: ['SaveImage', 'UNETLoader'],
  checkedAt: now,
  dryRunPassed: false,
  runtimeVersion: '0.33.1',
};

function getHandler(channel: string): IpcHandler {
  const handler = electron.handlers.get(channel);
  if (handler === undefined) throw new Error(`Missing IPC handler: ${channel}`);
  return handler;
}

function kernelClient(request: ReturnType<typeof vi.fn>): KernelClient {
  return { close: vi.fn(), request } as unknown as KernelClient;
}

function success(
  message: { readonly operation: string; readonly requestId: string },
  result: unknown,
) {
  return {
    ok: true,
    operation: message.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: message.requestId,
    result,
  };
}

function logger(): Logger {
  return {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    withContext: vi.fn(),
  } as unknown as Logger;
}
