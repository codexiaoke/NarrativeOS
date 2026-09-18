import {
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
  EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL,
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL,
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL,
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
        EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL,
        EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL,
        EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL,
      ].sort(),
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('runs the imported API workflow before marking a draft as validated', async () => {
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
      if (message.operation === 'execution.getWorkflowCatalog') {
        return success(message, {
          candidates: [candidate],
          dependencyReviews: [],
          isTruncated: false,
          profiles: [],
          projectId,
          validationReports: [],
        });
      }
      if (message.operation === 'internal.artifact.readWorkflow') {
        return success(message, {
          artifactId: workflowArtifactId,
          json: workflowGraph,
          sha256: workflowHash,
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
            dryRunPassed: true,
            runtimeKind: 'comfyui',
            runtimeSnapshotId: '96c07d61-4a50-4ff1-9e20-fc43324586fb',
            runtimeVersion: '0.33.1',
            status: 'compatible',
            validatedAt: now,
          },
          staticValidationPassed: true,
          status: 'passed',
          validationReportId: '43a68ba4-dcb8-4677-b0e5-f68ec2cefe51',
          validatorVersion: 'nos.workflow-registration:v1',
        });
      }
      throw new Error(`Unexpected operation: ${message.operation}`);
    });
    const inspectWorkflowRuntime = vi.fn(async () => runtimeSnapshot);
    const ensureLocalProxy = vi.fn(async () => undefined);
    const submit = vi.fn(async () => ({
      cancel: vi.fn(async () => undefined),
      outputs: [{ nodeId: '2' }],
      result: vi.fn(async () => undefined),
    }));
    registerWorkflowCatalogIpc(kernelClient(request), logger(), {
      connector: {
        createClient: vi.fn(() => ({
          submit,
          workflows: { fromJson: (graph: Record<string, unknown>) => graph },
        })),
        inspectWorkflowRuntime,
      },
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

    expect(response).toMatchObject({
      ok: true,
      result: { runtime: { dryRunPassed: true, status: 'compatible' }, status: 'passed' },
    });
    expect(ensureLocalProxy).toHaveBeenCalledWith(connection);
    expect(inspectWorkflowRuntime).toHaveBeenCalledWith(connection, undefined);
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: 'execution.validateWorkflowCandidate',
        payload: expect.objectContaining({
          candidateId,
          projectId,
          runtimeSnapshot: expect.objectContaining({
            dryRunError: null,
            dryRunPassed: true,
          }),
        }),
      }),
    );
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        '1': expect.objectContaining({
          inputs: expect.objectContaining({
            text: 'A red cup on a white table, natural light',
          }),
        }),
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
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
  availableModels: [],
  availableNodeTypes: ['CLIPTextEncode', 'SaveImage'],
  checkedAt: now,
  dryRunError: null,
  dryRunPassed: false,
  runtimeVersion: '0.33.1',
};
const workflowArtifactId = 'a91d08f8-3dc7-4d91-9fd6-7c68be2ffb67';
const workflowHash = 'a'.repeat(64);
const workflowGraph = {
  '1': { class_type: 'CLIPTextEncode', inputs: { text: '旧提示词' } },
  '2': { class_type: 'SaveImage', inputs: { images: ['1', 0] } },
};
const candidate = {
  candidateId,
  createdAt: now,
  createdBy: 'user' as const,
  graphSummary: {
    apiGraphSha256: workflowHash,
    authorGraphSha256: workflowHash,
    maximumDepth: 2,
    nodeCount: 2,
    nodeTypes: ['CLIPTextEncode', 'SaveImage'],
  },
  manifest: {
    apiWorkflowArtifact: { artifactId: workflowArtifactId, expectedSha256: workflowHash },
    authorWorkflowArtifact: { artifactId: workflowArtifactId, expectedSha256: workflowHash },
    capability: {
      cancellation: 'reliable' as const,
      controlCapabilities: [],
      maximumHeightPixels: 2048,
      maximumReferenceCount: 0,
      maximumWidthPixels: 2048,
      privacyModes: ['local_only' as const],
      scopes: ['single_shot' as const],
      targetMedia: ['still_image' as const],
    },
    compatibility: {
      adapterContractVersion: 1 as const,
      maximumRuntimeVersion: null,
      minimumRuntimeVersion: '0.3.0',
      runtimeKind: 'comfyui' as const,
    },
    dependencies: [
      {
        dependencyId: '086df966-ab78-4e8f-97cb-04edc0a4a67d',
        kind: 'core_node' as const,
        license: '由当前 ComfyUI 环境提供',
        nodeTypes: ['CLIPTextEncode', 'SaveImage'],
        packageName: 'ComfyUI 运行时节点',
        registryId: null,
        sha256: workflowHash,
        version: '当前运行时',
      },
    ],
    displayName: '图片试跑工作流',
    inputSlots: [
      {
        inputName: 'text',
        nodeId: '1',
        required: true,
        runtimeSource: { kind: 'positive_prompt' as const },
        slotId: 'positive_prompt' as const,
        valueType: 'text' as const,
      },
    ],
    knownLimitations: [],
    outputSlots: [
      {
        candidateEligible: true,
        mediaType: 'image/png' as const,
        nodeId: '2',
        outputIndex: 0,
        quantityMaximum: 1,
        slotId: 'primary_image' as const,
      },
    ],
    permissions: {
      customEndpoint: false,
      externalApi: false,
      networkAccess: false,
      projectFileRead: false,
      projectFileWrite: true,
    },
    reproducibility: 'configuration_replayable' as const,
    schemaVersion: 2 as const,
  },
  projectId,
  reason: '测试真实试跑。',
  staticFindings: [],
  status: 'imported' as const,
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
