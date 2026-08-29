import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  PROJECT_OPEN_OPERATION,
  PROTOCOL_VERSION,
  type NarrativeOverview,
  type ProjectDetails,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import type {
  InternalKernelRequest,
  InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NarrativeToolGateway, type ProjectToolBinding } from './narrative-tool-gateway';

const PROJECT_ID = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const CANON_SCOPE_ID = '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f';
const STORY_BASELINE_ID = '5e513641-4cca-4e5b-baba-865908046714';
const STORY_DESIGN_VERSION_ID = '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d';
const MAIN_BRANCH_ID = '2bfd24c9-7ef8-4865-9a25-41959c614077';
const MAIN_REALITY_FRAME_ID = '087312ae-50cb-4a91-b9a4-cfa6f60e15a4';
const NOW = '2026-08-29T06:00:00.000Z';

const logger: Logger = {
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
};

const openClients: Client[] = [];
const openGateways: NarrativeToolGateway[] = [];

afterEach(async () => {
  await Promise.all(openClients.splice(0).map(async (client) => client.close()));
  await Promise.all(openGateways.splice(0).map(async (gateway) => gateway.close()));
  vi.clearAllMocks();
});

describe('NarrativeToolGateway', () => {
  it('serves the bound project characters through the official MCP transport', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);

    const catalog = await client.listTools();
    expect(catalog.tools.map((tool) => tool.name)).toContain('narrative.list_characters');

    const result = await client.callTool({ arguments: {}, name: 'narrative.list_characters' });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      initialized: true,
      items: [
        {
          aliases: ['阿舟'],
          description: '寻找失落记忆的航海家。',
          name: '林舟',
        },
      ],
      narrativeTitle: '逆风之海',
      projectName: '星海计划',
      total: 1,
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      NARRATIVE_GET_WORLD_STATE_OPERATION,
    ]);
  });

  it('rejects requests without the session capability', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID);

    const response = await fetch(binding.url, { method: 'POST' });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'INVALID_CAPABILITY' });
  });

  it('does not expose unbound or local-only project data to a cloud runtime', async () => {
    const request = kernelRequest('local-only');
    const gateway = await startGateway(request);

    const unboundResult = await callCharacters(gateway.issue(null));
    expect(unboundResult.isError).toBe(true);
    expect('structuredContent' in unboundResult).toBe(false);
    expect(toolText(unboundResult)).toContain('PROJECT_REQUIRED');

    const localOnlyResult = await callCharacters(gateway.issue(PROJECT_ID));
    expect(localOnlyResult.isError).toBe(true);
    expect(toolText(localOnlyResult)).toContain('PROJECT_DATA_CLOUD_RESTRICTED');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('returns an explicit empty result when the project narrative is not initialized', async () => {
    const gateway = await startGateway(kernelRequest('cloud-allowed', null));

    const result = await callCharacters(gateway.issue(PROJECT_ID));

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      initialized: false,
      items: [],
      narrativeTitle: null,
      projectName: '星海计划',
      total: 0,
    });
  });

  it('returns the stable Kernel error without querying later narrative operations', async () => {
    const request = missingProjectRequest();
    const gateway = await startGateway(request);

    const result = await callCharacters(gateway.issue(PROJECT_ID));

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('NOT_FOUND');
    expect(request).toHaveBeenCalledOnce();
  });
});

async function startGateway(
  request: ReturnType<typeof kernelRequest>,
): Promise<NarrativeToolGateway> {
  const gateway = new NarrativeToolGateway({ request } as unknown as KernelClient, logger);
  await gateway.start();
  openGateways.push(gateway);
  return gateway;
}

async function connect(binding: ProjectToolBinding): Promise<Client> {
  const client = new Client({ name: 'narrativeos-gateway-test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(binding.url), {
      requestInit: { headers: { Authorization: binding.authorization } },
    }) as Transport,
  );
  openClients.push(client);
  return client;
}

async function callCharacters(binding: ProjectToolBinding) {
  const client = await connect(binding);
  return client.callTool({ arguments: {}, name: 'narrative.list_characters' });
}

function toolText(result: Awaited<ReturnType<Client['callTool']>>): string {
  if (!Array.isArray(result.content)) return '';
  const first = result.content[0];
  if (typeof first !== 'object' || first === null || !('type' in first) || !('text' in first)) {
    return '';
  }
  return first.type === 'text' && typeof first.text === 'string' ? first.text : '';
}

function kernelRequest(
  privacy: 'cloud-allowed' | 'local-only' = 'cloud-allowed',
  overview: NarrativeOverview | null = narrativeOverview,
) {
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PROJECT_OPEN_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: projectDetails(privacy),
      };
    }
    if (request.operation === NARRATIVE_GET_OVERVIEW_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: overview,
      };
    }
    if (request.operation === NARRATIVE_GET_WORLD_STATE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: worldState,
      };
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function missingProjectRequest() {
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => ({
    error: {
      code: 'NOT_FOUND',
      message: 'Project not found.',
      retryable: false,
      traceId: '68e7e450-eed5-4c17-a8b4-fbd78840fc29',
    },
    ok: false,
    operation: PROJECT_OPEN_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
  }));
}

function projectDetails(privacy: 'cloud-allowed' | 'local-only'): ProjectDetails {
  return {
    createdAt: NOW,
    creationSource: 'blank',
    deliveryClassification: {
      aspectRatio: '16:9',
      contentFormTermId: 'nos.delivery.form.short_drama',
      createdAt: NOW,
      createdBy: 'user',
      deliveryClassificationVersionId: '919eb22c-63d6-4dca-a86f-fb1543f80fc8',
      language: 'zh-CN',
      primaryPlatform: 'douyin',
      privacy,
      projectId: PROJECT_ID,
      provenance: 'user-confirmed',
      quality: 'standard',
      reason: '测试项目数据出站策略。',
      reviewStatus: 'accepted',
      rights: 'original',
      structure: { kind: 'series', targetEpisodeCount: 8, targetEpisodeDurationSeconds: 120 },
      version: 1,
      vocabularyReleaseId: 'nos.core.creative:v1',
    },
    formatVersion: 1,
    name: '星海计划',
    projectId: PROJECT_ID,
    status: 'active',
  };
}

const narrativeOverview: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: CANON_SCOPE_ID,
    createdAt: NOW,
    mainBranchId: MAIN_BRANCH_ID,
    mainRealityFrameId: MAIN_REALITY_FRAME_ID,
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: STORY_BASELINE_ID,
    storyDesignVersionId: STORY_DESIGN_VERSION_ID,
    version: 1,
  },
  currentStoryDesign: {
    createdAt: NOW,
    createdBy: 'user',
    logline: '失忆的航海家寻找真相。',
    storyCore: null,
    storyDesignVersionId: STORY_DESIGN_VERSION_ID,
    themeDirection: null,
    title: '逆风之海',
    version: 1,
  },
  initializedAt: NOW,
  mode: 'original',
  narrativeProjectId: 'f14806ad-f17d-4384-ae18-312a6b537aa3',
  projectId: PROJECT_ID,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: { canonScopeId: CANON_SCOPE_ID, kind: 'target', label: '目标正典' },
};

const worldState: WorldStateSnapshot = {
  assertions: [],
  baseline: {
    canonScopeId: CANON_SCOPE_ID,
    createdAt: NOW,
    factChangeSetId: null,
    mainBranchId: MAIN_BRANCH_ID,
    mainRealityFrameId: MAIN_REALITY_FRAME_ID,
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: null,
    storyBaselineId: STORY_BASELINE_ID,
    storyDesignVersionId: STORY_DESIGN_VERSION_ID,
    version: 1,
  },
  conflicts: [],
  cursor: {
    branchId: MAIN_BRANCH_ID,
    canonScopeId: CANON_SCOPE_ID,
    projectId: PROJECT_ID,
    realityFrameId: MAIN_REALITY_FRAME_ID,
    reviewScope: 'accepted',
    storyBaselineId: STORY_BASELINE_ID,
    worldOrdinal: 0,
  },
  entities: [
    {
      aliases: ['阿舟'],
      canonScopeId: CANON_SCOPE_ID,
      createdAt: NOW,
      createdBy: 'user',
      description: '寻找失落记忆的航海家。',
      displayName: '林舟',
      entityTypeId: 'nos.core.character',
      narrativeProfile: null,
      storyEntityId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
      storyEntityVersionId: '631357c8-3a45-435a-8752-f49897d44021',
      version: 1,
    },
    {
      aliases: [],
      canonScopeId: CANON_SCOPE_ID,
      createdAt: NOW,
      createdBy: 'user',
      description: '故事发生的港口。',
      displayName: '旧港',
      entityTypeId: 'nos.core.location',
      narrativeProfile: null,
      storyEntityId: '83b8f769-d3f7-48fe-a627-70bb87ea49b2',
      storyEntityVersionId: 'cbe907de-d3c1-4a48-9665-47df0c978974',
      version: 1,
    },
  ],
  events: [],
  inverseRelations: [],
};
