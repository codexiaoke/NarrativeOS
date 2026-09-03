import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  ARTIFACT_LIST_OPERATION,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
  NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
  NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION,
  PROJECT_OPEN_OPERATION,
  PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_START_AUTONOMOUS_CREATION_OPERATION,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
  PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
  PROTOCOL_VERSION,
  plotStructureStageProposalSchema,
  STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
  STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
  STORY_KNOWLEDGE_INITIALIZE_OPERATION,
  CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
  storyKnowledgeCommitChangeSetRequestSchema,
  storyKnowledgeGetSnapshotRequestSchema,
  type NarrativeOverview,
  type AutonomousProjectCreationRun,
  type PlotPlanVersion,
  type ProjectDetails,
  type SceneDirectingAgentWorkspace,
  type SceneShotAgentWorkspace,
  type ContinuityEvaluationReport,
  type StoryboardPanelAgentWorkspace,
  type ScreenplayAgentWorkspace,
  type StoryDevelopmentWorkflow,
  type StoryFinalizationWorkspace,
  type StoryValidationReportVersion,
  type TextModelSettings,
  type StructuredScriptDraft,
  type StructuredScriptVersion,
  type WorldStateSnapshot,
  mainAgentCharacterDesignContentSchema,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  InternalKernelRequest,
  InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { NarrativeToolGateway, type ProjectToolBinding } from './narrative-tool-gateway';
import { createEditableScreenplayEpisode } from './project-main-agent-screenplay-context';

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
const AUTONOMOUS_PROJECT_RUN_ID = '102f4e65-ff35-4f51-a2ee-47f974b52326';
const AUTONOMOUS_SCENE_RUN_ID = '5d60e2c4-4fcf-4621-aec4-11928d518771';
const EPISODE_CONTRACT_ID = '45540d50-dc6e-48ba-936c-08137626cc9b';
const SECOND_EPISODE_CONTRACT_ID = 'f2de6164-2ee2-4ec8-8e2d-8aa06a4b56b3';
const NARRATIVE_REALIZATION_ID = '1783f972-92c8-4d7c-80b8-3df8e9a514b1';
const SCRIPT_VERSION_ID = 'ad51f30b-5015-4e51-90a4-432177d6fca5';
const SCREENPLAY_RUN_ID = '39533434-0663-49e4-acfa-14917b570f2f';
const SCREENPLAY_CANDIDATE_ID = '70466a95-9056-4696-bea3-7ad3fbe59bd8';
const SCREENPLAY_CONTEXT_ID = '609cfc60-0e45-48fa-a9e1-10034efbcdb1';
const SCREENPLAY_BATCH_ID = 'b5c1173e-e780-45bf-af21-c5aafaf8fd9e';
const SCREENPLAY_ENTRY_ID = '9b17de93-5006-4dbb-9373-d59501fd84ba';
const SCRIPT_SCENE_ID = 'ebfa15ad-f3db-4889-b322-f48b5195e9a1';
const SCENE_CONTRACT_ID = 'ad00c995-6697-4942-a4b0-7ecafdb5b8e6';
const SCRIPT_BEAT_ID = '239941c7-d74a-493b-abf0-9fdadd4aefc8';
const BEAT_CONTRACT_ID = '38906266-284a-44bc-baf3-80c33c22fe28';
const SCRIPT_ACTION_ID = 'b4efaf9c-a163-497e-98be-dce20eb85a2c';
const DIALOGUE_LINE_ID = '7b8a50e3-8d91-45e2-848a-74792b34f88b';
const PERFORMANCE_BEAT_ID = '570e94da-527f-4d80-a065-2a675614630a';
const SCRIPT_CHANGE_SET_ID = 'f63a91fd-1f96-49cf-99d4-9aa19ee47080';
const PLOT_PLAN_ID = '4bf61f3f-bbfc-43e8-b7e8-b07f3a1d1621';
const PLOT_CHANGE_SET_ID = '51f8f405-aea0-4c3b-9040-5dd831ce3ffd';
const PLOT_THREAD_ID = '62ef0b7e-c36e-49f9-935d-c49fb51e973c';
const DRAMATIC_OBLIGATION_ID = '68c71ca2-d62f-4db0-8f0a-a172f5155423';
const CLIMAX_CONTRACT_ID = '707e2357-70f2-44a5-8a58-87f7aa5f8637';
const NOW = '2026-08-29T06:00:00.000Z';
const KNOWLEDGE_ROOT_REVISION_ID = '547aa50c-6bd7-4ce4-bfa5-d08e867e6ad0';
const KNOWLEDGE_SECOND_REVISION_ID = '454b7598-e54f-4958-81c8-1f88a65171d0';
const KNOWLEDGE_FATHER_ID = '89158d43-4cc4-4c1f-bca6-7fb465607574';
const KNOWLEDGE_FATHER_REVISION_ID = '8a4b1933-5d07-45dc-93c6-3d23ec1563ae';
const KNOWLEDGE_SON_ID = '7aa0b37a-55bc-4b5e-a0aa-b43ce3a53c94';
const KNOWLEDGE_SON_REVISION_ID = '65f2e820-e674-4207-80b0-37d225d4311a';
const KNOWLEDGE_RELATIONSHIP_ID = '904d56c5-bd42-48ff-9ba9-0177052e9ed2';
const KNOWLEDGE_RELATIONSHIP_REVISION_ID = 'e8ad8ac6-6a7f-41b1-b1ea-104b07e0b626';
const KNOWLEDGE_EVENT_ID = '847cf06d-3977-4895-b044-955000499f58';
const KNOWLEDGE_EVENT_REVISION_ID = '8e6fe14a-3f49-473b-92dc-65f2232f8fc6';
const KNOWLEDGE_EVIDENCE_ID = 'be0c5476-9a22-4dfd-88ab-6fc03c918fe9';
const GENERATION_HANDOFF_ID = 'de708a41-53c2-4a8f-a037-47cc2c5db3ec';
const GENERATION_HANDOFF_VERSION_ID = '9e58866f-d3bb-4f26-abf3-50dac71e6b0f';
const DELIVERY_CLASSIFICATION_VERSION_ID = '4d63a52b-8630-421b-a2da-f951cf023730';
const FORBIDDEN_USER_TEST_LANGUAGE =
  /workflow|必须调用|请调用|JSON|UUID|工具|运行验证|验收|安全边界/iu;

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
  it('reconstructs an existing formal script as save-ready main-agent content', () => {
    const result = createEditableScreenplayEpisode({
      characterBindings: [
        {
          characterKey: 'sailor',
          storyEntityId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
        },
      ],
      episodeNumber: 1,
      formalTitle: '雾灯',
      script: structuredScriptVersion,
      storylineEventKeys: ['e1a'],
    });

    expect(result).toMatchObject({
      editableContent: {
        episodeNumber: 1,
        scenes: [
          {
            elements: [
              { kind: 'action' },
              { characterKey: 'sailor', kind: 'dialogue' },
              { characterKeys: ['sailor'], duration: 'short', kind: 'performance' },
            ],
            storylineEventKey: 'e1a',
          },
        ],
      },
      formalTitle: '雾灯',
      revisionTargets: [
        {
          elements: [
            {
              currentText: '林舟推开灯塔铁门，先听见雾笛，再看见桌上的湿船票。',
              elementId: SCRIPT_ACTION_ID,
              kind: 'action',
            },
            {
              currentText: '谁把船票放在这里？',
              elementId: DIALOGUE_LINE_ID,
              kind: 'dialogue',
            },
            {
              currentText: '问完后短促地吸一口气。',
              elementId: PERFORMANCE_BEAT_ID,
              kind: 'performance',
            },
          ],
          storylineEventKey: 'e1a',
        },
      ],
      version: 1,
    });
  });

  it('compiles the complete draft 2020-12 plot structure output contract', async () => {
    const gateway = await startGateway(kernelRequest());
    const parameters = z.toJSONSchema(
      plotStructureStageProposalSchema,
    ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'];

    const binding = gateway.issueAgent({
      description: '提交剧情结构候选。',
      label: '剧情结构候选',
      name: 'submit_story_plot_stage_proposal',
      parameters,
    });

    expect(parameters.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(binding.readAgentOutput?.()).toBeUndefined();
    binding.release();
  });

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
    const invalid = await client.callTool({ arguments: {}, name: 'submit_candidate' });
    expect(invalid.isError).toBe(true);
    expect(invalid.content).toEqual([
      expect.objectContaining({ text: expect.stringContaining('OUTPUT_SCHEMA_INVALID') }),
    ]);
    expect(binding.readAgentOutput?.()).toBeUndefined();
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

  it('accepts an exact single-key output-tool envelope from compatible model providers', async () => {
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

    const mismatched = await client.callTool({
      arguments: { another_tool: { title: '不得解包' } },
      name: 'submit_candidate',
    });
    expect(mismatched.isError).toBe(true);
    expect(binding.readAgentOutput?.()).toBeUndefined();

    const accepted = await client.callTool({
      arguments: { submit_candidate: { title: '雨夜站台' } },
      name: 'submit_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(accepted.structuredContent).toEqual({ title: '雨夜站台' });
    expect(binding.readAgentOutput?.()).toEqual({ title: '雨夜站台' });
  });

  it('repairs derived scene anchors and null movement participants before capture', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交场面导演候选。',
      label: '场面导演候选',
      name: 'submit_scene_directing_candidate',
      parameters: {
        properties: {
          profile: {
            anyOf: [{ type: 'object' }, { type: 'null' }],
          },
          analysis: {
            properties: { audienceInformation: { maxItems: 0, type: 'array' } },
            type: 'object',
          },
          staging: {
            properties: {
              participants: {
                items: {
                  properties: {
                    initialFacing: {
                      enum: ['scene_front', 'unknown'],
                      type: 'string',
                    },
                  },
                  type: 'object',
                },
                type: 'array',
              },
            },
            type: 'object',
          },
        },
        type: 'object',
      },
    });
    const client = await connect(binding);
    const staging = {
      movements: [
        {
          fromAnchorKey: 'door',
          order: 0,
          storyEntityIndex: 0,
          toAnchorKey: 'workbench',
        },
        {
          fromAnchorKey: 'door',
          order: 1,
          storyEntityIndex: null,
          toAnchorKey: 'listening_zone',
        },
        {
          fromAnchorKey: 'listening_zone',
          order: 2,
          storyEntityIndex: 99,
          toAnchorKey: 'piano',
        },
      ],
      participants: [
        {
          entryAnchorKey: 'door',
          exitAnchorKey: 'door',
          initialFacing: 'workbench',
          storyEntityIndex: 0,
        },
      ],
      spatialAnchors: [{ anchorKey: 'door' }, { anchorKey: 'workbench' }],
    };

    const accepted = await client.callTool({
      arguments: {
        analysis: {
          audienceInformation: [{ intent: 'understand' }],
          pointOfViewEntityIndices: [0],
          requiredDialogueLineIndices: [0, 1],
        },
        coverage: {
          coverageUnits: [{ dialogueLineIndices: [0], required: true }],
        },
        'openQuestions": ["人物动机是否充分？"]</arg_value>\n<arg_key>profile': '"null"',
        staging,
      },
      name: 'submit_scene_directing_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toMatchObject({
      staging: {
        participants: [
          {
            entryAnchorKey: 'door',
            exitAnchorKey: 'piano',
            storyEntityIndex: 0,
          },
        ],
      },
    });
    const captured = binding.readAgentOutput?.() as
      { readonly staging: { readonly movements: readonly Record<string, unknown>[] } } | undefined;
    expect(captured?.staging.movements[1]).toMatchObject({
      fromAnchorKey: 'workbench',
      storyEntityIndex: 0,
      toAnchorKey: 'listening_zone',
    });
    expect(captured?.staging.movements[2]).toMatchObject({
      fromAnchorKey: 'listening_zone',
      storyEntityIndex: 0,
      toAnchorKey: 'piano',
    });
    expect(binding.readAgentOutput?.()).toMatchObject({
      analysis: { audienceInformation: [] },
      coverage: { coverageUnits: [{ dialogueLineIndices: [0, 1] }] },
      openQuestions: ['人物动机是否充分？'],
      profile: null,
      staging: {
        participants: [{ initialFacing: 'unknown' }],
        spatialAnchors: [
          { anchorKey: 'door' },
          { anchorKey: 'workbench' },
          { anchorKey: 'piano' },
          { anchorKey: 'listening_zone' },
        ],
      },
    });
  });

  it('repairs mutually exclusive scene shot boundary dimension fields', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交镜头候选。',
      label: '镜头候选',
      name: 'submit_scene_shot_candidate',
      parameters: {
        properties: {
          shots: {
            items: {
              properties: {
                controlCapabilities: {
                  items: { enum: ['layout'], type: 'string' },
                  type: 'array',
                },
              },
              type: 'object',
            },
            type: 'array',
          },
        },
        type: 'object',
      },
    });
    const client = await connect(binding);

    const accepted = await client.callTool({
      arguments: {
        boundaries: [
          {
            afterShotIndex: 0,
            dimensions: [
              {
                dimension: 'axis',
                state: '横轴',
                transition: 'maintain',
              },
              {
                afterState: '看向父亲',
                beforeState: '看向房门',
                dimension: 'eyeline',
                state: '多余的合并状态',
                transition: 'must_change',
              },
              {
                afterState: '多余的结束状态',
                beforeState: '多余的开始状态',
                dimension: 'screen_direction',
                state: '保持从左向右',
                transition: 'maintain',
              },
            ],
          },
          {
            afterShotIndex: 1,
            dimensions: [
              {
                dimension: 'action',
                state: '越界切点',
                transition: 'maintain',
              },
            ],
          },
        ],
        sceneEndStates: [
          { dimension: 'axis', state: '横轴' },
          { dimension: 'screen_direction', state: '从左向右' },
        ],
        sceneStartStates: [
          { dimension: 'axis', state: '横轴' },
          { dimension: 'screen_direction', state: '从左向右' },
        ],
        shots: [{ controlCapabilities: ['prop', 'layout'] }, { controlCapabilities: ['layout'] }],
      },
      name: 'submit_scene_shot_candidate',
    });

    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      boundaries: [
        {
          afterShotIndex: 0,
          dimensions: [
            {
              afterState: '看向父亲',
              beforeState: '看向房门',
              dimension: 'eyeline',
              transition: 'must_change',
            },
            {
              dimension: 'screen_direction',
              state: '保持从左向右',
              transition: 'maintain',
            },
          ],
        },
      ],
      sceneEndStates: [{ dimension: 'screen_direction', state: '从左向右' }],
      sceneStartStates: [{ dimension: 'screen_direction', state: '从左向右' }],
      shots: [
        { controlCapabilities: ['layout'], coverageUnitIndices: [0] },
        { controlCapabilities: ['layout'], coverageUnitIndices: [1] },
      ],
    });
  });

  it('returns single-character POV consistency errors before capturing Agent output', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交场面导演候选。',
      label: '场面导演候选',
      name: 'submit_scene_directing_candidate',
      parameters: { type: 'object' },
    });
    const client = await connect(binding);
    const staging = {
      movements: [],
      participants: [
        { entryAnchorKey: 'workbench', exitAnchorKey: 'workbench', storyEntityIndex: 0 },
      ],
      spatialAnchors: [{ anchorKey: 'workbench' }],
    };

    const invalid = await client.callTool({
      arguments: {
        analysis: { pointOfViewEntityIndices: [0, 1] },
        profile: { narrativePov: 'single_character', pointOfViewEntityIndices: [0] },
        staging,
      },
      name: 'submit_scene_directing_candidate',
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content).toEqual([
      expect.objectContaining({
        text: expect.stringContaining(
          'Single-character profile requires analysis to use the same exactly-one POV entity.',
        ),
      }),
    ]);
    expect(binding.readAgentOutput?.()).toBeUndefined();

    const accepted = await client.callTool({
      arguments: {
        analysis: { pointOfViewEntityIndices: [0] },
        profile: { narrativePov: 'single_character', pointOfViewEntityIndices: [0] },
        staging,
      },
      name: 'submit_scene_directing_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toBeDefined();
  });

  it('returns directing revision-process language errors before capturing Agent output', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交场面导演候选。',
      label: '场面导演候选',
      name: 'submit_scene_directing_candidate',
      parameters: { type: 'object' },
    });
    const client = await connect(binding);
    const staging = {
      movements: [],
      participants: [
        { entryAnchorKey: 'workbench', exitAnchorKey: 'workbench', storyEntityIndex: 0 },
      ],
      spatialAnchors: [{ anchorKey: 'workbench' }],
    };

    const invalid = await client.callTool({
      arguments: { staging, summary: '保留上一版并重生成完整候选供审阅。' },
      name: 'submit_scene_directing_candidate',
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content).toEqual([
      expect.objectContaining({
        text: expect.stringContaining(
          'Final directing content must not mention candidate-generation or revision process.',
        ),
      }),
    ]);
    expect(binding.readAgentOutput?.()).toBeUndefined();

    const accepted = await client.callTool({
      arguments: { staging, summary: '人物核实信号来源后决定先修设备。' },
      name: 'submit_scene_directing_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toBeDefined();
  });

  it('returns unusable directing prose errors before capturing Agent output', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交场面导演候选。',
      label: '场面导演候选',
      name: 'submit_scene_directing_candidate',
      parameters: { type: 'object' },
    });
    const client = await connect(binding);
    const staging = {
      movements: [],
      participants: [
        { entryAnchorKey: 'workbench', exitAnchorKey: 'workbench', storyEntityIndex: 0 },
      ],
      spatialAnchors: [{ anchorKey: 'workbench' }],
    };

    const invalid = await client.callTool({
      arguments: {
        analysis: { exitState: '林夏只转头转向望向灯塔。', pointOfViewEntityIndices: [0] },
        approach: '全片保持单人物视点。',
        coverage: { coverageUnits: [{ purpose: '把碎片声音本体直接拍清可读。' }] },
        staging,
      },
      name: 'submit_scene_directing_candidate',
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content).toEqual([
      expect.objectContaining({
        text: expect.stringContaining('Audio must be described as audible'),
      }),
    ]);
    expect(binding.readAgentOutput?.()).toBeUndefined();
  });

  it('returns world-building semantic errors to the Agent before capturing output', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交人物与世界候选。',
      label: '人物与世界候选',
      name: 'submit_world_building_proposal',
      parameters: { type: 'object' },
    });
    const client = await connect(binding);
    const entity = {
      aliases: [],
      description: '贯穿故事的现实时间压力。',
      displayName: '末班船倒计时',
      entityTypeId: 'nos.core.concept',
      narrativeProfile: {
        definition: '风暴前最后一个可控转移窗口。',
        dramaticFunction: '持续压缩人物的判断时间。',
        profileKind: 'concept',
      },
      proposedEntityKey: 'last_ferry_countdown',
    };
    const candidate = {
      assertionEnds: [],
      assertions: [
        {
          discourseRange: null,
          object: { kind: 'proposed', proposedEntityKey: 'missing_lighthouse' },
          predicateDefinitionId: 'nos.rel.story.related_to',
          predicateKind: 'relation',
          subject: { kind: 'proposed', proposedEntityKey: 'last_ferry_countdown' },
          supersedesAssertionId: null,
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      decisionProposals: [],
      entities: [entity],
      entityRevisions: [],
      openQuestions: [],
      rationale: '只建立本批可独立审阅的正式概念。',
      stageId: 'world_building',
      summary: '建立末班船倒计时概念。',
    };

    const invalid = await client.callTool({
      arguments: candidate,
      name: 'submit_world_building_proposal',
    });

    expect(invalid.isError).toBe(true);
    expect(toolText(invalid)).toContain('Assertion references an unknown proposed entity.');
    expect(binding.readAgentOutput?.()).toBeUndefined();

    const corrected = { ...candidate, assertions: [] };
    const accepted = await client.callTool({
      arguments: corrected,
      name: 'submit_world_building_proposal',
    });

    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(corrected);
  });

  it('serves the bound project characters through the official MCP transport', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);

    const catalog = await client.listTools();
    expect(catalog.tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'characters.save_design',
        'characters.revise_design',
        'narrative.get_entity',
        'narrative.get_story_knowledge',
        'narrative.apply_story_knowledge_patch',
        'narrative.list_characters',
        'narrative.list_storyline',
        'narrative.search',
        'directing.get_scene',
        'directing.review_scene_candidate',
        'directing.start_scene_design',
        'generation.get_scene_readiness',
        'generation.prepare_scene',
        'plot.get_plan',
        'production.prepare_directing_prerequisites',
        'project.get_overview',
        'project.list_sources',
        'screenplay.get_context',
        'screenplay.revise_episode',
        'screenplay.save_episode',
        'story.revise_design',
        'story.save_design',
        'storyline.save_design',
        'storyline.revise_design',
        'storyline.get_context',
        'script.get_episode',
        'script.get_scene',
        'script.review_episode_candidate',
        'script.start_episode_draft',
        'script.start_remaining_drafts',
        'storyboard.get_scene',
        'storyboard.autonomously_remake_scene',
        'storyboard.check_scene_continuity',
        'storyboard.get_panel_candidate',
        'storyboard.get_shot_candidate',
        'storyboard.get_status',
        'storyboard.review_scene_shot_candidate',
        'storyboard.review_scene_board_candidate',
        'storyboard.start_scene_board',
        'storyboard.start_scene_shots',
        'workflow.confirm_current_stage',
        'workflow.cancel_autonomous_creation',
        'workflow.get_autonomous_creation_status',
        'workflow.resume_autonomous_creation',
        'workflow.get_status',
        'workflow.plan_episode_scene',
        'workflow.prepare_script_handoff',
        'workflow.start_current_stage',
        'workflow.start_autonomous_creation',
        'workflow.validate_story',
      ].toSorted(),
    );
    expect(JSON.stringify(catalog.tools.map((tool) => tool.inputSchema))).not.toContain(
      'projectId',
    );
    expect(JSON.stringify(catalog.tools.map((tool) => tool.inputSchema))).not.toMatch(
      /storyBaselineId|plotPlanVersionId|validationReportVersionId|projectId|episodeContractId|candidateId|structuredScriptVersionId|scriptSceneId|shotId|panelId|sequenceId|releaseId/u,
    );
    const autonomousDescription = catalog.tools.find(
      (tool) => tool.name === 'workflow.start_autonomous_creation',
    )?.description;
    expect(autonomousDescription).toContain('人物关系');
    expect(autonomousDescription).toContain('全部逐集正式剧本');
    expect(autonomousDescription).toContain('不会生成导演、镜头或分镜');
    expect(autonomousDescription).toContain('storyboard.autonomously_remake_scene');
    expect(autonomousDescription).toContain('resume_autonomous_creation');
    const storyDescription = catalog.tools.find(
      (tool) => tool.name === 'story.save_design',
    )?.description;
    expect(storyDescription).toContain('story-design');
    expect(storyDescription).toContain('不启动子 Agent');
    expect(storyDescription).toContain('全剧故事设计');
    const storyRevisionDescription = catalog.tools.find(
      (tool) => tool.name === 'story.revise_design',
    )?.description;
    expect(storyRevisionDescription).toContain('只提交用户要改的');
    expect(storyRevisionDescription).toContain('不要复述未变化的整份 completeStory');
    const characterDescription = catalog.tools.find(
      (tool) => tool.name === 'characters.save_design',
    )?.description;
    expect(characterDescription).toContain('character-design');
    expect(characterDescription).toContain('关系图谱');
    expect(characterDescription).toContain('不创建场景对白剧本');
    const characterRevisionDescription = catalog.tools.find(
      (tool) => tool.name === 'characters.revise_design',
    )?.description;
    expect(characterRevisionDescription).toContain('只提交用户要改的');
    expect(characterRevisionDescription).toContain('characters.save_design');
    const storylineDescription = catalog.tools.find(
      (tool) => tool.name === 'storyline.save_design',
    )?.description;
    expect(storylineDescription).toContain('storyline-design');
    expect(storylineDescription).toContain('因果链');
    expect(storylineDescription).toContain('不创建分场');
    expect(
      catalog.tools.find((tool) => tool.name === 'storyline.get_context')?.description,
    ).toContain('不要再分别调用');
    expect(
      catalog.tools.find((tool) => tool.name === 'screenplay.get_context')?.description,
    ).toContain('revisionTargets');
    const screenplayDescription = catalog.tools.find(
      (tool) => tool.name === 'screenplay.save_episode',
    )?.description;
    expect(screenplayDescription).toContain('screenplay-writing');
    expect(screenplayDescription).toContain("kind='dialogue'");
    expect(screenplayDescription).toContain('标题由正式故事自动继承');
    expect(screenplayDescription).toContain('不创建后台任务');
    expect(screenplayDescription).toContain('不创建下一集');
    const screenplayRevisionDescription = catalog.tools.find(
      (tool) => tool.name === 'screenplay.revise_episode',
    )?.description;
    expect(screenplayRevisionDescription).toContain('只修改已经存在');
    expect(screenplayRevisionDescription).toContain('elementId');
    expect(screenplayRevisionDescription).toContain('不要自行计数');
    expect(screenplayRevisionDescription).toContain('保留其他场景、元素、对白文字');
    const screenplayRevisionSchema = catalog.tools.find(
      (tool) => tool.name === 'screenplay.revise_episode',
    )?.inputSchema;
    expect(JSON.stringify(screenplayRevisionSchema)).toContain('elementChanges');
    expect(JSON.stringify(screenplayRevisionSchema)).toContain('elementId');
    expect(JSON.stringify(screenplayRevisionSchema)).not.toContain('elementNumber');
    expect(JSON.stringify(screenplayRevisionSchema)).not.toContain('expectedText');
    const screenplaySaveSchema = catalog.tools.find(
      (tool) => tool.name === 'screenplay.save_episode',
    )?.inputSchema;
    expect(JSON.stringify(screenplaySaveSchema)).not.toContain('title');
    expect(
      catalog.tools.find((tool) => tool.name === 'workflow.start_current_stage')?.description,
    ).toContain('已阻塞的一条龙时必须改用 workflow.resume_autonomous_creation');

    const result = await client.callTool({ arguments: {}, name: 'narrative.list_characters' });
    expect(result.isError, toolText(result)).not.toBe(true);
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

  it('lets the Agent read a Canon Revision and apply one server-owned atomic knowledge patch', async () => {
    const request = storyKnowledgeRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const read = await client.callTool({
      arguments: {},
      name: 'narrative.get_story_knowledge',
    });
    expect(read.isError).not.toBe(true);
    expect(read.structuredContent).toMatchObject({
      baseRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
      ontology: {
        nodeTypeKeys: expect.arrayContaining([
          'nos.core.character',
          'nos.core.location',
          'nos.core.obligation',
        ]),
        ontologyPackageId: CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
      },
      snapshot: {
        revision: { revisionId: KNOWLEDGE_ROOT_REVISION_ID },
      },
    });
    const readSnapshot = (read.structuredContent as { snapshot: { nodes: unknown[] } }).snapshot;
    expect(readSnapshot.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ displayName: '父亲', nodeId: KNOWLEDGE_FATHER_ID }),
      ]),
    );
    expect(
      JSON.stringify((read.structuredContent as { ontology: unknown }).ontology),
    ).not.toContain('nos.core.dramatic_obligation');

    const applied = await client.callTool({
      arguments: {
        baseRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
        events: [
          {
            eventTypeKey: 'nos.event.movement',
            locationRef: 'warehouse',
            participants: [{ nodeRef: 'father', roleKey: 'nos.role.event.actor' }],
            ref: 'father_moves',
            summary: '父亲主动走进仓库。',
            title: '父亲进入仓库',
            worldRange: { endOrdinal: 11, startOrdinal: 10 },
          },
        ],
        facts: [
          {
            assertionKind: 'event_effect',
            causedByEventRef: 'father_moves',
            predicateKey: 'nos.predicate.character.location',
            ref: 'father_location',
            subjectRef: 'father',
            value: { kind: 'node_ref', nodeRef: 'warehouse' },
            worldRange: { endOrdinal: null, startOrdinal: 10 },
          },
        ],
        intent: '让父亲主动进入仓库。',
        nodes: [
          {
            displayName: '主动行动的父亲',
            nodeId: KNOWLEDGE_FATHER_ID,
            ref: 'father',
          },
          {
            description: '存放旧家具和信件的仓库。',
            displayName: '旧仓库',
            nodeTypeKey: 'nos.core.location',
            ref: 'warehouse',
          },
        ],
        patchKey: 'father-moves-v1',
        reason: '响应用户对父亲行动性的修改要求。',
      },
      name: 'narrative.apply_story_knowledge_patch',
    });

    expect(applied.isError).not.toBe(true);
    expect(applied.structuredContent).toMatchObject({
      message: expect.stringContaining('原子 Canon Revision'),
      refs: expect.arrayContaining([
        { kind: 'node', ref: 'father', stableId: KNOWLEDGE_FATHER_ID },
        { kind: 'node', ref: 'warehouse', stableId: expect.any(String) },
        { kind: 'event', ref: 'father_moves', stableId: expect.any(String) },
        { kind: 'fact', ref: 'father_location', stableId: expect.any(String) },
      ]),
      revision: { revisionId: KNOWLEDGE_SECOND_REVISION_ID, sequence: 2 },
    });

    const rawCommitRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION);
    const commitRequest = storyKnowledgeCommitChangeSetRequestSchema.parse(rawCommitRequest);
    const location = commitRequest.payload.nodes.find((node) => node.displayName === '旧仓库');
    const event = commitRequest.payload.events[0];
    const fact = commitRequest.payload.facts[0];
    expect(commitRequest.payload).toMatchObject({
      baseRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
      branchId: MAIN_BRANCH_ID,
      origin: 'ai',
      projectId: PROJECT_ID,
    });
    expect(commitRequest.payload.nodes[0]).toMatchObject({
      description: '守着旧房间的父亲。',
      displayName: '主动行动的父亲',
      nodeId: KNOWLEDGE_FATHER_ID,
      nodeTypeKey: 'nos.core.character',
    });
    expect(location?.nodeId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    );
    expect(event).toMatchObject({
      evidenceIds: [commitRequest.payload.evidence[0]?.evidenceId],
      locationNodeId: location?.nodeId,
      participants: [{ nodeId: KNOWLEDGE_FATHER_ID, ordinal: 0 }],
    });
    expect(fact).toMatchObject({
      assertionKind: 'event_effect',
      subjectNodeId: KNOWLEDGE_FATHER_ID,
      value: { kind: 'node_ref', nodeId: location?.nodeId },
    });
    expect(commitRequest.payload.effects).toMatchObject([
      { eventId: event?.eventId, factId: fact?.factId, kind: 'assert_fact' },
    ]);
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      STORY_KNOWLEDGE_INITIALIZE_OPERATION,
      STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
      STORY_KNOWLEDGE_INITIALIZE_OPERATION,
      STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
      STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
    ]);
  });

  it('merges partial AI edits into stable relationships and events without erasing fields', async () => {
    const request = storyKnowledgeRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: {
        baseRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
        events: [
          {
            eventId: KNOWLEDGE_EVENT_ID,
            ref: 'confession',
            title: '父子完成第一次坦白',
          },
        ],
        intent: '强化父子关系和坦白事件，但保留原有参与者与时间。',
        patchKey: 'strengthen-confession-v1',
        reason: '用户希望减少手工操作，由 AI 直接完成局部修改。',
        relationships: [
          {
            displayName: '开始修复的父子关系',
            ref: 'father_son',
            relationshipId: KNOWLEDGE_RELATIONSHIP_ID,
          },
        ],
      },
      name: 'narrative.apply_story_knowledge_patch',
    });

    expect(result.isError).not.toBe(true);
    const rawCommitRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION);
    const commitRequest = storyKnowledgeCommitChangeSetRequestSchema.parse(rawCommitRequest);
    expect(commitRequest.payload.relationships).toMatchObject([
      {
        description: '关系紧张，但仍关心彼此。',
        displayName: '开始修复的父子关系',
        participants: [
          { nodeId: KNOWLEDGE_FATHER_ID, roleKey: 'nos.role.kinship.parent' },
          { nodeId: KNOWLEDGE_SON_ID, roleKey: 'nos.role.kinship.child' },
        ],
        relationshipId: KNOWLEDGE_RELATIONSHIP_ID,
        relationshipTypeKey: 'nos.relationship.kinship.parent_child',
      },
    ]);
    expect(commitRequest.payload.events).toMatchObject([
      {
        causalPredecessorIds: [],
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        eventId: KNOWLEDGE_EVENT_ID,
        eventTypeKey: 'nos.event.relationship_change',
        locationNodeId: null,
        participants: [
          { nodeId: KNOWLEDGE_FATHER_ID, roleKey: 'nos.role.event.actor' },
          { nodeId: KNOWLEDGE_SON_ID, roleKey: 'nos.role.event.affected' },
        ],
        summary: '父亲第一次向儿子坦白。',
        title: '父子完成第一次坦白',
        worldRange: { endOrdinal: 11, startOrdinal: 10 },
      },
    ]);
    expect(commitRequest.payload.events[0]?.evidenceIds).toEqual([
      KNOWLEDGE_EVIDENCE_ID,
      commitRequest.payload.evidence[0]?.evidenceId,
    ]);
    expect(commitRequest.payload.evidence).toMatchObject([
      {
        kind: 'author_decision',
        note: '用户希望减少手工操作，由 AI 直接完成局部修改。',
      },
    ]);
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

  it('saves the formal story directly through the selected visible main-agent model', async () => {
    const request = kernelRequest('cloud-allowed', null);
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'mimo-v2.5-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'high',
      }),
    );

    const result = await client.callTool({
      arguments: storySaveArguments(),
      name: 'story.save_design',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      completionLevel: 'full_story_design',
      episodeCount: 3,
      message: '完整故事设计已经保存。',
      skillName: 'story-design',
      title: '最后一张底片',
      version: 2,
    });
    expect(result.structuredContent).not.toHaveProperty('runId');
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
    ]);
    expect(request.mock.calls[0]?.[0].payload).toMatchObject({
      instruction: '写一个父女在旧照相馆里追查失踪母亲真相的三集悬疑故事。',
      modelId: 'mimo-v2.5-pro',
      projectId: PROJECT_ID,
      providerId: 'deepseek-official',
      skillName: 'story-design',
    });
  });

  it('revises one episode story field without retransmitting or changing the rest', async () => {
    const original = storySaveArguments();
    const overview: NarrativeOverview = {
      ...narrativeOverview,
      currentStoryDesign: {
        ...narrativeOverview.currentStoryDesign,
        completeStory: original.completeStory,
        logline: original.logline,
        storyCore: original.storyCore,
        themeDirection: original.themeDirection,
        title: original.title,
      },
    };
    const request = kernelRequest('cloud-allowed', overview);
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'mimo-v2.5-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'high',
      }),
    );

    const result = await client.callTool({
      arguments: {
        changeKey: 'episode-2-hook-address-fix',
        instruction: '只修改第二集开场钩子，其他故事内容不变。',
        updates: {
          completeStory: {
            episodes: [
              {
                episodeNumber: 2,
                updates: {
                  openingHook: '林遥把信封地址与手机记下的城市名对照，确认收件人。',
                },
              },
            ],
          },
        },
      },
      name: 'story.revise_design',
    });

    expect(result.isError, toolText(result)).not.toBe(true);
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
    ]);
    const commit = request.mock.calls
      .map(([input]) => input)
      .find(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION }
        > => input.operation === NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
      );
    if (commit === undefined) throw new Error('Expected a revised story commit.');
    expect(commit.payload.content.completeStory.episodes).toEqual([
      original.completeStory.episodes[0],
      {
        ...original.completeStory.episodes[1],
        openingHook: '林遥把信封地址与手机记下的城市名对照，确认收件人。',
      },
      original.completeStory.episodes[2],
    ]);
    expect(commit.payload.content).toMatchObject({
      completeStory: {
        causalSpine: original.completeStory.causalSpine,
        ending: original.completeStory.ending,
        synopsis: original.completeStory.synopsis,
      },
      logline: original.logline,
      storyCore: original.storyCore,
      themeDirection: original.themeDirection,
      title: original.title,
    });
    expect(commit.payload).toMatchObject({
      instruction: '只修改第二集开场钩子，其他故事内容不变。',
      modelId: 'mimo-v2.5-pro',
      providerId: 'deepseek-official',
    });
  });

  it('limits character saves to one correction per visible user turn', async () => {
    const request = kernelRequest('cloud-allowed', null);
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID, {
      modelId: 'mimo-v2.5-pro',
      provider: 'deepseek-official',
      reasoningEffort: 'high',
    });
    binding.beginTurn?.();
    const client = await connect(binding);
    const arguments_ = characterSaveArguments();

    const first = await client.callTool({ arguments: arguments_, name: 'characters.save_design' });
    const correction = await client.callTool({
      arguments: arguments_,
      name: 'characters.save_design',
    });
    const forbiddenThird = await client.callTool({
      arguments: arguments_,
      name: 'characters.save_design',
    });

    expect(first.isError).not.toBe(true);
    expect(correction.isError).not.toBe(true);
    expect(forbiddenThird.isError).toBe(true);
    expect(forbiddenThird.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          text: expect.stringContaining('CHARACTER_SAVE_RETRY_LIMIT_REACHED'),
        }),
      ]),
    );

    binding.beginTurn?.();
    const nextTurn = await client.callTool({
      arguments: { ...arguments_, changeKey: 'character-v2' },
      name: 'characters.save_design',
    });
    expect(nextTurn.isError).not.toBe(true);
    expect(
      request.mock.calls.filter(
        ([input]) => input.operation === NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
      ),
    ).toHaveLength(3);
  });

  it('merges a small AI character revision before committing a complete new version', async () => {
    const baseRequest = kernelRequest('cloud-allowed');
    const existing = characterSaveArguments();
    const content = mainAgentCharacterDesignContentSchema.parse({
      characters: existing.characters.map((character) => ({
        ...character,
        episodeStates: character.episodeStates.map((state, index) => ({
          ...state,
          episodeNumber: index + 1,
        })),
      })),
      relationships: existing.relationships,
      summary: existing.summary,
    });
    const request = vi.fn(async (input: InternalKernelRequest): Promise<InternalKernelResponse> => {
      if (input.operation === NARRATIVE_GET_WORLD_STATE_OPERATION) {
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: {
            ...worldState,
            characterDesign: {
              characterBindings: [
                {
                  characterKey: 'daughter',
                  storyEntityId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
                },
                {
                  characterKey: 'father',
                  storyEntityId: 'a40b9085-dcaf-4bb0-af29-aa16a93be1a8',
                },
              ],
              committedAt: NOW,
              content,
              version: 1,
            },
          },
        };
      }
      return baseRequest(input);
    });
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'mimo-v2.5-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'medium',
      }),
    );

    const result = await client.callTool({
      arguments: {
        changeKey: 'character-speech-v2',
        characters: [
          {
            characterKey: 'daughter',
            updates: { speechStyle: '只问事实，不替别人下结论。' },
          },
        ],
        episodeStates: [
          {
            characterKey: 'daughter',
            episodeNumber: 3,
            updates: { action: '先沉默，再只说“是我”。' },
          },
        ],
        instruction: '只修改林遥的语言和第三集行动，其他人物和关系不变。',
      },
      name: 'characters.revise_design',
    });

    expect(result.isError, toolText(result)).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      characterCount: 2,
      completionLevel: 'full_character_design',
      relationshipCount: 1,
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      NARRATIVE_GET_WORLD_STATE_OPERATION,
      NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
    ]);
    const commit = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION);
    expect(commit?.payload).toMatchObject({
      content: {
        characters: [
          {
            characterKey: 'daughter',
            episodeStates: [{}, {}, { action: '先沉默，再只说“是我”。', episodeNumber: 3 }],
            speechStyle: '只问事实，不替别人下结论。',
          },
          expect.objectContaining({ characterKey: 'father' }),
        ],
        relationships: content.relationships,
        summary: content.summary,
      },
      instruction: '只修改林遥的语言和第三集行动，其他人物和关系不变。',
      modelId: 'mimo-v2.5-pro',
      providerId: 'deepseek-official',
    });
  });

  it('infers mechanical story indexes before the formal commit', async () => {
    const request = kernelRequest('cloud-allowed', null);
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: storySaveArgumentsWithoutMechanicalIndexes(),
      name: 'story.save_design',
    });

    expect(result.isError).not.toBe(true);
    const commit = request.mock.calls
      .map(([input]) => input)
      .find(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION }
        > => input.operation === NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
      );
    if (commit === undefined) {
      throw new Error('Expected a main-agent story commit.');
    }
    expect(
      commit.payload.content.completeStory.episodes.map((episode) => episode.episodeNumber),
    ).toEqual([1, 2, 3]);
    expect(commit.payload.content.completeStory.causalSpine.setupPayoffs[0]).toMatchObject({
      introducedInEpisode: 1,
      payoffEpisode: 3,
    });
  });

  it('starts, reads and cancels one-click project creation without exposing internal identifiers', async () => {
    const request = kernelRequest('cloud-allowed', null);
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'deepseek-v4-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'max',
      }),
    );

    const started = await client.callTool({
      arguments: { instruction: '一条龙完成这个悬疑短剧，不需要逐步确认。' },
      name: 'workflow.start_autonomous_creation',
    });
    expect(started.isError).not.toBe(true);
    expect(started.structuredContent).toMatchObject({
      currentStage: '正式故事',
      progress: { stages: { completed: 0, total: 2 } },
      status: 'running',
    });
    expect(started.structuredContent).not.toHaveProperty('projectId');
    expect(started.structuredContent).not.toHaveProperty('runId');

    const status = await client.callTool({
      arguments: {},
      name: 'workflow.get_autonomous_creation_status',
    });
    expect(status.structuredContent).toMatchObject({ currentStage: '正式故事', status: 'running' });

    const cancelled = await client.callTool({
      arguments: {},
      name: 'workflow.cancel_autonomous_creation',
    });
    expect(cancelled.structuredContent).toMatchObject({
      message: expect.stringContaining('已经停止'),
      status: 'cancelled',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_START_AUTONOMOUS_CREATION_OPERATION,
      PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
      PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
      PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION,
    ]);
    const startRequest = request.mock.calls[0]?.[0];
    expect(startRequest?.payload).toMatchObject({
      instruction: '一条龙完成这个悬疑短剧，不需要逐步确认。',
      projectId: PROJECT_ID,
      provider: { modelId: 'deepseek-v4-pro', providerId: 'deepseek' },
      target: 'formal_screenplays',
    });
  });

  it('resumes a blocked one-click project creation from its durable checkpoint', async () => {
    const request = vi.fn(async (input: InternalKernelRequest): Promise<InternalKernelResponse> => {
      if (input.operation === PROJECT_OPEN_OPERATION) {
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: projectDetails('cloud-allowed'),
        };
      }
      if (input.operation === PROJECT_GET_AUTONOMOUS_CREATION_OPERATION) {
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: autonomousProjectRun('blocked'),
        };
      }
      if (input.operation === PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION) {
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: autonomousProjectRun('running'),
        };
      }
      throw new Error(`Unexpected Kernel operation: ${input.operation}`);
    });
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const status = await client.callTool({
      arguments: {},
      name: 'workflow.get_autonomous_creation_status',
    });
    expect(status.structuredContent).toMatchObject({
      blocker: { message: expect.stringContaining('模型配置不可用'), stage: '正式故事' },
      status: 'blocked',
    });
    expect(JSON.stringify(status.structuredContent)).not.toContain(AUTONOMOUS_PROJECT_RUN_ID);

    const result = await client.callTool({
      arguments: {},
      name: 'workflow.resume_autonomous_creation',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ currentStage: '正式故事', status: 'running' });
    expect(result.structuredContent).not.toHaveProperty('runId');
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
      PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
      PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION,
    ]);
    expect(request.mock.calls[2]?.[0].payload).toMatchObject({
      projectId: PROJECT_ID,
      runId: AUTONOMOUS_PROJECT_RUN_ID,
    });
  });

  it('passes an ordinary episode number through the focused scene-planning entry point', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { episodeNumber: 2, instruction: '继续完成第二集的下一场。' },
      name: 'workflow.plan_episode_scene',
    });

    expect(result.isError).not.toBe(true);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      episodeNumber: 2,
      instruction: '继续完成第二集的下一场。',
    });
    expect(startRequest?.payload).not.toHaveProperty('episodeContractId');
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
          code: 'PLOT_MISSING_BEATS',
          findingId: `${VALIDATION_REPORT_VERSION_ID}:finding:1`,
          ownerId: PLOT_PLAN_VERSION_ID,
          ownerKind: 'plot_plan',
          repair: '回到场景规划，补齐顾鸣发现旧船票后的行动节拍。',
          repairArea: '场景规划',
          severity: '必须修复',
        },
      ],
      hardIssueCount: 1,
      status: 'blocked',
      validationReportId: VALIDATION_REPORT_ID,
      validationReportVersionId: VALIDATION_REPORT_VERSION_ID,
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
        providerId: 'openai-main',
      },
    });
  });

  it('starts one screenplay episode from an ordinary creator request and hides Kernel IDs', async () => {
    const request = screenplayRequest();
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'deepseek-v4-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'max',
      }),
    );

    const result = await client.callTool({
      arguments: {
        episodeNumber: 1,
        instruction: '先把第一集写出来，动作和对白都克制一点，别急着解释幽灵船。',
      },
      name: 'script.start_episode_draft',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      contractVersion: 1,
      episode: { episodeNumber: 1, state: 'generating', title: '雾灯' },
      message: '第 1 集“雾灯”已经开始写作，完成后会出现在右侧待确认。',
      status: 'running',
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|episodeContractId|runId|rationale|structuredScriptVersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      episodeContractId: EPISODE_CONTRACT_ID,
      instruction: '先把第一集写出来，动作和对白都克制一点，别急着解释幽灵船。',
      provider: { modelId: 'deepseek-v4-pro', providerId: 'deepseek' },
    });
  });

  it('starts the durable remaining-episode batch from a natural continuation request', async () => {
    const request = screenplayRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { instruction: '把剩下已经规划好的分集继续写完，保持人物说话习惯。' },
      name: 'script.start_remaining_drafts',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      episodeCount: 1,
      progress: { failed: 0, queued: 1, reviewable: 0, running: 0 },
      status: 'running',
    });
    const batchRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION);
    expect(batchRequest?.payload).toMatchObject({
      episodeContractIds: [],
      instruction: '把剩下已经规划好的分集继续写完，保持人物说话习惯。',
    });
  });

  it('adopts only the requested episode pending candidate after an explicit user decision', async () => {
    const request = screenplayRequest('actionable');
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { decision: 'adopt', episodeNumber: 1 },
      name: 'script.review_episode_candidate',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      contractVersion: 1,
      episode: { episodeNumber: 1, state: 'draft', title: '雾灯', version: 1 },
      message: '第 1 集“雾灯”已经采用并成为正式剧本草稿。',
      status: 'adopted',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
    ]);
    const adoption = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION);
    expect(adoption?.payload).toMatchObject({ candidateId: SCREENPLAY_CANDIDATE_ID });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|rationale|VersionId/u,
    );
  });

  it('rejects a stale screenplay candidate instead of writing an outdated draft', async () => {
    const request = screenplayRequest('stale');
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { decision: 'adopt', episodeNumber: 1 },
      name: 'script.review_episode_candidate',
    });

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('SCREENPLAY_CANDIDATE_STALE');
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
    ]);
  });

  it('lets the creator discard one screenplay candidate without changing the formal draft', async () => {
    const request = screenplayRequest('actionable');
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { decision: 'reject', episodeNumber: 1 },
      name: 'script.review_episode_candidate',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      contractVersion: 1,
      episode: { episodeNumber: 1, state: 'reviewable', title: '雾灯' },
      message: '已放弃第 1 集“雾灯”的这个候选版本。',
      status: 'rejected',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
    ]);
  });

  it('starts scene directing from an ordinary creator request without exposing Kernel IDs', async () => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'deepseek-v4-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'max',
      }),
    );

    const result = await client.callTool({
      arguments: {
        episodeNumber: 1,
        instruction: '第一集第一场我想拍得更克制，先用雾笛和背影压住，别马上给船票特写。',
        sceneNumber: 1,
      },
      name: 'directing.start_scene_design',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      candidate: null,
      message: '第 1 集第 1 场的导演方案已经开始设计，完成后会出现在右侧待确认。',
      scene: { episodeNumber: 1, heading: '内·旧灯塔一层·夜', sceneNumber: 1 },
      status: 'prepared',
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|projectId|rationale|runId|scriptSceneId|VersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      instruction: '第一集第一场我想拍得更克制，先用雾笛和背影压住，别马上给船票特写。',
      provider: { modelId: 'deepseek-v4-pro', providerId: 'deepseek' },
      scriptSceneId: SCRIPT_SCENE_ID,
    });
  });

  it('starts full-scene Shot design from an ordinary creator request', async () => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    const instruction = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
    expect(instruction).not.toMatch(FORBIDDEN_USER_TEST_LANGUAGE);

    const result = await client.callTool({
      arguments: { episodeNumber: 1, instruction, sceneNumber: 1 },
      name: 'storyboard.start_scene_shots',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      candidate: null,
      message: '第 1 集第 1 场的分镜已经开始设计，完成后会出现在右侧待确认。',
      scene: { episodeNumber: 1, heading: '内·旧灯塔一层·夜', sceneNumber: 1 },
      status: 'prepared',
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|projectId|rationale|runId|scriptSceneId|VersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({ instruction, scriptSceneId: SCRIPT_SCENE_ID });
  });

  it('hands an explicitly authorized AI scene edit to one durable auto-adopt pipeline', async () => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'mimo-v2.5-pro',
        provider: 'openai-compatible',
        reasoningEffort: 'medium',
      }),
    );
    const instruction =
      '只修改第14镜的克制收尾，保持14镜和60秒不变，并自动完成分镜、连续性、预演和发布，不要让我手工确认。';

    const result = await client.callTool({
      arguments: { episodeNumber: 1, instruction, restartFrom: 'shots', sceneNumber: 1 },
      name: 'storyboard.autonomously_remake_scene',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      currentStage: '镜头设计',
      message: expect.stringContaining('不需要逐步确认'),
      progress: { completed: 1, total: 3 },
      scene: { episodeNumber: 1, heading: '内·旧灯塔一层·夜', sceneNumber: 1 },
      status: 'running',
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|projectId|runId|scriptSceneId|VersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      instruction,
      provider: { modelId: 'mimo-v2.5-pro' },
      restartFromStageId: 'shots',
      scriptSceneId: SCRIPT_SCENE_ID,
    });
  });

  it('starts key-frame board design from an ordinary creator request', async () => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    const instruction = '第一场先别切太碎，开门、发现档案被动过、看沈叔反应，各留一张关键画面。';
    expect(instruction).not.toMatch(FORBIDDEN_USER_TEST_LANGUAGE);

    const result = await client.callTool({
      arguments: { episodeNumber: 1, instruction, sceneNumber: 1 },
      name: 'storyboard.start_scene_board',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      candidate: null,
      message: '第 1 集第 1 场的关键画面已经开始整理，完成后会出现在右侧待确认。',
      scene: { episodeNumber: 1, heading: '内·旧灯塔一层·夜', sceneNumber: 1 },
      status: 'prepared',
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|projectId|rationale|runId|scriptSceneId|VersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({ instruction, scriptSceneId: SCRIPT_SCENE_ID });
  });

  it('checks adopted storyboard continuity from an ordinary creator request', async () => {
    const request = continuityRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    const instruction = '这版可以，再帮我看看人物走位、视线和船票的位置有没有跳。';
    expect(instruction).not.toMatch(FORBIDDEN_USER_TEST_LANGUAGE);

    const result = await client.callTool({
      arguments: { episodeNumber: 1, instruction, sceneNumber: 1 },
      name: 'storyboard.check_scene_continuity',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      contractVersion: 1,
      counts: { failed: 0, passed: 0, pending: 0, warnings: 0 },
      issues: [],
      issuesTruncated: false,
      message: '第 1 集第 1 场的正式分镜连续性检查完成：通过。',
      result: '通过',
      scene: {
        episodeNumber: 1,
        episodeTitle: '雾灯',
        heading: '内·旧灯塔一层·夜',
        sceneNumber: 1,
      },
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /projectId|reportVersionId|scriptSceneId|shotSequenceVersionId|timingPlanVersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
      PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
    ]);
    const evaluateRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION);
    expect(evaluateRequest?.payload).toMatchObject({
      reason: instruction,
      scriptSceneId: SCRIPT_SCENE_ID,
    });
  });

  it('prepares image and video handoff from an ordinary creator request', async () => {
    const request = generationHandoffRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    const instruction = '第一场现在能出关键画面和视频了吗？还缺什么就直接告诉我。';
    expect(instruction).not.toMatch(FORBIDDEN_USER_TEST_LANGUAGE);

    const result = await client.callTool({
      arguments: { episodeNumber: 1, instruction, sceneNumber: 1 },
      name: 'generation.prepare_scene',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      blockers: ['先完成这场戏的连续性检查。'],
      blockersTruncated: false,
      contractVersion: 1,
      counts: { keyImages: 0, videos: 0 },
      message: '第 1 集第 1 场还不能直接生成，先处理右侧列出的 1 个问题。',
      readiness: 'blocked',
      scene: {
        episodeNumber: 1,
        episodeTitle: '雾灯',
        heading: '内·旧灯塔一层·夜',
        sceneNumber: 1,
      },
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /contentHash|generationHandoff|projectId|scriptSceneId|VersionId/u,
    );
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
      PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
    ]);
    const prepareRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION);
    expect(prepareRequest?.payload).toMatchObject({
      reason: instruction,
      scriptSceneId: SCRIPT_SCENE_ID,
    });
  });

  it('lets the creator discard one scene-directing candidate using ordinary scene numbers', async () => {
    const request = directingRequest('actionable');
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { decision: 'reject', episodeNumber: 1, sceneNumber: 1 },
      name: 'directing.review_scene_candidate',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      contractVersion: 1,
      message: '已放弃第 1 集第 1 场的这个导演方案。',
      scene: {
        episodeNumber: 1,
        episodeTitle: '雾灯',
        heading: '内·旧灯塔一层·夜',
        sceneNumber: 1,
      },
      status: 'rejected',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
      PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    ]);
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /candidateId|projectId|rationale|scriptSceneId|VersionId/u,
    );
  });

  it('refuses to adopt an outdated scene-directing candidate', async () => {
    const request = directingRequest('stale');
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { decision: 'adopt', episodeNumber: 1, sceneNumber: 1 },
      name: 'directing.review_scene_candidate',
    });

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('DIRECTING_CANDIDATE_STALE');
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
    ]);
  });

  it('explains a missing episode without starting a screenplay run', async () => {
    const request = screenplayRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { episodeNumber: 9, instruction: '把第九集写出来。' },
      name: 'script.start_episode_draft',
    });

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('EPISODE_NOT_FOUND');
    expect(toolText(result)).toContain('当前剧情规划里没有第 9 集');
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
    ]);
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

  it('returns an adopted formal episode with its complete readable scene content', async () => {
    const gateway = await startGateway(screenplayReadRequest());
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { episodeNumber: 1 },
      name: 'script.get_episode',
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      message: '第 1 集已由创作者采用并写入项目正式内容。',
      script: {
        adoptionStatus: 'adopted',
        scenes: [
          {
            actionBlockCount: 1,
            beats: [
              {
                beatContractId: BEAT_CONTRACT_ID,
                elementCount: 3,
                realizationSummary: '船票让林舟第一次怀疑父亲仍在传递信息。',
              },
            ],
            dialogueCount: 1,
            dialogueInteractions: [],
            elements: [
              {
                kind: 'action',
                text: '林舟推开灯塔铁门，先听见雾笛，再看见桌上的湿船票。',
              },
              {
                kind: 'dialogue',
                speaker: { name: '林舟' },
                speechPresentationIntent: 'on_screen',
                targetDurationMilliseconds: 2_000,
                text: '谁把船票放在这里？',
              },
              {
                durationIntent: { kind: 'qualitative', value: 'short' },
                kind: 'performance',
                note: '问完后短促地吸一口气。',
              },
            ],
            productionNotes: '保持低照度和克制表演。',
          },
        ],
        status: 'formal_draft',
        totalScenes: 1,
      },
      state: 'ready',
    });
    expect(JSON.stringify(result.structuredContent)).not.toContain('dialogueSample');
  });

  it('answers “这个项目的分镜做到哪了” with a bounded user-facing status', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({ arguments: {}, name: 'storyboard.get_status' });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      contractVersion: 1,
      counts: {
        animatics: 0,
        continuityReports: 0,
        openDrafts: 0,
        panels: 0,
        releases: 0,
        shotPlans: 0,
        shotSequences: 0,
        timingPlans: 0,
      },
      issues: [],
      issuesTruncated: false,
      nextStep: '先完成并发布剧本，再为第一场建立镜头方案。',
      projectName: '星海计划',
      stages: {
        continuity: '尚未检查连续性',
        panels: '尚未建立面板',
        shots: '尚未拆镜头',
      },
      state: 'empty',
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      PROJECT_OPEN_OPERATION,
      NARRATIVE_GET_OVERVIEW_OPERATION,
      PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
      PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
      PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
    ]);
  });

  it('keeps internal storyboard terminology out of “分镜还缺什么”', async () => {
    const gateway = await startGateway(
      kernelRequest('cloud-allowed', narrativeOverview, {
        panels: [
          'A fresh and ready current Shot Sequence is required.',
          '请先提交正式 Storyboard Panel/Timing。',
        ],
        release: ['请选择一个已提交正式 Panel/Timing 的场景。'],
        shots: ['Select a released Script Scene.'],
      }),
    );
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({ arguments: {}, name: 'storyboard.get_status' });

    expect(result.structuredContent).toMatchObject({
      issues: [
        '请选择一个已经发布剧本的场景。',
        '当前场景还没有可用且与最新剧本一致的镜头顺序。',
        '请先确认并提交这一场的分镜面板和节奏计划。',
        '请选择一个已经提交正式分镜面板和节奏计划的场景。',
      ],
    });
    expect(JSON.stringify(result.structuredContent)).not.toMatch(
      /Script Scene|Shot Sequence|Panel|Timing/u,
    );
  });

  it('explains why “第一场现在拆了哪些镜头” cannot run before a formal script exists', async () => {
    const gateway = await startGateway(kernelRequest());
    const client = await connect(gateway.issue(PROJECT_ID));

    const result = await client.callTool({
      arguments: { sceneNumber: 1 },
      name: 'storyboard.get_scene',
    });

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('SCRIPT_NOT_READY');
    expect(toolText(result)).toContain('请先完成并采用分集剧本');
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

  it('does not start one-click creation without a project-bound capability', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(null));

    const result = await client.callTool({
      arguments: { instruction: '一条龙完成故事。' },
      name: 'workflow.start_autonomous_creation',
    });

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('PROJECT_REQUIRED');
    expect(request).not.toHaveBeenCalled();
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

function storyKnowledgeRequest() {
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === STORY_KNOWLEDGE_INITIALIZE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          branchId: MAIN_BRANCH_ID,
          currentRevision: storyKnowledgeRevision(KNOWLEDGE_ROOT_REVISION_ID, null, 1),
        },
      };
    }
    if (request.operation === STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION) {
      const parsed = storyKnowledgeGetSnapshotRequestSchema.parse(request);
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          events: [
            {
              causalPredecessorIds: [],
              createdRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
              discourseRange: { endOrdinal: 2, startOrdinal: 1 },
              eventId: KNOWLEDGE_EVENT_ID,
              eventRevisionId: KNOWLEDGE_EVENT_REVISION_ID,
              eventTypeKey: 'nos.event.relationship_change',
              evidence: [
                {
                  createdRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
                  evidenceId: KNOWLEDGE_EVIDENCE_ID,
                  kind: 'author_decision',
                  note: '建立父子和解事件。',
                },
              ],
              evidenceIds: [KNOWLEDGE_EVIDENCE_ID],
              locationNodeId: null,
              participants: [
                { nodeId: KNOWLEDGE_FATHER_ID, ordinal: 0, roleKey: 'nos.role.event.actor' },
                { nodeId: KNOWLEDGE_SON_ID, ordinal: 1, roleKey: 'nos.role.event.affected' },
              ],
              summary: '父亲第一次向儿子坦白。',
              title: '父子坦白',
              version: 1,
              worldRange: { endOrdinal: 11, startOrdinal: 10 },
            },
          ],
          facts: [],
          nodes: [
            {
              createdRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
              description: '守着旧房间的父亲。',
              displayName: '父亲',
              nodeId: KNOWLEDGE_FATHER_ID,
              nodeRevisionId: KNOWLEDGE_FATHER_REVISION_ID,
              nodeTypeKey: 'nos.core.character',
              version: 1,
            },
            {
              createdRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
              description: '试图理解父亲的儿子。',
              displayName: '儿子',
              nodeId: KNOWLEDGE_SON_ID,
              nodeRevisionId: KNOWLEDGE_SON_REVISION_ID,
              nodeTypeKey: 'nos.core.character',
              version: 1,
            },
          ],
          relationships: [
            {
              createdRevisionId: KNOWLEDGE_ROOT_REVISION_ID,
              description: '关系紧张，但仍关心彼此。',
              displayName: '父子关系',
              participants: [
                {
                  nodeId: KNOWLEDGE_FATHER_ID,
                  ordinal: 0,
                  roleKey: 'nos.role.kinship.parent',
                },
                {
                  nodeId: KNOWLEDGE_SON_ID,
                  ordinal: 1,
                  roleKey: 'nos.role.kinship.child',
                },
              ],
              relationshipId: KNOWLEDGE_RELATIONSHIP_ID,
              relationshipNodeRevisionId: KNOWLEDGE_RELATIONSHIP_REVISION_ID,
              relationshipTypeKey: 'nos.relationship.kinship.parent_child',
              version: 1,
            },
          ],
          revision: storyKnowledgeRevision(KNOWLEDGE_ROOT_REVISION_ID, null, 1),
          worldOrdinal: parsed.payload.worldOrdinal,
        },
      };
    }
    if (request.operation === STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION) {
      const parsed = storyKnowledgeCommitChangeSetRequestSchema.parse(request);
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          changeSetId: parsed.payload.changeSetId,
          changed: {
            effectIds: parsed.payload.effects.map((effect) => effect.effectId),
            eventIds: parsed.payload.events.map((event) => event.eventId),
            evidenceIds: parsed.payload.evidence.map((evidence) => evidence.evidenceId),
            factIds: parsed.payload.facts.map((fact) => fact.factId),
            nodeIds: parsed.payload.nodes.map((node) => node.nodeId),
            relationshipIds: parsed.payload.relationships.map(
              (relationship) => relationship.relationshipId,
            ),
          },
          revision: storyKnowledgeRevision(
            KNOWLEDGE_SECOND_REVISION_ID,
            KNOWLEDGE_ROOT_REVISION_ID,
            2,
          ),
        },
      };
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function storyKnowledgeRevision(
  revisionId: string,
  parentRevisionId: string | null,
  sequence: number,
) {
  return {
    branchId: MAIN_BRANCH_ID,
    createdAt: NOW,
    ontologyPackageId: CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
    parentRevisionId,
    projectId: PROJECT_ID,
    revisionId,
    sequence,
    status: 'draft' as const,
  };
}

function characterSaveArguments() {
  const character = (characterKey: string, name: string, role: 'opponent' | 'protagonist') => ({
    aliases: [],
    appearance: {
      everydayStyle: '简洁、实用的日常穿着。',
      hairAndMakeup: '自然克制的日常状态。',
      identityMarkers: ['随身携带旧照片'],
      stablePhysicalTraits: ['长期睡眠不足的疲态'],
    },
    arcDirection: '从回避对质走向承担自己的选择。',
    blindSpot: '把沉默当成不会伤害别人的保护。',
    bottomLine: '不让无辜者继续承担错误。',
    centralConflict: '追查真相会擕裂最想保住的关系。',
    characterKey,
    description: `${name}是家庭真相线的核心人物。`,
    desire: '让自己对过去的解释成为唯一版本。',
    episodeStates: [1, 2, 3].map((episodeNumber) => ({
      action: `第${String(episodeNumber)}集采取一次不可撤回的查证行动。`,
      consequence: `第${String(episodeNumber)}集结束后失去一种逃避空间。`,
      knownFacts: [`已确认第${String(episodeNumber)}层信息。`],
      mistakenBeliefs: episodeNumber === 3 ? [] : ['仍误判对方的真正动机。'],
      relationshipPosition: `关系进入第${String(episodeNumber)}阶段。`,
      resistance: '坚持旧叙述，拒绝暴露软弱。',
      resources: ['已持有的线索', '个人记忆'],
      trigger: '新证据推翻上一层解释。',
    })),
    externalGoal: '在时限前确认全部事实。',
    fear: '害怕真相证明自己一直误解亲近的人。',
    internalNeed: '学会区分理解动机与免除责任。',
    limitations: ['时间有限', '无法独自验证全部记录'],
    name,
    personalityTraits: ['敏锐', '克制', '固执'],
    prohibitedBehaviors: ['不能无证据地突然原谅'],
    resources: ['查证能力', '旧记录'],
    role,
    secrets: ['曾私下保留一份没有交出的证据。'],
    speechStyle: '短句，先问证据再谈感受。',
    storyFunction: role === 'protagonist' ? '主动追查并作出最终选择。' : '用隐瞒制造持续阻力。',
  });
  return {
    changeKey: 'character-v1',
    characters: [
      character('daughter', '林遥', 'protagonist'),
      character('father', '林正', 'opponent'),
    ],
    instruction: '根据正式故事完成人物和关系设计。',
    relationships: [
      {
        changes: [
          {
            after: '开始对质',
            before: '彼此回避',
            cause: '新证据出现',
            episodeNumber: 1,
          },
        ],
        coreTension: '主角要真相，对手害怕承担责任。',
        finalState: '承认伤害后保持边界并开始诚实对话。',
        fromCharacterKey: 'daughter',
        fromWants: '要求对方完整说明旧事。',
        label: '破裂的家庭关系',
        relationshipKey: 'daughter-father',
        startState: '多年疏远且互不信任。',
        toCharacterKey: 'father',
        toWants: '保住对方对家庭最后的记忆。',
        type: 'opposition' as const,
        withheldTruth: ['对手曾默许错误指控。'],
      },
    ],
    summary: '围绕真相知情权建立两人的对抗引擎。',
  };
}

function storySaveArguments() {
  return {
    changeKey: 'old-photo-studio-v1',
    completeStory: {
      causalSpine: {
        causalChain: [
          {
            cause: '母亲在照相馆交接现场拍下完整的账本证据。',
            effect: '家族长辈以女儿的安全要挟父亲隐瞒照片和账本。',
          },
          {
            cause: '父亲因恐惧选择沉默，并默认旧员工承担嫌疑。',
            effect: '女儿误解父亲直接伤害母亲，愤怒离开家庭多年。',
          },
          {
            cause: '封存的最后一卷底片在拆迁倒计时前重新出现。',
            effect: '父女必须补齐证据、公开真相，并分别承担自己的代价。',
          },
        ],
        setupPayoffs: [
          {
            introducedInEpisode: 1,
            payoff: '第三集划痕与账本编号重合，形成完整证据。',
            payoffEpisode: 3,
            setup: '第一集底片边缘出现三道重复划痕。',
          },
        ],
        storyTruth:
          '母亲发现家族长辈挪用公款后主动带走部分证据，父亲没有伤害她，却因恐惧选择沉默并让旧员工背负嫌疑。母亲离开是为了保存证据和保护年幼女儿；最后一张底片留下了账本编号、拍摄时间和她对整件事的完整说明。',
      },
      ending: {
        centralQuestionAnswer:
          '父女在拆迁前还原母亲主动离开的真实原因，用完整证据洗清旧员工的嫌疑，并公开父亲当年选择沉默所造成的伤害。',
        cost: '父亲失去家族支持，照相馆也无法保住。',
        finalState: '照相馆被拆除，证据完成备份，父女带着母亲影像离开。',
        protagonistChoice: '女儿选择公开证据，同时拒绝替父亲粉饰当年的沉默。',
        relationshipOutcome: '父女没有立刻恢复亲密，但建立了不再隐瞒的新关系。',
      },
      episodes: [1, 2, 3].map((episodeNumber) => ({
        closingHook: `第${String(episodeNumber)}集以新证据或最终选择结束。`,
        complication: `第${String(episodeNumber)}集调查触动家族利益并遭到阻止。`,
        decision: `女儿依据第${String(episodeNumber)}集的新证据作出不可撤销的决定。`,
        episodeGoal: `完成第${String(episodeNumber)}阶段的底片调查。`,
        episodeNumber,
        openingHook: `第${String(episodeNumber)}集开场出现新的底片异常。`,
        revelation: `第${String(episodeNumber)}集证据改变了女儿对父亲的判断。`,
        stateChange: `第${String(episodeNumber)}集把调查和父女关系推进到阶段${String(episodeNumber)}。`,
        synopsis: `女儿围绕第${String(episodeNumber)}阶段目标调查底片，父亲和家族阻止她继续。新证据改变了她的判断，她据此作出选择，使调查信息和父女关系都发生实际变化。`,
        title: `第${String(episodeNumber)}张底片`,
      })),
      synopsis:
        '离家多年的女儿回到即将拆除的旧照相馆，在父亲封死的暗房里找到母亲失踪当天留下的底片。逐张显影后，她发现母亲拍下家族长辈挪用公款的证据，父亲虽然没有伤害母亲，却因恐惧选择沉默并让旧员工背负嫌疑。面对家族以保住照相馆为条件的交换，女儿选择公开证据，父亲也承认责任。照相馆最终拆除，父女没有立刻和好，却建立了不再隐瞒的新关系。',
    },
    decisionProposals: [],
    instruction: '写一个父女在旧照相馆里追查失踪母亲真相的三集悬疑故事。',
    logline: '父女必须在旧照相馆拆除前，从最后一张底片中找出母亲失踪的真相。',
    openQuestions: [],
    rationale: '让底片线索同时推动悬疑和父女关系。',
    storyCore: {
      centralConflict: {
        dilemma: '父亲必须在保护女儿与承认自己隐瞒真相之间选择。',
        opposition: '家族隐瞒和即将拆除的现场持续阻止调查。',
      },
      dramaticQuestion: '父女能否在拆迁前查清母亲失踪的真相？',
      emotionalPromise: {
        audienceExperience: '观众在逐张显影的线索中经历家庭裂痕被揭开。',
        endingDirection: '真相公开，照相馆消失，父女重新决定如何成为家人。',
      },
      premise: '三天后拆除的旧照相馆里，疏远父女通过母亲留下的底片追查失踪真相。',
      protagonistDrive: {
        externalGoal: '女儿要在拆迁前找齐底片证据。',
        innerNeed: '她需要停止用愤怒替代哀伤。',
        role: '离家多年、会冲洗旧底片的女儿。',
      },
      stakes: {
        personal: '女儿会永远失去理解母亲的机会。',
        relational: '父亲继续隐瞒就会彻底失去女儿。',
        wider: '一名被错误指责的旧员工无法洗清嫌疑。',
      },
      storyEngine: {
        escalationPattern: '每张底片推翻上一层解释并把嫌疑指向更亲近的人。',
        recurringMechanism: '父女寻找、冲洗并比对一张底片，再进行一次关系对质。',
      },
      thematicArgument: {
        counterPosition: '为了保护家人，沉默比真相安全。',
        position: '家庭必须共同承担真相带来的痛苦。',
        transformation: '女儿从定罪父亲转向要求共同承担，父亲从控制真相转向交出选择权。',
      },
    },
    themeDirection: '真相与家庭责任。',
    title: '最后一张底片',
  };
}

function storySaveArgumentsWithoutMechanicalIndexes() {
  const arguments_ = storySaveArguments();
  return {
    ...arguments_,
    completeStory: {
      ...arguments_.completeStory,
      causalSpine: {
        ...arguments_.completeStory.causalSpine,
        setupPayoffs: arguments_.completeStory.causalSpine.setupPayoffs.map((item) => ({
          payoff: item.payoff,
          setup: item.setup,
        })),
      },
      episodes: arguments_.completeStory.episodes.map((episode) => ({
        closingHook: episode.closingHook,
        complication: episode.complication,
        decision: episode.decision,
        episodeGoal: episode.episodeGoal,
        openingHook: episode.openingHook,
        revelation: episode.revelation,
        stateChange: episode.stateChange,
        synopsis: episode.synopsis,
        title: episode.title,
      })),
    },
  };
}

function kernelRequest(
  privacy: 'cloud-allowed' | 'local-only' = 'cloud-allowed',
  overview: NarrativeOverview | null = narrativeOverview,
  storyboardIssues: {
    readonly panels: readonly string[];
    readonly release: readonly string[];
    readonly shots: readonly string[];
  } = { panels: [], release: [], shots: [] },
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
    if (request.operation === NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          committedAt: NOW,
          completionLevel: 'full_story_design',
          episodeCount: 3,
          logline: '父女必须在旧照相馆拆除前，从最后一张底片中找出母亲失踪的真相。',
          skillName: 'story-design',
          skillVersion: '2',
          themeDirection: '真相与家庭责任。',
          title: '最后一张底片',
          version: 2,
        },
      };
    }
    if (request.operation === NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          characterCount: 2,
          committedAt: NOW,
          completionLevel: 'full_character_design',
          relationshipCount: 1,
          skillName: 'character-design',
          skillVersion: '1',
          version: 1,
        },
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
    if (request.operation === PROJECT_START_AUTONOMOUS_CREATION_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: autonomousProjectRun('running'),
      };
    }
    if (request.operation === PROJECT_GET_AUTONOMOUS_CREATION_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: autonomousProjectRun('running'),
      };
    }
    if (request.operation === PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: autonomousProjectRun('running'),
      };
    }
    if (request.operation === PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: autonomousProjectRun('cancelled'),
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
    if (request.operation === PRODUCTION_GET_SHOT_WORKSPACE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          currentSequence: null,
          freshness: {
            assessedAt: NOW,
            issues: storyboardIssues.shots.map((message) => ({
              code: 'CONTRACT_INCOMPLETE' as const,
              fieldPath: 'scriptSceneId',
              message,
              severity: 'error' as const,
            })),
            readiness: 'unknown',
            ruleVersion: 'nos.shot-contract.validation:v1',
          },
          planVersions: [],
          projectId: PROJECT_ID,
          sceneRef: null,
          sequenceVersions: [],
          state: 'empty',
          upstream: null,
        },
      };
    }
    if (request.operation === PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          checkpoints: [],
          currentDraft: null,
          currentTimingPlan: null,
          draftSessions: [],
          issues: [...storyboardIssues.panels],
          panelVersions: [],
          projectId: PROJECT_ID,
          scriptSceneRef: null,
          state: 'empty',
          timingPlanVersions: [],
        },
      };
    }
    if (request.operation === PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          animaticTimelineVersions: [],
          continuityReports: [],
          currentAnimaticTimelineVersionId: null,
          currentContinuityReportVersionId: null,
          currentReleaseId: null,
          intentionalDeviations: [],
          issues: [...storyboardIssues.release],
          projectId: PROJECT_ID,
          releases: [],
          scriptSceneRef: null,
          state: 'empty',
        },
      };
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function autonomousProjectRun(
  status: AutonomousProjectCreationRun['status'],
): AutonomousProjectCreationRun {
  const terminal = status === 'cancelled' || status === 'completed' || status === 'failed';
  return {
    activeChild: null,
    activeStageId: terminal ? null : 'story',
    authorization: 'user_scoped_auto_adopt',
    blocked:
      status === 'blocked'
        ? {
            code: 'MODEL_UNAVAILABLE',
            episodeContractId: null,
            message: 'Internal model error for 102f4e65-ff35-4f51-a2ee-47f974b52326.',
            scriptSceneId: null,
            stageId: 'story',
          }
        : null,
    completedAt: terminal ? NOW : null,
    completedStageIds: [],
    createdAt: NOW,
    failure:
      status === 'failed' ? { code: 'PROJECT_FAILED', message: 'Internal project error.' } : null,
    policy: 'auto_adopt_with_gates',
    progress: {
      episodes: { completed: 0, total: 0 },
      scenes: { completed: 0, total: 0 },
      stages: { completed: 0, total: 2 },
    },
    projectId: PROJECT_ID,
    resumeCount: 0,
    runId: AUTONOMOUS_PROJECT_RUN_ID,
    status,
    target: 'formal_screenplays',
    updatedAt: NOW,
    version: status === 'cancelled' ? 2 : 1,
  };
}

function screenplayRequest(readiness: 'actionable' | 'none' | 'stale' = 'none') {
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION) {
      const payload = request.payload as { readonly episodeContractId: string | null };
      return screenplayWorkspaceSuccess(
        request,
        payload.episodeContractId === null
          ? screenplayOverviewWorkspace
          : screenplayCandidateWorkspace(readiness),
      );
    }
    if (request.operation === NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION) {
      return screenplayWorkspaceSuccess(request, screenplayRunningWorkspace);
    }
    if (request.operation === NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION) {
      return screenplayWorkspaceSuccess(request, screenplayBatchWorkspace);
    }
    if (request.operation === NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { script: structuredScriptVersion, workspace: screenplayAdoptedWorkspace },
      };
    }
    if (request.operation === NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION) {
      return screenplayWorkspaceSuccess(request, screenplayRejectedWorkspace);
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function screenplayReadRequest() {
  const base = kernelRequest();
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === NARRATIVE_GET_PLOT_PLAN_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { currentVersion: screenplayPlotPlan, projectId: PROJECT_ID, state: 'ready' },
      };
    }
    if (request.operation === NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION) {
      return screenplayWorkspaceSuccess(request, screenplayAdoptedWorkspace);
    }
    if (request.operation === NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { items: [structuredScriptVersion], projectId: PROJECT_ID, state: 'ready' },
      };
    }
    return base(request);
  });
}

function directingRequest(readiness: 'actionable' | 'none' | 'stale' = 'none') {
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION) {
      return screenplayWorkspaceSuccess(request, screenplayOverviewWorkspace);
    }
    if (request.operation === NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: { items: [structuredScriptVersion], projectId: PROJECT_ID, state: 'ready' },
      };
    }
    if (request.operation === PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION) {
      return sceneDirectingWorkspaceSuccess(request, directingEmptyWorkspace);
    }
    if (request.operation === PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION) {
      return sceneDirectingWorkspaceSuccess(request, directingCandidateWorkspace(readiness));
    }
    if (request.operation === PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION) {
      return sceneDirectingWorkspaceSuccess(request, directingRejectedWorkspace);
    }
    if (request.operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION) {
      return sceneShotWorkspaceSuccess(request, shotEmptyWorkspace);
    }
    if (request.operation === PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION) {
      return storyboardPanelWorkspaceSuccess(request, panelEmptyWorkspace);
    }
    if (request.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          activeStageId: 'shots',
          authorization: 'user_scoped_auto_adopt',
          blocked: null,
          childRunId: null,
          completedAt: null,
          completedStageIds: ['directing'],
          createdAt: NOW,
          failure: null,
          policy: 'auto_adopt_with_gates',
          progress: { completed: 1, total: 3 },
          projectId: PROJECT_ID,
          resumeCount: 0,
          runId: AUTONOMOUS_SCENE_RUN_ID,
          scriptSceneId: SCRIPT_SCENE_ID,
          stageAttempt: 0,
          status: 'running',
          target: 'storyboard_formal',
          updatedAt: NOW,
          version: 2,
        },
      };
    }
    throw new Error(`Unexpected Kernel operation: ${request.operation}`);
  });
}

function continuityRequest() {
  const base = directingRequest();
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          animaticTimelineVersions: [],
          continuityReports: [],
          currentAnimaticTimelineVersionId: null,
          currentContinuityReportVersionId: null,
          currentReleaseId: null,
          intentionalDeviations: [],
          issues: [],
          projectId: PROJECT_ID,
          releases: [],
          scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
          state: 'ready',
        },
      };
    }
    if (request.operation === PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: continuityReport,
      };
    }
    return base(request);
  });
}

function generationHandoffRequest() {
  const base = directingRequest();
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          currentHandoff: null,
          history: [],
          issues: [],
          projectId: PROJECT_ID,
          scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
          state: 'empty',
        },
      };
    }
    if (request.operation === PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          blockers: [
            {
              code: 'MISSING_CONTINUITY_REPORT',
              message: '先完成这场戏的连续性检查。',
              scope: 'continuity',
              sequenceItemId: null,
            },
          ],
          compilerVersion: 'nos.scene-media-handoff.compiler:v1',
          contentHash: 'a'.repeat(64),
          createdAt: NOW,
          createdBy: 'system',
          generationHandoffId: GENERATION_HANDOFF_ID,
          generationHandoffVersionId: GENERATION_HANDOFF_VERSION_ID,
          parentVersionId: null,
          projectId: PROJECT_ID,
          readiness: 'blocked',
          reason: '第一场现在能出关键画面和视频了吗？还缺什么就直接告诉我。',
          scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
          units: [],
          upstream: {
            continuityReportVersionId: null,
            deliveryClassificationVersionId: DELIVERY_CLASSIFICATION_VERSION_ID,
            shotPlanVersionIds: [],
            shotSequenceVersionId: null,
            storyboardPanelVersionIds: [],
            timingPlanVersionId: null,
          },
          version: 1,
        },
      };
    }
    return base(request);
  });
}

function storyboardPanelWorkspaceSuccess(
  request: InternalKernelRequest,
  workspace: StoryboardPanelAgentWorkspace,
): InternalKernelResponse {
  if (request.operation !== PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION) {
    throw new Error('Expected Storyboard Panel workspace operation.');
  }
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: workspace,
  };
}

function sceneShotWorkspaceSuccess(
  request: InternalKernelRequest,
  workspace: SceneShotAgentWorkspace,
): InternalKernelResponse {
  if (request.operation !== PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION) {
    throw new Error('Expected scene-shot workspace operation.');
  }
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: workspace,
  };
}

function sceneDirectingWorkspaceSuccess(
  request: InternalKernelRequest,
  workspace: SceneDirectingAgentWorkspace,
): InternalKernelResponse {
  if (
    request.operation !== PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION &&
    request.operation !== PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION &&
    request.operation !== PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION
  ) {
    throw new Error('Expected scene-directing workspace operation.');
  }
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: workspace,
  };
}

function screenplayWorkspaceSuccess(
  request: InternalKernelRequest,
  workspace: ScreenplayAgentWorkspace,
): InternalKernelResponse {
  if (
    request.operation !== NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION &&
    request.operation !== NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION &&
    request.operation !== NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION &&
    request.operation !== NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION
  ) {
    throw new Error('Expected screenplay workspace operation.');
  }
  return {
    ok: true,
    operation: request.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: request.requestId,
    result: workspace,
  };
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
    completeStory: null,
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

const screenplayPlotPlan = {
  arcContracts: [],
  beatContracts: [
    {
      action: '林舟检查桌上的湿船票。',
      beatContractId: BEAT_CONTRACT_ID,
      createdAt: NOW,
      createdBy: 'user',
      goal: '确认船票是谁留下的。',
      informationChange: '船票背面的记号指向父亲。',
      nextBeatContractId: null,
      order: 0,
      previousBeatContractId: null,
      reaction: '林舟压低声音询问楼上是否有人。',
      referencedStoryEventIds: [],
      sceneContractId: SCENE_CONTRACT_ID,
      stateDeltaRequirements: [],
      version: 1,
    },
  ],
  branchId: MAIN_BRANCH_ID,
  canonScopeId: CANON_SCOPE_ID,
  climaxContract: {
    activeChoice: '林舟选择公开父亲留下的证据。',
    aftermath: '港口开始共同面对旧事故。',
    allowedUnresolvedObligationIds: [],
    climaxContractId: CLIMAX_CONTRACT_ID,
    cost: '林舟必须承担真相带来的关系破裂。',
    createdAt: NOW,
    createdBy: 'user',
    failureRisk: '证据被毁，旧事故继续被掩盖。',
    finalCharacterState: '林舟接受同伴共同作证。',
    irreversibleStateDeltaRequirements: [
      {
        fromState: 'opened',
        kind: 'obligation_transition_required',
        obligationId: DRAMATIC_OBLIGATION_ID,
        toState: 'fulfilled',
      },
    ],
    mustResolveObligationIds: [DRAMATIC_OBLIGATION_ID],
    opposingForce: '试图继续掩盖事故的人。',
    predecessorStoryEventIds: [],
    primaryPlotThreadId: PLOT_THREAD_ID,
    protagonistCharacterId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
    requiredSetupObligationIds: [DRAMATIC_OBLIGATION_ID],
    themeQuestion: '公开真相是否值得个人代价？',
    version: 1,
  },
  contentHash: '7'.repeat(64),
  createdAt: NOW,
  createdBy: 'user',
  dramaticObligations: [
    {
      actualPayoffSceneContractId: SCENE_CONTRACT_ID,
      authorReason: null,
      createdAt: NOW,
      createdBy: 'user',
      dramaticObligationId: DRAMATIC_OBLIGATION_ID,
      expectedPayoff: '船票背面的记号揭示父亲仍在传递线索。',
      importance: 5,
      kind: 'promise',
      lifecycleState: 'fulfilled',
      payoffDiscourseRange: { endOrdinal: 2, startOrdinal: 1 },
      plotThreadId: PLOT_THREAD_ID,
      setupSceneContractId: SCENE_CONTRACT_ID,
      title: '父亲留下的线索',
      version: 1,
    },
  ],
  episodeContracts: [
    {
      createdAt: NOW,
      createdBy: 'user',
      endingHook: '楼上传来一声木板轻响。',
      episodeContractId: EPISODE_CONTRACT_ID,
      episodeNumber: 1,
      logline: '林舟在旧灯塔发现一张不该出现的湿船票。',
      openingHook: '雾笛声先进入空无一人的灯塔。',
      sceneContractIds: [SCENE_CONTRACT_ID],
      seasonNumber: 1,
      targetDurationSeconds: 90,
      title: '雾灯',
      version: 1,
    },
  ],
  ontologyReleaseId: 'core:narrative:v1',
  plotChangeSet: {
    actor: 'user',
    createdAt: NOW,
    fromPlotPlanVersionId: null,
    plotChangeSetId: PLOT_CHANGE_SET_ID,
    reason: '建立测试剧情规划。',
    toPlotPlanVersionId: PLOT_PLAN_VERSION_ID,
  },
  plotPlanId: PLOT_PLAN_ID,
  plotPlanVersionId: PLOT_PLAN_VERSION_ID,
  plotThreads: [
    {
      arcContractIds: [],
      conflict: '林舟必须在追查真相和保护自己之间选择。',
      createdAt: NOW,
      createdBy: 'user',
      endSceneContractId: SCENE_CONTRACT_ID,
      endingRequirement: '湿船票推动林舟继续调查。',
      goal: '查明父亲失踪和幽灵船之间的关系。',
      kind: 'primary',
      participantCharacterIds: ['735a49c2-fd8a-4648-b73d-5ce119086d95'],
      phase: 'setup',
      plotThreadId: PLOT_THREAD_ID,
      startSceneContractId: SCENE_CONTRACT_ID,
      title: '雾灯线索',
      version: 1,
    },
  ],
  projectId: PROJECT_ID,
  realityFrameId: MAIN_REALITY_FRAME_ID,
  reason: '建立可用于剧本读取测试的正式剧情规划。',
  reviewStatus: 'accepted',
  sceneContracts: [
    {
      advancesObligationIds: [DRAMATIC_OBLIGATION_ID],
      closesObligationIds: [DRAMATIC_OBLIGATION_ID],
      createdAt: NOW,
      createdBy: 'user',
      disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
      discourseRange: { endOrdinal: 2, startOrdinal: 1 },
      exitState: '林舟决定继续追查父亲留下的线索。',
      forbiddenStoryEventIds: [],
      goal: '确认湿船票的来源。',
      hook: '船票背面有父亲惯用的记号。',
      locationStoryEntityId: '83b8f769-d3f7-48fe-a627-70bb87ea49b2',
      nextPreconditions: ['林舟已经取得湿船票。'],
      obstacle: '灯塔内可能还有未知的人。',
      plotThreadIds: [PLOT_THREAD_ID],
      povCharacterId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
      preconditions: ['林舟进入旧灯塔。'],
      presentCharacterIds: ['735a49c2-fd8a-4648-b73d-5ce119086d95'],
      productionNotes: '',
      realizationConstraints: ['保持单一视角。'],
      requiredActions: ['林舟检查湿船票。'],
      requiredChoices: [],
      requiredStoryEventIds: [],
      sceneContractId: SCENE_CONTRACT_ID,
      stateDeltaRequirements: [],
      title: '检查湿船票',
      turn: '船票背面的记号指向父亲。',
      version: 1,
      worldRange: { endOrdinal: 2, startOrdinal: 1 },
    },
  ],
  sceneTreatments: [],
  storyBaseline: worldState.baseline,
  themeStatement: '公开真相需要承担代价。',
  version: 1,
} satisfies PlotPlanVersion;

const screenplayDraft: StructuredScriptDraft = {
  actionBlocks: [
    {
      order: 0,
      referencedStoryEventIds: [],
      scriptActionBlockId: SCRIPT_ACTION_ID,
      scriptBeatId: SCRIPT_BEAT_ID,
      text: '林舟推开灯塔铁门，先听见雾笛，再看见桌上的湿船票。',
    },
  ],
  dialogueInteractions: [],
  dialogueLines: [
    {
      communicatedPropositionIds: [],
      continuationOfDialogueLineId: null,
      deliveryIntent: '压低声音，不惊动楼上的人。',
      dialogueLineId: DIALOGUE_LINE_ID,
      emotionalIntent: '试探中藏着恐惧。',
      isVoiceOver: false,
      language: 'zh-CN',
      order: 1,
      referencedStoryEventIds: [],
      scriptBeatId: SCRIPT_BEAT_ID,
      speakerCharacterId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
      speechPresentationIntent: 'on_screen',
      targetDurationMilliseconds: 2_000,
      text: '谁把船票放在这里？',
    },
  ],
  language: 'zh-CN',
  performanceBeats: [
    {
      actionBlockId: SCRIPT_ACTION_ID,
      audibility: 'audible',
      characterIds: ['735a49c2-fd8a-4648-b73d-5ce119086d95'],
      durationIntent: { kind: 'qualitative', value: 'short' },
      kind: 'breath',
      note: '问完后短促地吸一口气。',
      order: 2,
      scriptBeatId: SCRIPT_BEAT_ID,
      scriptPerformanceBeatId: PERFORMANCE_BEAT_ID,
    },
  ],
  scenes: [
    {
      entryText: '雾笛声先进入画面。',
      exitText: '楼上传来一声木板轻响。',
      heading: '内·旧灯塔一层·夜',
      order: 0,
      productionNotes: '保持低照度和克制表演。',
      sceneContractId: SCENE_CONTRACT_ID,
      scriptSceneId: SCRIPT_SCENE_ID,
      summary: '林舟发现不该出现的旧船票。',
    },
  ],
  scriptBeats: [
    {
      beatContractId: BEAT_CONTRACT_ID,
      order: 0,
      realizationSummary: '船票让林舟第一次怀疑父亲仍在传递信息。',
      scriptBeatId: SCRIPT_BEAT_ID,
      scriptSceneId: SCRIPT_SCENE_ID,
    },
  ],
  title: '第1集 雾灯',
};

const structuredScriptVersion: StructuredScriptVersion = {
  actionBlocks: screenplayDraft.actionBlocks.map((item) => ({
    ...item,
    createdAt: NOW,
    createdBy: 'user',
    version: 1,
  })),
  branchId: MAIN_BRANCH_ID,
  canonScopeId: CANON_SCOPE_ID,
  contentHash: 'd'.repeat(64),
  createdAt: NOW,
  createdBy: 'user',
  dialogueInteractions: [],
  dialogueLines: screenplayDraft.dialogueLines.map((item) => ({
    ...item,
    createdAt: NOW,
    createdBy: 'user',
    version: 1,
  })),
  language: 'zh-CN',
  narrativeRealizationId: NARRATIVE_REALIZATION_ID,
  performanceBeats: screenplayDraft.performanceBeats.map((item) => ({
    ...item,
    createdAt: NOW,
    createdBy: 'user',
    version: 1,
  })),
  plotPlanVersionId: PLOT_PLAN_VERSION_ID,
  projectId: PROJECT_ID,
  realityFrameId: MAIN_REALITY_FRAME_ID,
  reason: '采用第 1 集候选。',
  reviewStatus: 'draft',
  scenes: screenplayDraft.scenes.map((item) => ({
    ...item,
    createdAt: NOW,
    createdBy: 'user',
    version: 1,
  })),
  scriptBeats: screenplayDraft.scriptBeats.map((item) => ({
    ...item,
    createdAt: NOW,
    createdBy: 'user',
    version: 1,
  })),
  scriptChangeSet: {
    actor: 'user',
    createdAt: NOW,
    fromStructuredScriptVersionId: null,
    reason: '采用第 1 集候选。',
    scriptChangeSetId: SCRIPT_CHANGE_SET_ID,
    toStructuredScriptVersionId: SCRIPT_VERSION_ID,
  },
  storyBaseline: worldState.baseline,
  structuredScriptVersionId: SCRIPT_VERSION_ID,
  title: screenplayDraft.title,
  version: 1,
};

const directingUpstream = {
  cinematicVocabularyReleaseId: 'nos.cinematic.core:v1',
  deliveryBriefReleaseId: '990c8de6-65e5-4610-972e-ee5f8836e53f',
  directingKnowledgeBindingVersionId: '71456aa9-2a14-4f7e-ae42-a75419a8c858',
  directingRulePackReleaseId: 'nos.directing.foundation:v1',
  scriptReleaseId: 'ef6e3d97-c9f6-4d1a-9c24-d01c3b7cd3ab',
  visualBibleReleaseId: 'ef64a4ec-4204-4bba-beeb-a234db3507bc',
};

const directingProposal: NonNullable<SceneDirectingAgentWorkspace['latestCandidate']>['content'] = {
  analysis: {
    audienceInformation: [],
    beatAnalyses: [
      {
        audienceIntent: 'hide' as const,
        conflict: '林舟想确认船票来历，却不愿先暴露自己的恐惧。',
        objective: '让林舟确认船票是有人故意留下的。',
        performanceActions: ['林舟先听楼上的动静，再把船票移到灯下。'],
        scriptBeatId: SCRIPT_BEAT_ID,
        strategy: '先让声音和人物反应建立压力，再让证据进入画面。',
        subtext: '林舟已经猜到这张船票和父亲有关。',
        turningPoint: '林舟发现船票背面有父亲惯用的记号。',
      },
    ],
    conflict: '追查真相和掩饰恐惧同时发生。',
    exitState: '林舟决定独自上楼确认来人。',
    mustPreserve: ['楼上的木板声必须发生在林舟看清记号之后。'],
    objective: '让旧船票成为主动追查的触发点，同时保留幽灵船的未知。',
    pointOfViewCharacterIds: ['735a49c2-fd8a-4648-b73d-5ce119086d95'],
    prohibitedEarlyDisclosurePropositionIds: [],
    requiredDialogueLineIds: [DIALOGUE_LINE_ID],
    valueShift: { from: '试探', to: '确认有人引导他继续调查' },
  },
  approach: '保持静观机位，让雾笛、背影和停顿先于船票细节出现。',
  coverage: {
    coverageUnits: [
      {
        alternativeStrategy: '空间不足时改为林舟肩后中景。',
        continuityProtections: ['axis', 'eyeline'],
        coverageType: 'master' as const,
        coverageUnitId: 'dc972d98-5f20-40e2-bc17-af37a58eeaa4',
        coveredActionBlockIds: [SCRIPT_ACTION_ID],
        coveredDialogueLineIds: [DIALOGUE_LINE_ID],
        coveredScriptBeatIds: [SCRIPT_BEAT_ID],
        performanceActions: ['保留拿起船票前的停顿。'],
        purpose: '保护雾笛、发现船票和楼上异响三个连续动作。',
        required: true,
      },
    ],
    editorialRiskNotes: ['不能在林舟确认四周无人前切到船票特写。'],
  },
  openQuestions: ['楼上异响是否需要伴随一瞬间的灯光变化？'],
  profile: null,
  staging: {
    movements: [
      {
        description: '林舟从铁门边走到旧桌前，始终没有完全背对楼梯。',
        fromAnchorId: 'c77fd188-07c9-4dd9-8791-2821a57ea228',
        interactionEntityId: SCENE_CONTRACT_ID,
        movementId: 'd85a9575-e6f4-4210-b6b3-e6ee1cbd706f',
        order: 0,
        scriptActionBlockId: SCRIPT_ACTION_ID,
        scriptBeatId: SCRIPT_BEAT_ID,
        storyEntityId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
        toAnchorId: '89428657-28c1-4c04-8073-ff678dc54142',
      },
    ],
    participants: [
      {
        entryAnchorId: 'c77fd188-07c9-4dd9-8791-2821a57ea228',
        exitAnchorId: '89428657-28c1-4c04-8073-ff678dc54142',
        finalFacing: 'camera_left' as const,
        initialEyelineTargetEntityId: SCENE_CONTRACT_ID,
        initialFacing: 'scene_front' as const,
        storyEntityId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
      },
    ],
    spatialAnchors: [
      {
        anchorKind: 'zone' as const,
        label: '铁门边',
        spatialAnchorId: 'c77fd188-07c9-4dd9-8791-2821a57ea228',
        storyEntityId: null,
      },
      {
        anchorKind: 'prop_position' as const,
        label: '旧桌',
        spatialAnchorId: '89428657-28c1-4c04-8073-ff678dc54142',
        storyEntityId: SCENE_CONTRACT_ID,
      },
    ],
    spatialAxis: '铁门、旧桌和楼梯形成三角关系，林舟始终守住通向出口的方向。',
  },
  summary: '用雾笛、背影和停顿把真相压在画外。',
};

const directingScene = {
  actionBlockIds: [SCRIPT_ACTION_ID],
  dialogueLineIds: [DIALOGUE_LINE_ID],
  heading: '内·旧灯塔一层·夜',
  order: 0,
  propositionIds: [],
  scriptBeatIds: [SCRIPT_BEAT_ID],
  scriptSceneId: SCRIPT_SCENE_ID,
  storyEntityIds: ['735a49c2-fd8a-4648-b73d-5ce119086d95'],
  version: 1,
};

const directingCandidate: NonNullable<SceneDirectingAgentWorkspace['latestCandidate']> = {
  baseCoveragePlanVersionId: null,
  baseDirectingProfileVersionId: null,
  baseSceneDramaticAnalysisVersionId: null,
  baseStagingPlanVersionId: null,
  candidateId: '8aa35352-f982-4dd8-acce-0e48f69229dd',
  content: directingProposal,
  createdAt: NOW,
  runId: '29506523-3b6f-4a32-b096-c9dc27a60fbe',
  sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  status: 'pending' as const,
  upstream: directingUpstream,
};

const directingEmptyWorkspace: SceneDirectingAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  latestCandidate: null,
  projectId: PROJECT_ID,
  reviewReadiness: { state: 'none' },
  scene: directingScene,
};

const shotEmptyWorkspace: SceneShotAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  latestCandidate: null,
  projectId: PROJECT_ID,
  reviewReadiness: { state: 'none' },
  scene: directingScene,
};

const panelEmptyWorkspace: StoryboardPanelAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  latestCandidate: null,
  projectId: PROJECT_ID,
  reviewReadiness: { state: 'none' },
  scene: directingScene,
};

const continuityReport: ContinuityEvaluationReport = {
  changeSet: {
    changeSetId: '906bbccf-f3c9-4fc5-9b41-f9b38415d001',
    changedFieldIds: ['overallResult', 'items'],
    createdAt: NOW,
    fromVersionId: null,
    reason: '检查正式分镜连续性。',
    targetId: '906bbccf-f3c9-4fc5-9b41-f9b38415d002',
    targetKind: 'continuity_report',
    toVersionId: '906bbccf-f3c9-4fc5-9b41-f9b38415d003',
  },
  contentHash: 'e'.repeat(64),
  continuityEdges: [],
  continuityObligations: [],
  continuityReportId: '906bbccf-f3c9-4fc5-9b41-f9b38415d002',
  continuityReportVersionId: '906bbccf-f3c9-4fc5-9b41-f9b38415d003',
  continuityStates: [],
  createdAt: NOW,
  createdBy: 'system',
  evaluationRunId: '906bbccf-f3c9-4fc5-9b41-f9b38415d004',
  impactAssessment: {
    changeSetId: '906bbccf-f3c9-4fc5-9b41-f9b38415d001',
    createdAt: NOW,
    impactAssessmentId: '906bbccf-f3c9-4fc5-9b41-f9b38415d005',
    items: [
      {
        area: 'timeline',
        reason: '连续性报告将作为生成前门禁。',
        requiresReview: false,
        severity: 'advisory',
      },
    ],
    ruleVersion: 'nos.storyboard.release-impact:v1',
  },
  intentionalDeviationVersionIds: [],
  items: [],
  overallResult: 'pass',
  parentVersionId: null,
  projectId: PROJECT_ID,
  reason: '检查人物走位、视线和道具位置。',
  ruleVersion: 'nos.storyboard.continuity.pre-generation:v1',
  scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  shotSequenceVersionId: '906bbccf-f3c9-4fc5-9b41-f9b38415d006',
  timingPlanVersionId: '906bbccf-f3c9-4fc5-9b41-f9b38415d007',
  version: 1,
};

function directingCandidateWorkspace(
  readiness: 'actionable' | 'none' | 'stale',
): SceneDirectingAgentWorkspace {
  return {
    ...directingEmptyWorkspace,
    candidateHistory: [directingCandidate],
    latestCandidate: directingCandidate,
    reviewReadiness:
      readiness === 'stale' ? { reason: 'scene_changed', state: 'stale' } : { state: readiness },
  };
}

const directingRejectedWorkspace: SceneDirectingAgentWorkspace = {
  ...directingEmptyWorkspace,
  candidateHistory: [{ ...directingCandidate, status: 'rejected' }],
  latestCandidate: { ...directingCandidate, status: 'rejected' },
  reviewReadiness: { state: 'closed' },
};

const screenplayEpisodes: ScreenplayAgentWorkspace['episodes'] = [
  {
    episodeContractId: EPISODE_CONTRACT_ID,
    episodeNumber: 1,
    narrativeRealizationId: NARRATIVE_REALIZATION_ID,
    sceneContractIds: [SCENE_CONTRACT_ID],
    seasonNumber: 1,
    state: 'planned',
    structuredScriptVersionId: null,
    title: '雾灯',
  },
  {
    episodeContractId: SECOND_EPISODE_CONTRACT_ID,
    episodeNumber: 2,
    narrativeRealizationId: null,
    sceneContractIds: [],
    seasonNumber: 1,
    state: 'planned',
    structuredScriptVersionId: null,
    title: '无名船票',
  },
];

const screenplayRun: NonNullable<ScreenplayAgentWorkspace['activeRun']> = {
  agentPresetVersionId: 'nos.screenplay-agent:v1',
  attemptCount: 1,
  basePlotPlanVersionId: PLOT_PLAN_VERSION_ID,
  baseScriptHandoffVersionId: SCRIPT_HANDOFF_VERSION_ID,
  baseStoryBaselineId: STORY_BASELINE_ID,
  baseStructuredScriptVersionId: null,
  completedAt: null,
  contextSnapshotId: SCREENPLAY_CONTEXT_ID,
  createdAt: NOW,
  episodeContractId: EPISODE_CONTRACT_ID,
  errorCode: null,
  modelId: 'deepseek-v4-pro',
  promptTemplateVersionId: 'nos.screenplay-prompt:v1',
  providerId: 'deepseek',
  runId: SCREENPLAY_RUN_ID,
  status: 'running',
};

const screenplayCandidate: NonNullable<ScreenplayAgentWorkspace['latestCandidate']> = {
  candidateId: SCREENPLAY_CANDIDATE_ID,
  content: {
    coverage: {
      nextScope: null,
      sceneContractIds: [SCENE_CONTRACT_ID],
      status: 'complete',
    },
    rationale: '让线索先落到动作和停顿里，避免角色直接解释谜底。',
    script: screenplayDraft,
    summary: '林舟在灯塔发现一张不该出现的旧船票。',
  },
  createdAt: NOW,
  episodeContractId: EPISODE_CONTRACT_ID,
  runId: SCREENPLAY_RUN_ID,
  status: 'pending',
};

const screenplayOverviewWorkspace: ScreenplayAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  episodeContractId: null,
  episodes: screenplayEpisodes,
  generationBatch: null,
  latestCandidate: null,
  messages: [],
  projectId: PROJECT_ID,
  reviewReadiness: { state: 'none' },
};

const screenplayRunningWorkspace: ScreenplayAgentWorkspace = {
  ...screenplayOverviewWorkspace,
  activeRun: screenplayRun,
  episodeContractId: EPISODE_CONTRACT_ID,
  episodes: screenplayEpisodes.map((episode) =>
    episode.episodeNumber === 1 ? { ...episode, state: 'generating' } : episode,
  ),
};

const screenplayBatchWorkspace: ScreenplayAgentWorkspace = {
  ...screenplayOverviewWorkspace,
  generationBatch: {
    batchId: SCREENPLAY_BATCH_ID,
    completedAt: null,
    createdAt: NOW,
    entries: [
      {
        attemptCount: 0,
        candidateId: null,
        entryId: SCREENPLAY_ENTRY_ID,
        episodeContractId: SECOND_EPISODE_CONTRACT_ID,
        errorCode: null,
        runId: null,
        status: 'queued',
      },
    ],
    status: 'running',
  },
};

function screenplayCandidateWorkspace(
  readiness: 'actionable' | 'none' | 'stale',
): ScreenplayAgentWorkspace {
  return {
    ...screenplayOverviewWorkspace,
    activeRun: { ...screenplayRun, completedAt: NOW, status: 'reviewable' },
    candidateHistory: [{ candidate: screenplayCandidate, instruction: null, revision: 1 }],
    episodeContractId: EPISODE_CONTRACT_ID,
    episodes: screenplayEpisodes.map((episode) =>
      episode.episodeNumber === 1 ? { ...episode, state: 'reviewable' } : episode,
    ),
    latestCandidate: screenplayCandidate,
    reviewReadiness:
      readiness === 'stale'
        ? { reason: 'base_story_changed', state: 'stale' }
        : { state: readiness },
  };
}

const screenplayAdoptedWorkspace: ScreenplayAgentWorkspace = {
  ...screenplayCandidateWorkspace('actionable'),
  activeRun: { ...screenplayRun, completedAt: NOW, status: 'reviewable' },
  episodes: screenplayEpisodes.map((episode) =>
    episode.episodeNumber === 1
      ? { ...episode, state: 'draft', structuredScriptVersionId: SCRIPT_VERSION_ID }
      : episode,
  ),
  latestCandidate: { ...screenplayCandidate, status: 'adopted' },
  reviewReadiness: { state: 'closed' },
};

const screenplayRejectedWorkspace: ScreenplayAgentWorkspace = {
  ...screenplayCandidateWorkspace('actionable'),
  latestCandidate: { ...screenplayCandidate, status: 'rejected' },
  reviewReadiness: { state: 'closed' },
};
