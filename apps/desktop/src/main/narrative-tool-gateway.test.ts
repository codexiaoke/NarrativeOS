import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  ARTIFACT_LIST_OPERATION,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
  NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION,
  PROJECT_OPEN_OPERATION,
  PROTOCOL_VERSION,
  STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  type NarrativeOverview,
  type ProjectDetails,
  type StoryDevelopmentWorkflow,
  type StoryFinalizationWorkspace,
  type StoryValidationReportVersion,
  type TextModelSettings,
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
const PLOT_PLAN_VERSION_ID = 'f21950f1-c9b3-4a2e-a414-895e24463666';
const VALIDATION_REPORT_ID = '66553115-5d29-4e9d-aa69-c02f0c9de4af';
const VALIDATION_REPORT_VERSION_ID = 'a96c6949-cf93-4f07-809c-bf6df42fc7bb';
const SCRIPT_HANDOFF_ID = 'ce29ea2e-e5ec-42e6-8bf9-66581664c98a';
const SCRIPT_HANDOFF_VERSION_ID = '1956cb42-2cb7-47f4-85b7-14b5d91ac330';
const CREATIVE_BRIEF_RUN_ID = '2cc37f60-971b-4e8c-883d-5923068d633a';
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
  it('exposes exactly one schema-bound output tool for an isolated Agent capability', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交创作候选。',
      label: '创作候选',
      name: 'submit_candidate',
      parameters: {
        additionalProperties: false,
        properties: { title: { type: 'string' } },
        required: ['title'],
        type: 'object',
      },
    });
    const client = await connect(binding);

    const catalog = await client.listTools();
    expect(catalog.tools).toHaveLength(1);
    expect(catalog.tools[0]).toMatchObject({
      inputSchema: expect.objectContaining({ required: ['title'], type: 'object' }),
      name: 'submit_candidate',
      title: '创作候选',
    });
    const accepted = await client.callTool({
      arguments: { title: '雨夜站台' },
      name: 'submit_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(accepted.structuredContent).toEqual({ title: '雨夜站台' });
    expect(binding.readAgentOutput?.()).toEqual({ title: '雨夜站台' });
    const duplicate = await client.callTool({
      arguments: { title: '不应覆盖首次提交' },
      name: 'submit_candidate',
    });
    expect(duplicate.isError).toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({ title: '雨夜站台' });
    const denied = await client.callTool({ arguments: {}, name: 'project.get_overview' });
    expect(denied.isError).toBe(true);
  });

  it('serves the bound project characters through the official MCP transport', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);

    const catalog = await client.listTools();
    expect(catalog.tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'narrative.get_entity',
        'narrative.list_characters',
        'narrative.search',
        'plot.get_plan',
        'project.get_overview',
        'project.list_sources',
        'script.get_episode',
        'script.get_scene',
        'workflow.confirm_current_stage',
        'workflow.get_status',
        'workflow.prepare_script_handoff',
        'workflow.start_current_stage',
        'workflow.validate_story',
      ].toSorted(),
    );
    expect(JSON.stringify(catalog.tools.map((tool) => tool.inputSchema))).not.toContain(
      'projectId',
    );
    expect(JSON.stringify(catalog.tools.map((tool) => tool.inputSchema))).not.toMatch(
      /storyBaselineId|plotPlanVersionId|validationReportVersionId/u,
    );

    const result = await client.callTool({ arguments: {}, name: 'narrative.list_characters' });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      initialized: true,
      items: [
        {
          aliases: ['阿舟'],
          appearance: {
            everydayStyle: '常穿褪色海员夹克和旧皮靴。',
            hairAndMakeup: '短发被海风吹乱，眼下保留疲惫感。',
            identityMarkers: ['父亲留下的银色指南针'],
            stablePhysicalTraits: ['左眉有一道旧伤'],
            stateCount: 1,
          },
          description: '寻找失落记忆的航海家。',
          name: '林舟',
          speechStyle: '句子短，回避直说自己的恐惧。',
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
    expect(
      request.mock.calls.map(([input]) => requestWorldOrdinal(input)).filter(isNumber),
    ).toEqual([2_147_483_647]);
  });

  it('searches entities and loads details without accepting a project argument', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const search = await client.callTool({
      arguments: { kinds: ['location'], limit: 10, query: '旧港' },
      name: 'narrative.search',
    });
    expect(search.isError).not.toBe(true);
    expect(search.structuredContent).toMatchObject({
      items: [
        {
          entityId: '83b8f769-d3f7-48fe-a627-70bb87ea49b2',
          kind: 'location',
          name: '旧港',
        },
      ],
      total: 1,
    });

    const entity = await client.callTool({
      arguments: { entityId: '735a49c2-fd8a-4648-b73d-5ce119086d95' },
      name: 'narrative.get_entity',
    });
    expect(entity.isError).not.toBe(true);
    expect(entity.structuredContent).toMatchObject({
      entity: { kind: 'character', name: '林舟' },
      projectName: '星海计划',
    });
    expect(
      request.mock.calls.flatMap(([input]) =>
        input.operation === NARRATIVE_GET_WORLD_STATE_OPERATION ? [requestProjectId(input)] : [],
      ),
    ).toEqual([PROJECT_ID, PROJECT_ID]);
  });

  it('rejects malformed tool arguments before querying the Kernel', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { limit: 51, projectId: 'forged', query: '港口' },
      name: 'narrative.search',
    });

    expect(result.isError).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('composes a bounded overview and workflow status from Kernel queries', async () => {
    const gateway = await startGateway(kernelRequest());
    const client = await connect(gateway.issue(PROJECT_ID));

    const overview = await client.callTool({ arguments: {}, name: 'project.get_overview' });
    expect(overview.isError).not.toBe(true);
    expect(overview.structuredContent).toMatchObject({
      content: {
        entities: 2,
        entityKinds: { characters: 1, locations: 1 },
        events: 0,
        plotEpisodes: 0,
        scriptVersions: 0,
      },
      narrative: { title: '逆风之海' },
      workflow: { activeStageId: 'creative_brief', progress: { completed: 0, total: 8 } },
    });

    const workflowResult = await client.callTool({
      arguments: {},
      name: 'workflow.get_status',
    });
    expect(workflowResult.structuredContent).toMatchObject({
      workflow: { activeStageLabel: '创作设定', status: 'active' },
    });
  });

  it('initializes an empty story and starts the current stage with the selected DSH model', async () => {
    const request = kernelRequest('cloud-allowed', null);
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'deepseek-v4-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'max',
      }),
    );

    const result = await client.callTool({
      arguments: { instruction: '把这个雨夜车站片段发展成一部悬疑短剧。' },
      name: 'workflow.start_current_stage',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      reviewState: 'pending_user_confirmation',
      runId: CREATIVE_BRIEF_RUN_ID,
      stageId: 'creative_brief',
      status: 'started',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      instruction: '把这个雨夜车站片段发展成一部悬疑短剧。',
      provider: { modelId: 'deepseek-v4-pro', providerId: 'deepseek' },
    });
  });

  it('confirms the current version and enters the next step from an ordinary user decision', async () => {
    const request = confirmStageRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { reason: '这些场景已经能把姐妹重逢的前因后果讲清楚了，继续检查整个故事。' },
      name: 'workflow.confirm_current_stage',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      confirmed: '场景规划',
      next: '故事检查',
      status: 'advanced',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
      NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
    ]);
    const completion = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION);
    expect(completion?.payload).toMatchObject({
      reason: '这些场景已经能把姐妹重逢的前因后果讲清楚了，继续检查整个故事。',
      stageId: 'scene_planning',
    });
  });

  it('checks the locked story inputs and returns bounded repair advice for a natural request', async () => {
    const request = validationRequest(blockedValidationReport);
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { reason: '故事差不多了，帮我看看人物动机和前后因果有没有硬伤。' },
      name: 'workflow.validate_story',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      findings: [
        {
          repair: '回到场景规划，补齐顾鸣发现旧船票后的行动节拍。',
          repairArea: '场景规划',
          severity: '必须修复',
        },
      ],
      hardIssueCount: 1,
      status: 'blocked',
    });
    const validation = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_RUN_STORY_VALIDATION_OPERATION);
    expect(validation?.payload).toMatchObject({
      expectedPlotPlanVersionId: PLOT_PLAN_VERSION_ID,
      expectedStoryBaselineId: STORY_BASELINE_ID,
      reason: '故事差不多了，帮我看看人物动机和前后因果有没有硬伤。',
    });
  });

  it('locks a passing story for screenplay after an explicit user handoff request', async () => {
    const request = scriptHandoffRequest(false);
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { reason: '检查结果我接受，把现在这个版本交给剧本，接着写每一集。' },
      name: 'workflow.prepare_script_handoff',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      message: expect.stringContaining('剧本可以从这个版本继续创作'),
      progress: { completed: 8, stale: 0, total: 8 },
      status: 'ready',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
      NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
      NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
    ]);
    const handoff = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION);
    expect(handoff?.payload).toMatchObject({
      expectedPlotPlanVersionId: PLOT_PLAN_VERSION_ID,
      expectedStoryBaselineId: STORY_BASELINE_ID,
      reason: '检查结果我接受，把现在这个版本交给剧本，接着写每一集。',
      validationReportVersionId: VALIDATION_REPORT_VERSION_ID,
    });
  });

  it('treats a repeated handoff request as already ready without another write', async () => {
    const request = scriptHandoffRequest(true);
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { reason: '继续从已经确认的版本写剧本。' },
      name: 'workflow.prepare_script_handoff',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ status: 'already_ready' });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
    ]);
  });

  it('locks the selected non-DeepSeek Profile endpoint and credential into the Agent run', async () => {
    const request = kernelRequest('cloud-allowed', null);
    const modelSettings: TextModelSettings = {
      profiles: [
        {
          authentication: {
            credentialRef: 'nos.credential.ai-provider.openai-main',
            kind: 'api-key',
          },
          baseUrl: 'https://api.openai.com/v1',
          catalogProviderId: 'openai',
          displayName: 'OpenAI',
          id: 'openai-main',
          maxImageBytes: 20 * 1_024 * 1_024,
          models: [
            {
              contextWindow: 400_000,
              description: 'OpenAI model',
              id: 'gpt-test',
              input: ['text'],
              maxOutputTokens: 128_000,
              name: 'GPT Test',
              reasoningEfforts: ['off', 'high'],
            },
          ],
          protocol: 'dsh-catalog',
          requestTimeoutMs: 120_000,
          source: 'dsh-catalog',
        },
      ],
      revision: 2,
      selection: {
        modelId: 'gpt-test',
        providerId: 'openai-main',
        reasoningEffort: 'high',
      },
      updatedAt: NOW,
    };
    const gateway = await startGateway(request, { get: async () => modelSettings });
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'gpt-test',
        provider: 'openai-main',
        reasoningEffort: 'high',
      }),
    );

    const result = await client.callTool({
      arguments: { instruction: '生成一个待确认的故事核心候选。' },
      name: 'workflow.start_current_stage',
    });

    expect(result.isError).not.toBe(true);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      provider: {
        baseUrl: 'https://api.openai.com/v1',
        credentialRef: 'nos.credential.ai-provider.openai-main',
        modelId: 'gpt-test',
        providerId: 'deepseek',
      },
    });
  });

  it('returns explicit empty plot, script and source states', async () => {
    const gateway = await startGateway(kernelRequest());
    const client = await connect(gateway.issue(PROJECT_ID));

    const plot = await client.callTool({ arguments: {}, name: 'plot.get_plan' });
    expect(plot.structuredContent).toMatchObject({ state: 'plot_not_initialized' });

    const script = await client.callTool({
      arguments: { episodeNumber: 1 },
      name: 'script.get_episode',
    });
    expect(script.isError).toBe(true);
    expect(toolText(script)).toContain('EPISODE_NOT_FOUND');

    const sources = await client.callTool({ arguments: {}, name: 'project.list_sources' });
    expect(sources.structuredContent).toMatchObject({
      artifacts: [],
      documents: [],
      returnedArtifacts: 0,
      totalDocuments: 0,
    });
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
  modelConfigurationProvider?: { get(): Promise<TextModelSettings> },
): Promise<NarrativeToolGateway> {
  const gateway = new NarrativeToolGateway(
    { request } as unknown as KernelClient,
    logger,
    modelConfigurationProvider,
  );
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

function requestProjectId(request: InternalKernelRequest): string | null {
  const payload: unknown = request.payload;
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'projectId' in payload &&
    typeof payload.projectId === 'string'
  ) {
    return payload.projectId;
  }
  return null;
}

function requestWorldOrdinal(request: InternalKernelRequest): number | null {
  const payload: unknown = request.payload;
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'worldOrdinal' in payload &&
    typeof payload.worldOrdinal === 'number'
  ) {
    return payload.worldOrdinal;
  }
  return null;
}

function isNumber(value: number | null): value is number {
  return value !== null;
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
    if (request.operation === NARRATIVE_GET_PLOT_PLAN_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { currentVersion: null, projectId: PROJECT_ID, state: 'not_initialized' },
      };
    }
    if (request.operation === NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { items: [], projectId: PROJECT_ID, state: 'empty' },
      };
    }
    if (request.operation === NARRATIVE_GET_STORY_WORKFLOW_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: storyWorkflow,
      };
    }
    if (request.operation === NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          contractVersion: 1,
          message: '受限创作子 Agent 已启动。',
          reviewState: 'pending_user_confirmation',
          runId: CREATIVE_BRIEF_RUN_ID,
          stageId: 'creative_brief',
          status: 'started',
        },
      };
    }
    if (request.operation === ARTIFACT_LIST_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { items: [] },
      };
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function confirmStageRequest() {
  const before = workflowAt('scene_planning', 5, 10);
  const completed = workflowAt('scene_planning', 6, 11);
  const activated = workflowAt('validation', 6, 12);
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PROJECT_OPEN_OPERATION)
      return projectOpenSuccess(request, 'cloud-allowed');
    if (request.operation === NARRATIVE_GET_OVERVIEW_OPERATION) return overviewSuccess(request);
    if (request.operation === NARRATIVE_GET_STORY_WORKFLOW_OPERATION)
      return workflowSuccess(request, before);
    if (request.operation === NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION)
      return workflowSuccess(request, completed);
    if (request.operation === NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION)
      return workflowSuccess(request, activated);
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function validationRequest(report: StoryValidationReportVersion) {
  const workflow = workflowAt('validation', 6, 12);
  let workflowReads = 0;
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PROJECT_OPEN_OPERATION)
      return projectOpenSuccess(request, 'cloud-allowed');
    if (request.operation === NARRATIVE_GET_OVERVIEW_OPERATION) return overviewSuccess(request);
    if (request.operation === NARRATIVE_GET_STORY_WORKFLOW_OPERATION) {
      workflowReads += 1;
      return workflowSuccess(request, workflow);
    }
    if (request.operation === NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION) {
      return finalizationSuccess(request, {
        currentHandoff: null,
        currentReport: null,
        handoffIsCurrent: false,
        projectId: PROJECT_ID,
        reportIsCurrent: false,
      });
    }
    if (request.operation === NARRATIVE_RUN_STORY_VALIDATION_OPERATION) {
      expect(workflowReads).toBe(2);
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: report,
      };
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function scriptHandoffRequest(alreadyReady: boolean) {
  const workflow = workflowAt('script_handoff', alreadyReady ? 8 : 7, 14);
  const completed = workflowAt('script_handoff', 8, 15);
  const workspace: StoryFinalizationWorkspace = {
    currentHandoff: alreadyReady ? scriptHandoff : null,
    currentReport: passingValidationReport,
    handoffIsCurrent: alreadyReady,
    projectId: PROJECT_ID,
    reportIsCurrent: true,
  };
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PROJECT_OPEN_OPERATION)
      return projectOpenSuccess(request, 'cloud-allowed');
    if (request.operation === NARRATIVE_GET_OVERVIEW_OPERATION) return overviewSuccess(request);
    if (request.operation === NARRATIVE_GET_STORY_WORKFLOW_OPERATION)
      return workflowSuccess(request, workflow);
    if (request.operation === NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION)
      return finalizationSuccess(request, workspace);
    if (request.operation === NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: scriptHandoff,
      };
    }
    if (request.operation === NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION)
      return workflowSuccess(request, completed);
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function projectOpenSuccess(
  request: InternalKernelRequest,
  privacy: 'cloud-allowed' | 'local-only',
): InternalKernelResponse {
  if (request.operation !== PROJECT_OPEN_OPERATION) throw new Error('Expected project open.');
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: projectDetails(privacy),
  };
}

function overviewSuccess(request: InternalKernelRequest): InternalKernelResponse {
  if (request.operation !== NARRATIVE_GET_OVERVIEW_OPERATION)
    throw new Error('Expected narrative overview.');
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: narrativeOverview,
  };
}

function workflowSuccess(
  request: InternalKernelRequest,
  workflow: StoryDevelopmentWorkflow,
): InternalKernelResponse {
  if (
    request.operation !== NARRATIVE_GET_STORY_WORKFLOW_OPERATION &&
    request.operation !== NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION &&
    request.operation !== NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION
  ) {
    throw new Error('Expected story workflow operation.');
  }
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: workflow,
  };
}

function finalizationSuccess(
  request: InternalKernelRequest,
  workspace: StoryFinalizationWorkspace,
): InternalKernelResponse {
  if (request.operation !== NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION)
    throw new Error('Expected finalization workspace.');
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: workspace,
  };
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

const workflowStageIds: readonly StoryDevelopmentWorkflow['activeStageId'][] = [
  'creative_brief',
  'story_core',
  'world_building',
  'storyline',
  'plot_structure',
  'scene_planning',
  'validation',
  'script_handoff',
];

const storyWorkflow: StoryDevelopmentWorkflow = {
  activeStageId: 'creative_brief',
  definitionReleaseId: STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  progress: { completed: 0, stale: 0, total: 8 },
  projectId: PROJECT_ID,
  stages: workflowStageIds.map((stageId, index) => ({
    completion: null,
    description: `创作阶段 ${String(index + 1)}`,
    isActive: index === 0,
    label: index === 0 ? '创作设定' : `阶段 ${String(index + 1)}`,
    readiness: index === 0 ? 'ready' : 'blocked',
    requirements: [],
    stageId,
    staleReason: null,
  })),
  status: 'active',
  updatedAt: null,
  version: 0,
  workflowRunId: null,
};

const blockedValidationReport: StoryValidationReportVersion = {
  contentHash: 'a'.repeat(64),
  createdAt: NOW,
  findings: [
    {
      code: 'PLOT_MISSING_BEATS',
      message: '顾鸣发现旧船票后没有行动节拍，人物动机无法落到场面里。',
      ownerId: PLOT_PLAN_VERSION_ID,
      ownerKind: 'plot_plan',
      remediation: {
        instruction: '回到场景规划，补齐顾鸣发现旧船票后的行动节拍。',
        stageId: 'scene_planning',
      },
      severity: 'hard',
    },
  ],
  ontologyReleaseId: 'core:narrative:v1',
  plotPlanVersionId: PLOT_PLAN_VERSION_ID,
  projectId: PROJECT_ID,
  reason: '检查人物动机和前后因果。',
  status: 'blocked',
  storyBaselineId: STORY_BASELINE_ID,
  targetCanonScopeId: CANON_SCOPE_ID,
  validationReportId: VALIDATION_REPORT_ID,
  validationReportVersionId: VALIDATION_REPORT_VERSION_ID,
  version: 1,
};

const passingValidationReport: StoryValidationReportVersion = {
  ...blockedValidationReport,
  contentHash: 'b'.repeat(64),
  findings: [],
  reason: '检查通过，准备进入剧本。',
  status: 'passing',
};

const scriptHandoff: NonNullable<StoryFinalizationWorkspace['currentHandoff']> = {
  contentHash: 'c'.repeat(64),
  createdAt: NOW,
  ontologyReleaseId: 'core:narrative:v1',
  plotPlanVersionId: PLOT_PLAN_VERSION_ID,
  projectId: PROJECT_ID,
  reason: '把当前版本交给剧本继续创作。',
  scriptHandoffId: SCRIPT_HANDOFF_ID,
  scriptHandoffVersionId: SCRIPT_HANDOFF_VERSION_ID,
  status: 'ready',
  storyBaselineId: STORY_BASELINE_ID,
  targetCanonScopeId: CANON_SCOPE_ID,
  validationReportVersionId: VALIDATION_REPORT_VERSION_ID,
  version: 1,
};

function workflowAt(
  activeStageId: StoryDevelopmentWorkflow['activeStageId'],
  completedCount: number,
  version: number,
): StoryDevelopmentWorkflow {
  return {
    activeStageId,
    definitionReleaseId: STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
    progress: { completed: completedCount, stale: 0, total: 8 },
    projectId: PROJECT_ID,
    stages: workflowStageIds.map((stageId, index) => ({
      completion:
        index < completedCount
          ? {
              completedAt: NOW,
              completedBy: 'user',
              completionId: completionId(index),
              output: {
                fingerprint: index.toString(16).repeat(64),
                metrics: {
                  beats: stageId === 'scene_planning' ? 8 : 0,
                  characters: stageId === 'world_building' ? 3 : 0,
                  scenes: stageId === 'scene_planning' ? 5 : 0,
                },
                refs: refsForStage(stageId),
              },
              reason: `确认${stageLabelForTest(stageId)}。`,
              stageId,
              workflowVersion: index + 1,
            }
          : null,
      description: `${stageLabelForTest(stageId)}的创作说明。`,
      isActive: stageId === activeStageId,
      label: stageLabelForTest(stageId),
      readiness:
        index < completedCount ? 'complete' : index === completedCount ? 'ready' : 'blocked',
      requirements: [],
      stageId,
      staleReason: null,
    })),
    status: completedCount === 8 ? 'complete' : 'active',
    updatedAt: NOW,
    version,
    workflowRunId: '5527817e-5674-43c7-8c9f-fb29c4c6a861',
  };
}

function completionId(index: number): string {
  return `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
}

function refsForStage(
  stageId: StoryDevelopmentWorkflow['activeStageId'],
): NonNullable<StoryDevelopmentWorkflow['stages'][number]['completion']>['output']['refs'] {
  if (stageId === 'world_building' || stageId === 'storyline') {
    return [{ kind: 'story_baseline', refId: STORY_BASELINE_ID }];
  }
  if (stageId === 'plot_structure' || stageId === 'scene_planning') {
    return [{ kind: 'plot_plan_version', refId: PLOT_PLAN_VERSION_ID }];
  }
  if (stageId === 'validation') {
    return [
      { kind: 'validation_report_version', refId: VALIDATION_REPORT_VERSION_ID },
      { kind: 'story_baseline', refId: STORY_BASELINE_ID },
      { kind: 'plot_plan_version', refId: PLOT_PLAN_VERSION_ID },
    ];
  }
  if (stageId === 'script_handoff') {
    return [
      { kind: 'script_handoff_version', refId: SCRIPT_HANDOFF_VERSION_ID },
      { kind: 'story_baseline', refId: STORY_BASELINE_ID },
      { kind: 'plot_plan_version', refId: PLOT_PLAN_VERSION_ID },
    ];
  }
  return [];
}

function stageLabelForTest(stageId: StoryDevelopmentWorkflow['activeStageId']): string {
  return {
    creative_brief: '创作设定',
    plot_structure: '剧情结构',
    scene_planning: '场景规划',
    script_handoff: '剧本交接',
    storyline: '故事线',
    story_core: '故事核心',
    validation: '故事检查',
    world_building: '人物与世界',
  }[stageId];
}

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
      narrativeProfile: {
        appearance: {
          everydayStyle: '常穿褪色海员夹克和旧皮靴。',
          hairAndMakeup: '短发被海风吹乱，眼下保留疲惫感。',
          identityMarkers: ['父亲留下的银色指南针'],
          stablePhysicalTraits: ['左眉有一道旧伤'],
          states: [
            {
              continuityRequirements: ['夹克右袖始终保持撕裂'],
              description: '暴雨后全身湿透，右袖被铁钉划破。',
              forbiddenElements: ['伤口不能出现在左臂'],
              label: '风暴受伤',
              stateKey: 'storm_injured',
              trigger: '林舟在灯塔外墙攀爬时被铁钉划伤。',
            },
          ],
        },
        arcDirection: '从独自寻找真相转为接受同伴共同作证。',
        centralConflict: '越接近真相，越可能失去仅存的归属。',
        externalGoal: '查明父亲失踪和幽灵船之间的关系。',
        internalNeed: '承认自己无法独自承担所有责任。',
        personalityTraits: ['克制', '固执'],
        profileKind: 'character',
        secrets: ['他曾在事故当夜见过父亲'],
        speechStyle: '句子短，回避直说自己的恐惧。',
        storyFunction: '追查旧事故并迫使港口共同作证的主角。',
      },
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
