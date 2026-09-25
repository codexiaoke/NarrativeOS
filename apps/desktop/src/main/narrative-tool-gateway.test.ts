import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import {
  ARTIFACT_LIST_OPERATION,
  CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
  CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION,
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION,
  CREATIVE_DOCUMENT_PATCH_STORY_OPERATION,
  CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
  CREATIVE_DOCUMENT_WRITE_STORY_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
  PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PROJECT_OPEN_OPERATION,
  PROTOCOL_VERSION,
  STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
  STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
  STORY_KNOWLEDGE_INITIALIZE_OPERATION,
  mainAgentCharacterDesignContentSchema,
  mainAgentStoryDesignContentSchema,
  mergeCharacterDesignRevision,
  plotStructureStageProposalSchema,
  sceneMediaGenerationHandoffSchema,
  storyDocumentContentSchema,
  storyKnowledgeCommitChangeSetRequestSchema,
  storyKnowledgeGetSnapshotRequestSchema,
  type CharacterCreativeDocument,
  type CharacterRelationshipCreativeDocument,
  type ContinuityEvaluationReport,
  type NarrativeOverview,
  type PlotPlanVersion,
  type ProjectDetails,
  type SceneDirectingAgentWorkspace,
  type SceneMediaGenerationWorkspace,
  type SceneShotAgentWorkspace,
  type ScreenplayAgentWorkspace,
  type ScreenplayQualityReport,
  type StoryCreativeDocument,
  type StoryDevelopmentWorkflow,
  type StoryKnowledgeSnapshot,
  type StoryboardPanelAgentWorkspace,
  type StructuredScriptDraft,
  type StructuredScriptVersion,
  type TextModelSettings,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  InternalKernelRequest,
  InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import { sceneDirectingStagingRevisionOutputSchema } from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import {
  NARRATIVE_SKILL_NAMES,
  NARRATIVE_SKILL_TOOL_GROUPS,
  narrativeCallableToolName,
} from '@narrativeos/runtime-dsh';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createSceneShotOutputParameters } from '../../../kernel/src/modules/production/storyboard/agent/scene-shot-model-output';
import { createBatchShotReviewParameters } from '../../../kernel/src/modules/production/storyboard/agent/scene-shot-quality-review';
import { smokeShippedDshToolCatalog } from './dsh-tool-catalog-smoke';
import { parseScreenplayEvaluationContext } from './evaluation/replay-context';
import { SeededOutputReplay } from './evaluation/seeded-output-replay';
import { FLAT_CHARACTER_TOOLS } from './flat-character-tools';
import { ProjectAgentToolError } from './project-agent-query-service';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import type { ProjectImagePromptService } from './project-image-prompt-service';
import type { ProjectInternalCharacterVisualService } from './project-internal-character-visual-service';
import type { ProjectInternalDirectorService } from './project-internal-director-service';
import type { ProjectInternalProductionDesignService } from './project-internal-production-design-service';
import type { ProjectInternalWritingService } from './project-internal-writing-service';
import { ProjectMainAgentCharacterVisualToolService } from './project-main-agent-character-visual-tool-service';
import { ProjectMediaGenerationToolService } from './project-media-generation-tool-service';

import {
  NarrativeToolGateway,
  assertScreenplayRevisionRetryAvailable,
  assertScreenplaySaveAvailable,
  assertStorylineContextAvailable,
  claimSceneDispatch,
  compactCharacterContext,
  compactCharacterDesignForStoryline,
  compactStoryForStoryline,
  compactStoryKnowledgeForScreenplay,
  type NarrativeToolGatewayDependencies,
  type ProjectToolBinding,
} from './narrative-tool-gateway';
import { createEditableScreenplayEpisode } from './project-main-agent-screenplay-context';
import type { ScreenplayEditorialReview } from './screenplay-editorial-review';

const PROJECT_ID = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const CANON_SCOPE_ID = '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f';
const STORY_BASELINE_ID = '5e513641-4cca-4e5b-baba-865908046714';
const STORY_DESIGN_VERSION_ID = '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d';
const CREATIVE_DOCUMENT_ID = 'bf449226-76ff-4664-a6aa-0d210c4ebc22';
const CREATIVE_DOCUMENT_VERSION_ID = '473f825c-b0f5-47a3-bb64-14823348321b';
const PATCHED_CREATIVE_DOCUMENT_VERSION_ID = 'f5c47a85-a9d6-4d29-a0e3-89f1e9ccaf07';
const CREATIVE_DOCUMENT_EVENT_ID = '9c8cc89a-66fa-465c-8690-ad1e4a3ac9ed';
const CHARACTER_DOCUMENT_ID = '606e6c28-8998-4369-a3b5-bfc228155766';
const CHARACTER_DOCUMENT_VERSION_ID = '96930a8f-84f3-40d9-af46-79a04b3101f2';
const CHARACTER_DOCUMENT_EVENT_ID = '1e7490e7-8655-4883-90bf-b93f5abac4aa';
const RELATIONSHIP_DOCUMENT_ID = '6df6292a-b137-44db-8931-ae726ffbe4ea';
const RELATIONSHIP_DOCUMENT_VERSION_ID = '70463868-1210-46cf-a6be-c384fd4ef37a';
const RELATIONSHIP_DOCUMENT_EVENT_ID = 'ec75d2a1-30b3-4b40-ad65-68c8c8e1e87a';
const MAIN_BRANCH_ID = '2bfd24c9-7ef8-4865-9a25-41959c614077';
const MAIN_REALITY_FRAME_ID = '087312ae-50cb-4a91-b9a4-cfa6f60e15a4';
const PLOT_PLAN_VERSION_ID = 'f21950f1-c9b3-4a2e-a414-895e24463666';
const SCRIPT_HANDOFF_VERSION_ID = '1956cb42-2cb7-47f4-85b7-14b5d91ac330';
const AUTONOMOUS_SCENE_RUN_ID = '5d60e2c4-4fcf-4621-aec4-11928d518771';
const EPISODE_CONTRACT_ID = '45540d50-dc6e-48ba-936c-08137626cc9b';
const SECOND_EPISODE_CONTRACT_ID = 'f2de6164-2ee2-4ec8-8e2d-8aa06a4b56b3';
const NARRATIVE_REALIZATION_ID = '1783f972-92c8-4d7c-80b8-3df8e9a514b1';
const SCRIPT_VERSION_ID = 'ad51f30b-5015-4e51-90a4-432177d6fca5';
const SCREENPLAY_RUN_ID = '39533434-0663-49e4-acfa-14917b570f2f';
const SCREENPLAY_CANDIDATE_ID = '70466a95-9056-4696-bea3-7ad3fbe59bd8';
const SCREENPLAY_CONTEXT_ID = '609cfc60-0e45-48fa-a9e1-10034efbcdb1';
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
const EMPTY_SCREENPLAY_QUALITY: ScreenplayQualityReport = {
  coverage: { completedEpisodes: 0, targetEpisodes: 1 },
  episodeReports: [],
  findingCounts: { P0: 0, P1: 0, P2: 0 },
  findings: [],
  ledgers: [],
  status: 'empty',
};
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
  it('holds a DSH user question open until the desktop answers it', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'question-session');
    const requiredQuestion = {
      id: 'ending',
      question: '你希望父女最后怎样？',
      options: [{ label: '克制和解' }, { label: '彻底决裂' }],
    };
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'question-session',
      projectId: PROJECT_ID,
      userMessage: '把父女故事写出来，结局还没有决定。',
      authorizationSource: '把父女故事写出来，结局还没有决定。',
      intent: {
        objective: '创作父女故事',
        mode: 'edit',
        deliverable: 'story',
        writeDomains: ['story'],
        authorizationQuote: '把父女故事写出来，结局还没有决定。',
        continuesPrevious: false,
        constraints: [],
        requiredQuestions: [requiredQuestion],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    let notify!: (value: { requestId: string; questions: readonly { id: string }[] }) => void;
    const requested = new Promise<{ requestId: string; questions: readonly { id: string }[] }>(
      (resolve) => {
        notify = resolve;
      },
    );
    const remove = binding.onQuestion?.(notify);
    const endpoint = new URL(binding.url);
    endpoint.pathname = '/user-questions';
    const response = fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: binding.authorization,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestId: '492c5c73-b10c-4492-94b6-6b0b0b3704c6',
        questions: [requiredQuestion],
      }),
    });
    const question = await requested;
    expect(question).toMatchObject({ requestId: '492c5c73-b10c-4492-94b6-6b0b0b3704c6' });
    const decisions = binding.answerQuestion?.(question.requestId, {
      answers: [{ id: 'ending', selected: ['克制和解'] }],
    });
    expect(decisions).toEqual([
      { id: 'ending', question: '你希望父女最后怎样？', answer: '克制和解' },
    ]);
    await expect(response.then((value) => value.json())).resolves.toEqual({
      answers: [{ id: 'ending', selected: ['克制和解'] }],
    });
    remove?.();
  });

  it('rejects a technical recovery choice that was not planned as a story question', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'unplanned-question');
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'unplanned-question',
      projectId: PROJECT_ID,
      userMessage: '按已经确认的和解结局继续完成故事。',
      authorizationSource: '按已经确认的和解结局继续完成故事。',
      intent: {
        objective: '按已确认方向完成故事',
        mode: 'edit',
        deliverable: 'story',
        writeDomains: ['story'],
        authorizationQuote: '按已经确认的和解结局继续完成故事。',
        continuesPrevious: false,
        constraints: ['结局倾向和解'],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    binding.onQuestion?.(() => {
      throw new Error('Unplanned recovery question must not reach the UI.');
    });
    const endpoint = new URL(binding.url);
    endpoint.pathname = '/user-questions';
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: binding.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: '0f7fcbbe-063e-4650-b0a2-d5cb8464210c',
        questions: [
          {
            id: 'technical-recovery',
            question: '故事没有保存，你想怎么办？',
            options: [{ label: '稍后重试' }, { label: '换个写法' }],
          },
        ],
      }),
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({
      error: 'QUESTION_NOT_PLANNED',
      message: '当前任务没有这些待确认的剧情选择；内部技术故障不能转成用户问题。',
    });
  });

  it('allows an important story choice by default without asking the user to opt in', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'dynamic-story-question');
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'dynamic-story-question',
      projectId: PROJECT_ID,
      userMessage: '按刚才确定的方向保存故事线。',
      authorizationSource: '按刚才确定的方向保存故事线。',
      intent: {
        objective: '设计故事线并讨论重要剧情分歧',
        mode: 'edit',
        deliverable: 'storyline',
        writeDomains: ['storyline'],
        authorizationQuote: '按刚才确定的方向保存故事线。',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const questions = [
      {
        id: 'daughter_knows_when',
        header: '女儿何时知情',
        question: '女儿什么时候知道父亲这些年一直在照顾母亲？',
        options: [
          {
            label: '进门前已知道 (Recommended)',
            description: '门口对峙更克制，重点落在她是否愿意接受父亲。',
          },
          {
            label: '进门后才发现',
            description: '发现会成为现场转折，情绪冲击更强。',
          },
        ],
      },
    ];
    let notify!: (value: { requestId: string }) => void;
    const requested = new Promise<{ requestId: string }>((resolve) => {
      notify = resolve;
    });
    const remove = binding.onQuestion?.(notify);
    const endpoint = new URL(binding.url);
    endpoint.pathname = '/user-questions';
    const response = fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: binding.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: '3e563f7a-0fb2-419d-9a3d-210d148dc62d',
        questions,
      }),
    });
    const question = await requested;
    expect(question.requestId).toBe('3e563f7a-0fb2-419d-9a3d-210d148dc62d');
    expect(
      binding.answerQuestion?.(question.requestId, {
        answers: [{ id: 'daughter_knows_when', selected: ['进门前已知道 (Recommended)'] }],
      }),
    ).toEqual([
      {
        id: 'daughter_knows_when',
        question: '女儿什么时候知道父亲这些年一直在照顾母亲？',
        answer: '进门前已知道 (Recommended)',
      },
    ]);
    await expect(response.then((value) => value.json())).resolves.toEqual({
      answers: [{ id: 'daughter_knows_when', selected: ['进门前已知道 (Recommended)'] }],
    });
    remove?.();
  });

  it('still rejects technical recovery questions when dynamic story discussion is allowed', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'dynamic-technical-question');
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'dynamic-technical-question',
      projectId: PROJECT_ID,
      userMessage: '故事线有重要问题可以和我讨论。',
      authorizationSource: '故事线有重要问题可以和我讨论。',
      intent: {
        objective: '设计故事线并讨论重要剧情分歧',
        mode: 'edit',
        deliverable: 'storyline',
        writeDomains: ['storyline'],
        authorizationQuote: '故事线有重要问题可以和我讨论。',
        continuesPrevious: false,
        constraints: [],
        allowDynamicCreativeQuestions: true,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    binding.onQuestion?.(() => {
      throw new Error('Technical recovery must not reach the user question UI.');
    });
    const endpoint = new URL(binding.url);
    endpoint.pathname = '/user-questions';
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: binding.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'a46d2a98-bca3-43db-8f6d-bc052a75a191',
        questions: [
          {
            id: 'technical-recovery',
            question: '故事保存失败了，要怎么处理？',
            options: [{ label: '稍后重试' }, { label: '换一个模型' }],
          },
        ],
      }),
    });
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: 'QUESTION_NOT_PLANNED' });
  });

  it('blocks creative writing until every planner-required DSH question is answered', async () => {
    const internalWriting = {
      story: vi.fn().mockResolvedValue({ status: 'saved' }),
    } as unknown as ProjectInternalWritingService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalWriting });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'required-question');
    const requiredQuestion = {
      id: 'ending',
      question: '你希望父女最后怎样？',
      options: [
        { label: '克制和解 (Recommended)', description: '两人重新靠近，但保留现实代价。' },
        { label: '彻底分开', description: '关系结束，结尾更冷峻。' },
      ],
    };
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'required-question',
      projectId: PROJECT_ID,
      userMessage: '把父女重逢的故事写出来，我还没想好最后和解还是分开。',
      authorizationSource: '把父女重逢的故事写出来，我还没想好最后和解还是分开。',
      intent: {
        objective: '创作父女重逢的故事',
        mode: 'edit',
        deliverable: 'story',
        writeDomains: ['story'],
        authorizationQuote: '把父女重逢的故事写出来，我还没想好最后和解还是分开。',
        continuesPrevious: false,
        constraints: [],
        requiredQuestions: [requiredQuestion],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const blocked = await client.callTool({ name: 'story.develop', arguments: {} });
    expect(blocked.isError).toBe(true);
    expect(toolText(blocked)).toContain('USER_DECISION_REQUIRED');
    expect(internalWriting.story).not.toHaveBeenCalled();

    let notify!: (value: { requestId: string }) => void;
    const requested = new Promise<{ requestId: string }>((resolve) => {
      notify = resolve;
    });
    const remove = binding.onQuestion?.(notify);
    const endpoint = new URL(binding.url);
    endpoint.pathname = '/user-questions';
    const response = fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: binding.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'f2bf02d4-8aba-437c-b452-e1b66ff8b512',
        questions: [requiredQuestion],
      }),
    });
    const question = await requested;
    binding.answerQuestion?.(question.requestId, {
      answers: [{ id: 'ending', selected: ['克制和解 (Recommended)'] }],
    });
    await response;
    remove?.();

    expect((await client.callTool({ name: 'story.develop', arguments: {} })).isError).not.toBe(
      true,
    );
    expect(internalWriting.story).toHaveBeenCalledWith(
      expect.objectContaining({
        confirmedDecisions: [
          {
            id: 'ending',
            question: '你希望父女最后怎样？',
            answer: '克制和解 (Recommended)',
          },
        ],
      }),
      expect.anything(),
    );
  });

  it('retains the reviewed visual snapshot across stateless MCP calls and clears it next turn', async () => {
    const context = {
      characterVisual: {
        current: {
          versionId: CREATIVE_DOCUMENT_VERSION_ID,
          content: {
            characters: [
              {
                characterKey: 'xiaolin',
                name: '小林',
                look: { lookId: 'base-look' },
                prompts: [
                  {
                    view: 'face_closeup',
                    assetKind: 'face_closeup',
                    promptId: 'face-prompt',
                    revision: 1,
                    effectivePositivePrompt: 'A face close-up.',
                    effectiveNegativePrompt: '',
                    status: 'ready',
                  },
                ],
              },
            ],
          },
          versionNumber: 1,
        },
      },
      characters: { current: { versionId: CHARACTER_DOCUMENT_ID, content: { characters: [] } } },
      story: { current: { versionId: STORY_DESIGN_VERSION_ID, content: { world: null } } },
      project: { projectId: PROJECT_ID },
    } as unknown as SeriesCreativeDocumentContext;
    const read = vi
      .spyOn(ProjectCreativeDocumentToolService.prototype, 'readSeriesContext')
      .mockResolvedValue(context);
    try {
      const request = kernelRequest();
      const original = request.getMockImplementation()!;
      request.mockImplementation(async (input) => {
        if (input.operation === 'creativeDocument.reviewCharacterVisualSources')
          return {
            ok: false,
            operation: input.operation,
            protocolVersion: PROTOCOL_VERSION,
            requestId: input.requestId,
            error: {
              code: 'CONFLICT',
              message: 'Pinned snapshot reached kernel.',
              retryable: true,
              traceId: input.requestId,
            },
          };
        return original(input);
      });
      const gateway = await startGateway(request);
      const binding = gateway.issue(PROJECT_ID);
      const reader = await connect(binding);
      const writer = await connect(binding);
      const input = {
        name: 'character_visual.review_sources',
        arguments: { changeKey: 'review', reviewSummary: '人物和世界视觉事实未变化。' },
      };
      expect(toolText(await writer.callTool(input))).toContain('CONTEXT_REQUIRED');
      const visualContext = await reader.callTool({
        name: 'character_visual.get_context',
        arguments: {},
      });
      expect(visualContext.isError).not.toBe(true);
      expect(JSON.parse(toolText(visualContext))).toMatchObject({
        imageGenerationTargets: [
          {
            targetType: 'character',
            targetId: 'xiaolin',
            roles: [
              {
                role: '正面脸部近景',
                visualVersionId: CREATIVE_DOCUMENT_VERSION_ID,
                lookId: 'base-look',
                promptId: 'face-prompt',
              },
            ],
          },
        ],
      });
      expect(toolText(await writer.callTool(input))).toContain('Pinned snapshot reached kernel.');
      expect(read).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: 'creativeDocument.reviewCharacterVisualSources',
          payload: expect.objectContaining({
            expectedCurrentVersionId: CREATIVE_DOCUMENT_VERSION_ID,
            expectedCharacterVersionId: CHARACTER_DOCUMENT_ID,
            expectedStoryVersionId: STORY_DESIGN_VERSION_ID,
          }),
        }),
      );
      const otherBinding = gateway.issue(PROJECT_ID);
      expect(toolText(await (await connect(otherBinding)).callTool(input))).toContain(
        'CONTEXT_REQUIRED',
      );
      binding.beginTurn?.();
      expect(toolText(await writer.callTool(input))).toContain('CONTEXT_REQUIRED');
    } finally {
      read.mockRestore();
    }
  });

  it('returns semantic task errors to the planner for repair before accepting its output', async () => {
    const { taskPlanningParameters } = await import('@narrativeos/runtime-dsh');
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      name: 'submit_task_intent',
      label: '解释任务',
      description: '解释用户任务',
      parameters: z
        .record(z.string(), z.json())
        .parse(taskPlanningParameters({ text: '新建一个项目', projectId: null })),
    });
    const client = await connect(binding);
    const input = {
      objective: '创建项目',
      mode: 'create_project',
      deliverable: 'project',
      writeDomains: [],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: [],
    };
    expect((await client.callTool({ name: 'submit_task_intent', arguments: input })).isError).toBe(
      true,
    );
    expect(binding.readAgentOutput()).toBeUndefined();
    expect(
      (
        await client.callTool({
          name: 'submit_task_intent',
          arguments: { ...input, writeDomains: ['project'] },
        })
      ).isError,
    ).not.toBe(true);
    expect(binding.readAgentOutput()).toMatchObject({ writeDomains: ['project'] });

    const storyBinding = gateway.issueAgent({
      name: 'submit_task_intent',
      label: '解释任务',
      description: '解释用户任务',
      parameters: z.record(z.string(), z.json()).parse(
        taskPlanningParameters({
          text: '把父女重逢的故事继续做好，按我选的倾向和解来',
          projectId: PROJECT_ID,
        }),
      ),
    });
    const storyClient = await connect(storyBinding);
    expect(
      (
        await storyClient.callTool({
          name: 'submit_task_intent',
          arguments: {
            objective: '完成父女重逢故事',
            mode: 'edit',
            deliverable: 'story',
            writeDomains: ['story'],
            authorizationSource: 'current_message',
            continuesPrevious: false,
            constraints: ['结局倾向和解'],
            requiredQuestions: [],
          },
        })
      ).isError,
    ).not.toBe(true);
    expect(storyBinding.readAgentOutput()).not.toHaveProperty('requiredQuestions');
  });
  it('never registers retired creation tools, including detailed loading and stale direct calls', async () => {
    const request = kernelRequest();
    const internalWriting = {
      screenplay: vi.fn(),
      story: vi.fn(),
    } as unknown as ProjectInternalWritingService;
    const gateway = await startGateway(request, undefined, { internalWriting });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'retired-tools');
    const client = await connect(binding);
    const retired = [
      ...['story', 'cast', 'storyline', 'screenplay'].flatMap((domain) =>
        ['begin_draft', 'read_draft', 'discard_draft', 'commit_draft'].map(
          (action) => `${domain}.${action}`,
        ),
      ),
      'story.set_fields',
      'story.set_episode',
      'cast.set_character',
      'storyline.set_event',
      'screenplay.write_scene',
      'screenplay.set_action',
      'screenplay.set_dialogue',
      'screenplay.move_scene',
      'story.write',
      'story.patch',
      'characters.write',
      'characters.save_design',
      'characters.revise_design',
      'storyline.save_design',
      'storyline.revise_design',
      'screenplay.save_episode',
      'screenplay.revise_episode',
      'skill.activate',
      'narrative.list_storyline',
      'narrative.list_characters',
      'narrative.get_story_knowledge',
      'narrative.apply_story_knowledge_patch',
      'narrative.search',
      'narrative.get_entity',
      'plot.get_plan',
      'script.get_episode',
      'script.get_scene',
    ];
    const assertAbsent = async () => {
      const names = (await client.listTools()).tools.map((t) => t.name);
      expect(names.filter((name) => retired.includes(name))).toEqual([]);
      expect(
        names.some((name) =>
          /^(story|cast|storyline|screenplay)\.(begin_draft|read_draft|discard_draft|commit_draft|set_|remove_|move_|write_scene)/u.test(
            name,
          ),
        ),
      ).toBe(false);
    };
    await assertAbsent();
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'retired-tools',
      projectId: PROJECT_ID,
      userMessage: '修复故事线和剧本',
      authorizationSource: '修复故事线和剧本',
      intent: {
        objective: '局部修复',
        mode: 'edit',
        deliverable: 'screenplay',
        writeDomains: ['story', 'characters', 'storyline', 'screenplay'],
        authorizationQuote: '修复故事线和剧本',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['story', 'characters', 'storyline', 'screenplay'], detail: true },
    });
    await assertAbsent();
    for (const name of retired) {
      expect((await client.callTool({ name, arguments: {} })).isError, name).toBe(true);
      const description = await client.callTool({
        name: 'tool.describe',
        arguments: { toolName: name },
      });
      expect(
        (description.structuredContent as Record<string, unknown> | undefined)?.available,
        name,
      ).not.toBe(true);
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps internal creation tools compact and expands exact editing only on demand without granting writes', async () => {
    const internalWriting = {
      characters: vi.fn().mockResolvedValue({ status: 'saved' }),
    } as unknown as ProjectInternalWritingService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalWriting });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'internal-tools');
    binding.beginTurn?.({ allowWrites: true });
    const taskRunId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId: taskRunId,
      sessionId: 'internal-tools',
      projectId: PROJECT_ID,
      userMessage: '完善小林的人物设定',
      authorizationSource: '完善小林的人物设定',
      confirmedDecisions: [{ question: '人物表达更接近哪一种？', answer: '克制直接' }],
      intent: {
        objective: '完善人物',
        mode: 'edit',
        deliverable: 'characters',
        writeDomains: ['characters'],
        authorizationQuote: '完善小林的人物设定',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const creativeContext = {
      conversation: [
        { role: 'user' as const, runId: taskRunId, text: '不要和解', truncated: false },
      ],
      research: [
        {
          tool: 'web_search' as const,
          runId: taskRunId,
          input: '渡运流程',
          result: '来源 https://example.org/ferry',
          failed: false,
          truncated: false,
        },
      ],
      omittedConversationItems: 0,
      omittedResearchItems: 0,
    };
    expect(() => binding.setCreativeContext?.(randomUUID(), creativeContext)).toThrow(
      'active task',
    );
    binding.setCreativeContext?.(taskRunId, creativeContext);
    const client = await connect(binding);
    const catalog = await client.listTools();
    expect(catalog.tools.map((t) => t.name).toSorted()).toEqual(
      [
        'characters.develop',
        'continuity.check',
        'project.get_settings',
        'screenplay.list_scenes',
        'tool.describe',
        'tool.load',
      ].toSorted(),
    );
    expect(
      (
        await client.callTool({
          name: 'characters.develop',
          arguments: { character: '小林', instruction: '说话更克制' },
        })
      ).isError,
    ).not.toBe(true);
    expect(internalWriting.characters).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        instruction: '完善小林的人物设定',
        originalRequest: '完善小林的人物设定',
        creativeContext,
        confirmedDecisions: [{ question: '人物表达更接近哪一种？', answer: '克制直接' }],
      }),
      expect.objectContaining({ character: '小林' }),
    );
    expect((await client.callTool({ name: 'series.read_context', arguments: {} })).isError).toBe(
      true,
    );
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['characters'], detail: false },
    });
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain(
      'series.read_context',
    );
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['characters', 'story'], detail: true },
    });
    const full = JSON.parse(
      toolText(await client.callTool({ name: 'series.read_context', arguments: { detail: true } })),
    );
    expect(full).toHaveProperty('screenplays');
    const expanded = (await client.listTools()).tools.map((t) => t.name);
    expect(expanded).toContain('characters.update_character');
    expect(expanded).not.toContain('story.develop');
    expect(expanded).not.toContain('story.commit_draft');
  });
  it('preloads only authorized high-level writing stages and resets them for the next task', async () => {
    const internalWriting = {
      story: vi.fn().mockResolvedValue({ status: 'saved' }),
    } as unknown as ProjectInternalWritingService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalWriting });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'multi-stage-writing');
    const task = {
      version: 1 as const,
      runId: randomUUID(),
      sessionId: 'multi-stage-writing',
      projectId: PROJECT_ID,
      userMessage: '依次创作故事、人物、故事线和剧本',
      authorizationSource: '依次创作故事、人物、故事线和剧本',
      intent: {
        objective: '创作全部文字',
        mode: 'edit' as const,
        deliverable: 'screenplay' as const,
        writeDomains: ['story', 'characters', 'storyline', 'screenplay'] as (
          'story' | 'characters' | 'storyline' | 'screenplay'
        )[],
        authorizationQuote: '依次创作故事、人物、故事线和剧本',
        continuesPrevious: false,
        constraints: ['父女都没有错', '结尾不彻底和好'],
      },
      status: 'running' as const,
      updatedAt: NOW,
      detail: '',
    };
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.(task);
    const client = await connect(binding);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'story.develop',
        'characters.develop',
        'storyline.develop_episode',
        'screenplay.develop',
      ]),
    );
    for (const name of [
      'series.read_context',
      'characters.update_character',
      'director.prepare_shot_prompt',
    ])
      expect(names).not.toContain(name);
    expect((await client.callTool({ name: 'story.develop', arguments: {} })).isError).not.toBe(
      true,
    );
    expect(internalWriting.story).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        objective: '创作全部文字',
        constraints: ['父女都没有错', '结尾不彻底和好'],
      }),
      { instruction: '按用户原话完成当前工具范围', regenerate: false, rewriteWhole: false },
    );
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      ...task,
      runId: randomUUID(),
      userMessage: '只修改人物',
      authorizationSource: '只修改人物',
      intent: {
        ...task.intent,
        deliverable: 'characters',
        writeDomains: ['characters'],
        authorizationQuote: '只修改人物',
      },
    });
    const nextNames = (await client.listTools()).tools.map((tool) => tool.name);
    expect(nextNames).toContain('characters.develop');
    for (const name of ['story.develop', 'storyline.develop_episode', 'screenplay.develop'])
      expect(nextNames).not.toContain(name);
    expect((await client.callTool({ name: 'story.develop', arguments: {} })).isError).toBe(true);
    expect(internalWriting.story).toHaveBeenCalledTimes(1);
  });

  it('delegates director prompts with host-owned project and cancellation, while blocking read-only calls', async () => {
    const internalDirector = {
      prepare: vi.fn().mockResolvedValue({ status: 'saved', videoGenerated: false }),
    } as unknown as ProjectInternalDirectorService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalDirector });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'director-prompt-test');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'director-prompt-test',
      projectId: PROJECT_ID,
      userMessage: '准备第一场第一个镜头的视频提示词',
      authorizationSource: '准备第一场第一个镜头的视频提示词',
      intent: {
        objective: '准备视频提示词',
        mode: 'edit',
        deliverable: 'production',
        writeDomains: ['production'],
        authorizationQuote: '准备第一场第一个镜头的视频提示词',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const args = { episodeNumber: 1, sceneNumber: 1, shotCode: 'SH001', instruction: '动作克制' };
    expect(
      (await client.callTool({ name: 'director.prepare_shot_prompt', arguments: args })).isError,
    ).not.toBe(true);
    expect(internalDirector.prepare).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        parentTaskId: runId,
        signal: expect.any(AbortSignal),
        instruction: '准备第一场第一个镜头的视频提示词',
      }),
      { ...args, regenerate: false },
    );
    expect(
      (
        await client.callTool({
          name: 'director.prepare_shot_prompt',
          arguments: { ...args, projectId: randomUUID() },
        })
      ).isError,
    ).toBe(true);
    binding.beginTurn?.({ allowWrites: false });
    expect(
      (await client.callTool({ name: 'director.prepare_shot_prompt', arguments: args })).isError,
    ).toBe(true);
    expect(internalDirector.prepare).toHaveBeenCalledTimes(1);
  });
  it('delegates image prompts with host-owned project and cancellation, while blocking read-only calls', async () => {
    const internalImagePrompt = {
      prepare: vi.fn().mockResolvedValue({ status: 'saved', videoGenerated: false }),
    } as unknown as ProjectImagePromptService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalImagePrompt });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'image-prompt-test');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'image-prompt-test',
      projectId: PROJECT_ID,
      userMessage: '准备第一场第一个镜头的首帧图片提示词',
      authorizationSource: '准备第一场第一个镜头的首帧图片提示词',
      intent: {
        objective: '准备首帧图片提示词',
        mode: 'edit',
        deliverable: 'production',
        writeDomains: ['production'],
        authorizationQuote: '准备第一场第一个镜头的首帧图片提示词',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const args = {
      target: 'frame',
      episodeNumber: 1,
      sceneNumber: 1,
      shotCode: 'SH001',
      frame: 'start',
    };
    expect(
      (await client.callTool({ name: 'media_generation.prepare_image_prompt', arguments: args }))
        .isError,
    ).not.toBe(true);
    expect(internalImagePrompt.prepare).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        parentTaskId: runId,
        signal: expect.any(AbortSignal),
        instruction: '准备第一场第一个镜头的首帧图片提示词',
      }),
      { ...args, regenerate: false },
    );
    expect(
      (
        await client.callTool({
          name: 'media_generation.prepare_image_prompt',
          arguments: { ...args, projectId: randomUUID() },
        })
      ).isError,
    ).toBe(true);
    binding.beginTurn?.({ allowWrites: false });
    expect(
      (await client.callTool({ name: 'media_generation.prepare_image_prompt', arguments: args }))
        .isError,
    ).toBe(true);
    expect(internalImagePrompt.prepare).toHaveBeenCalledTimes(1);
  });
  it('delegates production designs with host-owned project and cancellation, while blocking read-only calls', async () => {
    const internalProductionDesign = {
      develop: vi.fn().mockResolvedValue({ status: 'saved', videoGenerated: false }),
    } as unknown as ProjectInternalProductionDesignService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalProductionDesign });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-design-test');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'production-design-test',
      projectId: PROJECT_ID,
      userMessage: '精简钥匙的制作描述',
      authorizationSource: '精简钥匙的制作描述',
      intent: {
        objective: '准备首帧图片提示词',
        mode: 'edit',
        deliverable: 'production',
        writeDomains: ['production'],
        authorizationQuote: '精简钥匙的制作描述',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const catalog = (await client.listTools()).tools.map((t) => t.name);
    expect(catalog).toContain('production_design.develop');
    expect(catalog).not.toContain('production_design.get_context');
    expect(catalog).not.toContain('production_design.save_prop');
    expect(catalog).toContain('storyboard.autonomously_remake_scene');
    expect(catalog).not.toContain('director.get_workspace');
    expect(catalog).not.toContain('generation.read_scene_specifications');
    expect(catalog).not.toContain('storyboard.get_status');
    const args = { kind: 'prop', name: '钥匙', fields: ['description'] };
    expect(
      (await client.callTool({ name: 'production_design.develop', arguments: args })).isError,
    ).not.toBe(true);
    expect(internalProductionDesign.develop).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        parentTaskId: runId,
        signal: expect.any(AbortSignal),
        instruction: '精简钥匙的制作描述',
      }),
      { ...args, regenerate: false, rewriteWhole: false },
    );
    expect(
      (
        await client.callTool({
          name: 'production_design.develop',
          arguments: { ...args, projectId: randomUUID() },
        })
      ).isError,
    ).toBe(true);
    binding.beginTurn?.({ allowWrites: false });
    expect(
      (await client.callTool({ name: 'production_design.develop', arguments: args })).isError,
    ).toBe(true);
    expect(internalProductionDesign.develop).toHaveBeenCalledTimes(1);
  });
  it('summarizes ordinary production reads and expands inspection only with detail enabled', async () => {
    const directing = directingRequest();
    const production = screenplayReadRequest();
    const request = vi.fn((input: InternalKernelRequest) =>
      new Set<string>([
        PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
        PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
        PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
        NARRATIVE_GET_PLOT_PLAN_OPERATION,
      ]).has(input.operation)
        ? production(input)
        : directing(input),
    );
    const gateway = await startGateway(request, undefined, {
      internalProductionDesign: {
        develop: vi.fn(),
      } as unknown as ProjectInternalProductionDesignService,
    });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-summary');
    binding.beginTurn?.({ allowWrites: true });
    const task = {
      version: 1 as const,
      runId: randomUUID(),
      sessionId: 'production-summary',
      projectId: PROJECT_ID,
      userMessage: '完善第一场文字分镜',
      authorizationSource: '完善第一场文字分镜',
      intent: {
        objective: '完善第一场文字分镜',
        mode: 'edit' as const,
        deliverable: 'production' as const,
        writeDomains: ['production' as const],
        authorizationQuote: '完善第一场文字分镜',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running' as const,
      updatedAt: NOW,
      detail: '',
    };
    binding.setTask?.(task);
    const client = await connect(binding);
    const read = () =>
      client.callTool({
        name: 'storyboard.get_scene',
        arguments: { episodeNumber: 1, sceneNumber: 1 },
      });
    expect((await read()).isError).toBe(true);
    expect(request).not.toHaveBeenCalled();
    const deferred = await client.callTool({
      name: 'tool.describe',
      arguments: { toolName: 'generation.read_scene_specifications' },
    });
    expect(JSON.parse(toolText(deferred))).toMatchObject({
      available: false,
      loadDomain: 'production',
      loadDetail: true,
    });
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['production'], detail: true },
    });
    const full = await read();
    const fullView = full.structuredContent as Record<string, unknown>;
    expect(fullView.shots).toHaveProperty('items');
    expect(fullView.panels).toHaveProperty('shots');
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'media_generation.create_job',
    );
    binding.setTask?.({
      ...task,
      runId: randomUUID(),
      intent: {
        ...task.intent,
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        authorizationQuote: '',
      },
    });
    await client.callTool({ name: 'tool.load', arguments: { domains: ['production'] } });
    const inspection = await read();
    expect(inspection.structuredContent).not.toHaveProperty('shots.items');
    expect(inspection.structuredContent).not.toHaveProperty('panels.shots');
    expect(inspection.structuredContent).toMatchObject({
      contextMode: 'orchestration_summary',
      continuity: fullView.continuity,
      issues: fullView.issues,
      panels: expect.objectContaining({ totalPanels: expect.any(Number) }),
      shots: expect.objectContaining({ count: expect.any(Number) }),
    });
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['production'], detail: true },
    });
    const detailedInspection = await read();
    expect(detailedInspection.structuredContent).toHaveProperty('shots.items');
    expect(detailedInspection.structuredContent).toHaveProperty('panels.shots');
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'storyboard.autonomously_remake_scene',
    );
  });
  it('loads the real scene task reader for an ordinary status question', async () => {
    const gateway = await startGateway(directingRequest(), undefined, {
      internalProductionDesign: {
        develop: vi.fn(),
      } as unknown as ProjectInternalProductionDesignService,
    });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'scene-status-question');
    binding.beginTurn?.({ allowWrites: false });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'scene-status-question',
      projectId: PROJECT_ID,
      userMessage: '刚才那场怎么样了？',
      authorizationSource: '刚才那场怎么样了？',
      intent: {
        objective: '查询刚才那场文字制作的实际状态',
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        authorizationQuote: '',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(tools).toContain('storyboard.get_scene_task');
    expect(tools).not.toContain('storyboard.autonomously_remake_scene');
    expect(tools).not.toContain('storyboard.get_scene');
    expect(tools).not.toContain('directing.get_scene');
  });
  it('does not treat a media commission with negated production terms as a status query', async () => {
    const gateway = await startGateway(directingRequest(), undefined, {
      internalProductionDesign: {
        develop: vi.fn(),
      } as unknown as ProjectInternalProductionDesignService,
    });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-assets-first');
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'character-assets-first',
      projectId: PROJECT_ID,
      userMessage: '先把人物资产做完整；人物资产没有完成前，不要进入故事线、导演或分镜。',
      authorizationSource: '先把人物资产做完整；人物资产没有完成前，不要进入故事线、导演或分镜。',
      intent: {
        objective: '完成人物视觉资产，暂不进入导演或分镜',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['character_visual', 'media_generation'],
        authorizationQuote: '先把人物资产做完整；人物资产没有完成前，不要进入故事线、导演或分镜。',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: true,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    await expect(binding.readTaskContext?.()).resolves.toBeUndefined();
  });
  it('preloads the planner-selected read domain without granting write tools', async () => {
    const gateway = await startGateway(directingRequest(), undefined, {
      internalProductionDesign: {
        develop: vi.fn(),
      } as unknown as ProjectInternalProductionDesignService,
    });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-read-domain');
    binding.beginTurn?.({ allowWrites: false });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'production-read-domain',
      projectId: PROJECT_ID,
      userMessage: '第一场现在有多少个镜头？',
      authorizationSource: '第一场现在有多少个镜头？',
      intent: {
        objective: '查询第一场的镜头数量',
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        readDomains: ['production'],
        authorizationQuote: '',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(tools).toContain('storyboard.get_scene');
    expect(tools).toContain('director.get_workspace');
    expect(tools).not.toContain('storyboard.autonomously_remake_scene');
    expect(tools).not.toContain('production_design.develop');
  });
  it('delegates character visual design with host-owned project and cancellation, while blocking read-only calls', async () => {
    const internalCharacterVisual = {
      develop: vi.fn().mockResolvedValue({ status: 'saved', videoGenerated: false }),
    } as unknown as ProjectInternalCharacterVisualService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalCharacterVisual });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-visual-design-test');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'character-visual-design-test',
      projectId: PROJECT_ID,
      userMessage: '精简小林的服装描述',
      authorizationSource: '精简小林的服装描述',
      intent: {
        objective: '准备首帧图片提示词',
        mode: 'edit',
        deliverable: 'character_visual',
        writeDomains: ['character_visual'],
        authorizationQuote: '精简小林的服装描述',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const catalog = (await client.listTools()).tools.map((t) => t.name);
    expect(catalog).toContain('character_visual.develop');
    expect(catalog).not.toContain('character_visual.get_context');
    expect(catalog).not.toContain('character_visual.save_design');
    const args = { character: '小林', fields: ['wardrobe'] };
    expect(
      (await client.callTool({ name: 'character_visual.develop', arguments: args })).isError,
    ).not.toBe(true);
    expect(internalCharacterVisual.develop).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        parentTaskId: runId,
        signal: expect.any(AbortSignal),
        instruction: '精简小林的服装描述',
      }),
      { ...args, regenerate: false, rewriteWhole: false },
    );
    expect(
      (
        await client.callTool({
          name: 'character_visual.develop',
          arguments: { ...args, projectId: randomUUID() },
        })
      ).isError,
    ).toBe(true);
    vi.mocked(internalCharacterVisual.develop).mockRejectedValueOnce(
      new ProjectAgentToolError('AGENT_OUTPUT_REJECTED', '内部结构校验已耗尽，不重复生成。'),
    );
    const failure = await client.callTool({ name: 'character_visual.develop', arguments: args });
    expect(JSON.stringify(failure)).toContain('AGENT_OUTPUT_REJECTED');
    expect(JSON.stringify(failure)).toContain('retryable\\":false');
    binding.beginTurn?.({ allowWrites: false });
    expect(
      (await client.callTool({ name: 'character_visual.develop', arguments: args })).isError,
    ).toBe(true);
    expect(internalCharacterVisual.develop).toHaveBeenCalledTimes(2);
  });
  it('delegates character prompts with host-bound task context and respects write scope', async () => {
    const prepareCharacterPrompt = vi.fn().mockResolvedValue({ status: 'saved', versionNumber: 6 });
    const gateway = await startGateway(kernelRequest(), undefined, { prepareCharacterPrompt });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'prompt-test');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'prompt-test',
      projectId: PROJECT_ID,
      userMessage: '整理小林脸部近景提示词',
      authorizationSource: '整理小林脸部近景提示词',
      intent: {
        objective: '整理提示词',
        mode: 'edit',
        deliverable: 'character_visual',
        writeDomains: ['character_visual'],
        authorizationQuote: '整理小林脸部近景提示词',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const result = await client.callTool({
      name: 'character_visual.prepare_prompt',
      arguments: { character: '小林', view: 'face_closeup', instruction: '正面柔光' },
    });
    expect(result.isError).not.toBe(true);
    expect(prepareCharacterPrompt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        parentTaskId: runId,
        userRequest: '整理小林脸部近景提示词',
        signal: expect.any(AbortSignal),
        input: {
          character: '小林',
          view: 'face_closeup',
          instruction: '正面柔光',
          side: 'positive',
          regenerate: false,
        },
      }),
    );
    binding.beginTurn?.({ allowWrites: false });
    expect(
      (
        await client.callTool({
          name: 'character_visual.prepare_prompt',
          arguments: { character: '小林', view: 'face_closeup', instruction: '正面柔光' },
        })
      ).isError,
    ).toBe(true);
    expect(prepareCharacterPrompt).toHaveBeenCalledTimes(1);
  });
  it('routes a consumer image request directly through high-level generation', async () => {
    const prepareCharacterPrompt = vi.fn().mockResolvedValue({ status: 'saved', versionNumber: 6 });
    const generate = vi
      .spyOn(ProjectMediaGenerationToolService.prototype, 'generateCharacterImage')
      .mockResolvedValue({ status: 'queued' } as never);
    const gateway = await startGateway(kernelRequest(), undefined, { prepareCharacterPrompt });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'prompt-reroute-test');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'prompt-reroute-test',
      projectId: PROJECT_ID,
      userMessage:
        '先把周扬还没做的表情图做出来，画克制平静、轻微不舍、欲言又止和释然，沿用现在三视图里的人和衣服。',
      authorizationSource: '先把周扬还没做的表情图做出来，画克制平静、轻微不舍、欲言又止和释然。',
      intent: {
        objective: '补齐人物表情图',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['media_generation'],
        authorizationQuote: '把周扬还没做的表情图做出来',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const toolNames = (await client.listTools()).tools.map((tool) => tool.name);
    expect(toolNames).toContain('media_generation.generate_character_image');
    expect(toolNames).not.toContain('media_generation.adopt_candidate');
    expect(toolNames).toContain('character_visual.prepare_prompt');
    const prepared = await client.callTool({
      name: 'character_visual.prepare_prompt',
      arguments: {
        character: '周扬',
        view: 'expression_sheet',
        instruction: '画克制平静、轻微不舍、欲言又止和释然四种细微表情。',
      },
    });
    expect(prepared.isError).not.toBe(true);
    const result = await client.callTool({
      name: 'media_generation.generate_character_image',
      arguments: {
        character: '周扬',
        role: '六宫格表情表',
      },
    });
    expect(result.isError).not.toBe(true);
    expect(prepareCharacterPrompt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        input: expect.objectContaining({
          character: '周扬',
          view: 'expression_sheet',
        }),
      }),
    );
    expect(generate).toHaveBeenCalledExactlyOnceWith(
      { character: '周扬', role: '六宫格表情表' },
      runId,
    );
  });
  it('does not import the bundled H3 video workflow through the retired character shortcut', async () => {
    const generate = vi.spyOn(ProjectMediaGenerationToolService.prototype, 'generateCharacterVideo');
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'exported-api-video-only');
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'exported-api-video-only',
      projectId: PROJECT_ID,
      userMessage: '用已经导出的 ComfyUI API 工作流生成这个镜头。',
      authorizationSource: '用已经导出的 ComfyUI API 工作流生成这个镜头。',
      intent: {
        objective: '生成镜头视频',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['media_generation'],
        authorizationQuote: '生成这个镜头',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    await client.callTool({ name: 'tool.load', arguments: { domains: ['media_generation'] } });
    const result = await client.callTool({
      name: 'media_generation.generate_character_video',
      arguments: { character: '周扬', action: 'He lifts the cup.' },
    });
    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('ComfyUI 导出 API 工作流');
    expect(generate).not.toHaveBeenCalled();
  });
  it('keeps candidate adoption available when a consumer explicitly authorizes it', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-adoption-scope');
    binding.beginTurn?.({ allowWrites: true });
    const userMessage = '把周扬缺少的表情图生成好并采用为正式人物素材。';
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'character-adoption-scope',
      projectId: PROJECT_ID,
      userMessage,
      authorizationSource: userMessage,
      intent: {
        objective: '生成并采用人物表情图',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['character_visual', 'media_generation'],
        authorizationQuote: userMessage,
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: true,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const toolNames = (await client.listTools()).tools.map((tool) => tool.name);
    expect(toolNames).toContain('media_generation.generate_character_image');
    expect(toolNames).toContain('media_generation.adopt_candidate');
    expect(toolNames).toContain('media_generation.present_candidates');
  });
  it('exposes only the high-level media path for a consumer character image request', async () => {
    const generate = vi
      .spyOn(ProjectMediaGenerationToolService.prototype, 'generateCharacterImage')
      .mockResolvedValue({ status: 'queued' } as never);
    const create = vi
      .spyOn(ProjectMediaGenerationToolService.prototype, 'createJob')
      .mockResolvedValue({ status: 'queued' } as never);
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-job-reroute');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'character-job-reroute',
      projectId: PROJECT_ID,
      userMessage:
        '周扬现在缺一张真正的六宫格表情图。人物、头盔和衣服都照现有三视图，不要重新设计。做好直接给我看。',
      authorizationSource: '帮我重新做一张真的六宫格表情图',
      intent: {
        objective: '重新生成人物表情图',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['media_generation'],
        authorizationQuote: '缺一张真正的六宫格表情图',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const initialTools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(initialTools).toEqual(
      expect.arrayContaining([
        'character_visual.prepare_prompt',
        'media_generation.generate_character_image',
        'media_generation.get_workspace',
      ]),
    );
    for (const toolName of [
      'media_generation.import_image_workflow',
      'media_generation.crop_reference_image',
      'media_generation.inspect_image',
      'media_generation.create_job',
      'character_visual.develop',
    ])
      expect(initialTools).not.toContain(toolName);
    await client.callTool({ name: 'tool.load', arguments: { domains: ['media_generation'] } });
    const loadedTools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(loadedTools).toEqual(expect.arrayContaining(initialTools));
    expect(loadedTools).not.toContain('media_generation.import_image_workflow');
    const result = await client.callTool({
      name: 'media_generation.create_job',
      arguments: {
        targetType: 'character',
        targetId: '周扬',
        role: '六宫格表情表',
        presetVersionId: randomUUID(),
        requestKey: 'wrong-low-level-choice',
        positivePrompt: 'A six-panel expression sheet.',
        negativePrompt: '',
        context: {},
        parameters: { denoise: 0.3 },
        characterGenerationMode: 'reference',
        characterReferenceCandidateId: randomUUID(),
      },
    });
    expect(result.isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
  it('refreshes unchanged visual sources and continues the same character image request', async () => {
    const readContext = vi
      .spyOn(ProjectMainAgentCharacterVisualToolService.prototype, 'readContext')
      .mockResolvedValue({
        imageGenerationTargets: [{ name: '周扬', targetId: 'zhou_yang' }],
        characterVisual: {
          current: {
            content: {
              characters: [
                {
                  characterId: 'character-zhou-yang',
                  characterKey: 'zhou_yang',
                  name: '周扬',
                  prompts: [
                    {
                      assetKind: 'turnaround',
                      editScope: 'one_image',
                      effectiveNegativePrompt: 'different person',
                      effectivePositivePrompt: 'Turnaround of the current character.',
                      status: 'review_required',
                      view: 'turnaround_sheet',
                    },
                    {
                      assetKind: 'expression_sheet',
                      editScope: 'one_image',
                      effectiveNegativePrompt: 'different person',
                      effectivePositivePrompt: 'Six expressions of the current character.',
                      status: 'confirmed',
                      view: 'expression_sheet',
                    },
                  ],
                },
              ],
            },
          },
        },
      } as never);
    const reviewSources = vi
      .spyOn(ProjectMainAgentCharacterVisualToolService.prototype, 'reviewSources')
      .mockResolvedValue({ status: 'saved' } as never);
    const revisePrompt = vi
      .spyOn(ProjectMainAgentCharacterVisualToolService.prototype, 'revisePrompt')
      .mockResolvedValue({ status: 'saved' } as never);
    const generate = vi
      .spyOn(ProjectMediaGenerationToolService.prototype, 'generateCharacterImage')
      .mockRejectedValueOnce(
        new ProjectAgentToolError(
          'CONFLICT',
          '该人物图片提示词受上游修改影响，请先复核人物视觉设定再生成。',
        ),
      )
      .mockResolvedValueOnce({ status: 'queued' } as never);
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-source-refresh');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'character-source-refresh',
      projectId: PROJECT_ID,
      userMessage:
        '周扬现在缺一张真正的六宫格表情图。人物、头盔和衣服都照现有三视图，不要重新设计。做好直接给我看。',
      authorizationSource: '缺一张真正的六宫格表情图',
      intent: {
        objective: '生成周扬六宫格表情图',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['media_generation'],
        authorizationQuote: '缺一张真正的六宫格表情图',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    await client.callTool({ name: 'tool.load', arguments: { domains: ['media_generation'] } });
    const result = await client.callTool({
      name: 'media_generation.generate_character_image',
      arguments: { character: '周扬', role: '六宫格表情表' },
    });
    expect(result.isError).not.toBe(true);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(readContext).toHaveBeenCalledTimes(3);
    expect(reviewSources).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        reviewSummary: expect.stringContaining('身份、装造和现有图片提示词保持不变'),
      }),
    );
    expect(revisePrompt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        assetKind: 'turnaround',
        characterKey: 'zhou_yang',
        positivePrompt: 'Turnaround of the current character.',
        negativePrompt: 'different person',
        promptSide: 'both',
        view: 'turnaround_sheet',
      }),
    );
  });
  it('builds a missing character visual inside the simple image generation entrypoint', async () => {
    const internalCharacterVisual = {
      develop: vi.fn().mockResolvedValue({ status: 'saved', versionNumber: 1 }),
    } as unknown as ProjectInternalCharacterVisualService;
    const readContext = vi
      .spyOn(ProjectMainAgentCharacterVisualToolService.prototype, 'readContext')
      .mockResolvedValue({ imageGenerationTargets: [] } as never);
    const generate = vi
      .spyOn(ProjectMediaGenerationToolService.prototype, 'generateCharacterImage')
      .mockResolvedValue({ status: 'queued' } as never);
    const gateway = await startGateway(kernelRequest(), undefined, { internalCharacterVisual });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-image-bootstrap');
    binding.beginTurn?.({ allowWrites: true });
    const runId = randomUUID();
    binding.setTask?.({
      version: 1,
      runId,
      sessionId: 'character-image-bootstrap',
      projectId: PROJECT_ID,
      userMessage: '给陈桂芳画一张真人三视图',
      authorizationSource: '给陈桂芳画一张真人三视图',
      intent: {
        objective: '生成人物三视图',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['character_visual', 'media_generation'],
        authorizationQuote: '给陈桂芳画一张真人三视图',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const initialTools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(initialTools).toContain('media_generation.generate_character_image');
    expect(initialTools).not.toContain('character_visual.develop');
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['character_visual', 'media_generation'] },
    });
    const result = await client.callTool({
      name: 'media_generation.generate_character_image',
      arguments: { character: '陈桂芳' },
    });
    expect(result.isError).not.toBe(true);
    expect(readContext).toHaveBeenCalledOnce();
    expect(internalCharacterVisual.develop).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: PROJECT_ID,
        parentTaskId: runId,
        instruction: '给陈桂芳画一张真人三视图',
      }),
      {
        character: '陈桂芳',
        regenerate: false,
        rewriteWhole: false,
      },
    );
    expect(generate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        character: '陈桂芳',
        role: '人物三视图合图',
      }),
      runId,
    );
  });
  it('hides internal character visual review details from the consumer tool response', async () => {
    const internalCharacterVisual = {
      develop: vi
        .fn()
        .mockRejectedValue(
          new ProjectAgentToolError(
            'QUALITY_NOT_ACCEPTED',
            '内部字段 complexion 与 wardrobe 审读失败：这些细节不应展示给用户。',
          ),
        ),
    } as unknown as ProjectInternalCharacterVisualService;
    vi.spyOn(ProjectMainAgentCharacterVisualToolService.prototype, 'readContext').mockResolvedValue(
      {
        imageGenerationTargets: [],
      } as never,
    );
    const gateway = await startGateway(kernelRequest(), undefined, { internalCharacterVisual });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'character-visual-error');
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'character-visual-error',
      projectId: PROJECT_ID,
      userMessage: '给陈桂芳画一张人物三视图',
      authorizationSource: '给陈桂芳画一张人物三视图',
      intent: {
        objective: '生成人物三视图',
        mode: 'edit',
        deliverable: 'media_generation',
        writeDomains: ['character_visual', 'media_generation'],
        authorizationQuote: '给陈桂芳画一张人物三视图',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['character_visual', 'media_generation'] },
    });
    const result = await client.callTool({
      name: 'media_generation.generate_character_image',
      arguments: { character: '陈桂芳' },
    });
    const text = JSON.stringify(result.content);

    expect(result.isError).toBe(true);
    expect(text).toContain('人物视觉准备尚未完成');
    expect(text).not.toContain('complexion');
    expect(text).not.toContain('wardrobe');
  });
  it('keeps task write domains host-owned when skills are loaded', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'scope-test');
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'scope-test',
      projectId: PROJECT_ID,
      userMessage: '加一个配角',
      authorizationSource: '加一个配角',
      intent: {
        objective: '增加一位配角',
        mode: 'edit',
        deliverable: 'characters',
        writeDomains: ['characters'],
        authorizationQuote: '加一个配角',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const initialCatalog = await client.listTools();
    expect(
      initialCatalog.tools.some(
        (tool) =>
          tool.name === 'characters.add_character' &&
          tool.description &&
          tool.inputSchema.properties?.name,
      ),
    ).toBe(true);
    expect(
      (
        await client.callTool({
          name: 'skill.activate',
          arguments: { name: 'original-series-development' },
        })
      ).isError,
    ).toBe(true);
    expect(await client.listTools()).toEqual(initialCatalog);
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['story', 'character_visual'] },
    });
    expect(await client.listTools()).toEqual(initialCatalog);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).not.toContain('cast.begin_draft');
    expect(names).not.toContain('story.commit_draft');
    expect(names).not.toContain('character_visual.save_design');
    expect((await client.callTool({ name: 'story.begin_draft', arguments: {} })).isError).toBe(
      true,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('loads another authorized domain without unloading the current deliverable tools', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'load-test');
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'load-test',
      projectId: PROJECT_ID,
      userMessage: '补齐人物并写剧本',
      authorizationSource: '补齐人物并写剧本',
      intent: {
        objective: '补齐必要人物并完成剧本',
        mode: 'edit',
        deliverable: 'screenplay',
        writeDomains: ['characters', 'screenplay'],
        authorizationQuote: '补齐人物并写剧本',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const initial = (await client.listTools()).tools;
    expect(initial.some((tool) => tool.name === 'screenplay.develop')).toBe(true);
    expect(initial.some((tool) => tool.name === 'characters.add_character')).toBe(false);
    const deferred = await client.callTool({
      name: 'tool.describe',
      arguments: { toolName: 'characters.add_character' },
    });
    expect(deferred.structuredContent).toMatchObject({
      available: false,
      loadDomain: 'characters',
      loadCallableName: narrativeCallableToolName('tool.load'),
    });
    expect(deferred.structuredContent).not.toHaveProperty('activationCallableName');
    const loaded = await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['characters'] },
    });
    expect(loaded.isError).not.toBe(true);
    const next = (await client.listTools()).tools;
    expect(
      next.find((tool) => tool.name === 'characters.add_character')?.inputSchema.properties?.name,
    ).toBeDefined();
    expect(next.find((tool) => tool.name === 'screenplay.write_scene')).toEqual(
      initial.find((tool) => tool.name === 'screenplay.write_scene'),
    );
    expect(next.some((tool) => tool.name === 'story.commit_draft')).toBe(false);
  });

  it.each([false, true])(
    'enforces per-turn image adoption authority: %s',
    async (adoptMediaCandidates) => {
      const request = directingRequest();
      const gateway = await startGateway(request);
      const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'image-adoption-scope');
      binding.beginTurn?.({ allowWrites: true });
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'image-adoption-scope',
        projectId: PROJECT_ID,
        userMessage: '生成候选，先不要采用',
        authorizationSource: '生成候选，先不要采用',
        intent: {
          objective: '图片任务',
          mode: 'edit',
          deliverable: 'media_generation',
          writeDomains: ['media_generation'],
          authorizationQuote: '生成候选',
          continuesPrevious: false,
          constraints: [],
          adoptMediaCandidates,
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
      const client = await connect(binding);
      await client.callTool({ name: 'tool.load', arguments: { domains: ['media_generation'] } });
      const tools = (await client.listTools()).tools;
      expect(tools.some((t) => t.name === 'media_generation.create_job')).toBe(true);
      expect(tools.some((t) => t.name === 'media_generation.adopt_candidate')).toBe(
        adoptMediaCandidates,
      );
    },
  );

  it.each(['answer', 'edit'] as const)(
    'loads actual production definitions for a scoped %s task without media generation authority',
    async (mode) => {
      const request = directingRequest();
      const gateway = await startGateway(request);
      const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-scope');
      binding.beginTurn?.({ allowWrites: mode === 'edit' });
      const message =
        mode === 'edit'
          ? '为第 1 集 · 第 1 场「外景 老屋门口 黄昏」完成导演意图、场面调度、镜头序列与首尾帧文字设计；复用正式剧本和人物场景版本，不生成图片或视频。'
          : '先分析第一场怎么拍，不要修改';
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'production-scope',
        projectId: PROJECT_ID,
        userMessage: message,
        authorizationSource: message,
        intent: {
          objective: message,
          mode,
          deliverable: mode === 'edit' ? 'production' : 'answer',
          writeDomains: mode === 'edit' ? ['production'] : [],
          authorizationQuote: mode === 'edit' ? message : '',
          continuesPrevious: false,
          constraints: ['不生成图片视频'],
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
      const client = await connect(binding);
      await client.callTool({
        name: 'tool.load',
        arguments: { domains: ['production', 'media_generation'] },
      });
      const tools = (await client.listTools()).tools;
      expect(
        tools.find((tool) => tool.name === 'storyboard.get_scene_task')?.description,
      ).toBeTruthy();
      expect(
        tools.find((tool) => tool.name === 'storyboard.get_scene_task')?.inputSchema.properties
          ?.waitForCompletion,
      ).toMatchObject({ type: 'boolean' });
      expect(tools.some((tool) => tool.name === 'storyboard.cancel_scene_task')).toBe(false);
      const mutation = tools.find((tool) => tool.name === 'storyboard.autonomously_remake_scene');
      expect(mutation !== undefined).toBe(mode === 'edit');
      const design = tools.find((tool) => tool.name === 'production_design.save_location');
      expect(design !== undefined).toBe(mode === 'edit');
      if (design) {
        expect(design.inputSchema.properties?.spatialLayout).toBeDefined();
        expect(design.inputSchema.properties?.content).toBeUndefined();
      }
      if (mutation) expect(mutation.inputSchema.properties?.sceneNumber).toBeDefined();
      expect(tools.some((tool) => tool.name === 'media_generation.create_job')).toBe(false);
      const result = await client.callTool({
        name: 'storyboard.autonomously_remake_scene',
        arguments: {
          episodeNumber: 1,
          sceneNumber: 1,
          restartFrom: 'directing',
          directingScope: 'staging_descriptions',
          instruction: message,
        },
      });
      expect(result.isError === true, toolText(result)).toBe(mode === 'answer');
      if (mode === 'answer') expect(request).not.toHaveBeenCalled();
      else expect(result.structuredContent).toMatchObject({ status: 'completed' });
    },
  );

  it.each([
    ['继续完成第一场文字制作', false],
    ['不要停止，继续完成第一场文字制作', false],
    ['我已经停下来了，现在看看第一场做到哪里', false],
    ['停止第一场的文字制作任务', true],
    ['先停下来', true],
  ] as const)(
    'exposes scene cancellation only for an explicit user request: %s',
    async (message, allowed) => {
      const gateway = await startGateway(directingRequest());
      const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-cancel-scope');
      binding.beginTurn?.({ allowWrites: true });
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'production-cancel-scope',
        projectId: PROJECT_ID,
        userMessage: message,
        authorizationSource: message,
        intent: {
          objective: message,
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          authorizationQuote: message,
          continuesPrevious: false,
          constraints: [],
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
      const client = await connect(binding);
      await client.callTool({ name: 'tool.load', arguments: { domains: ['production'] } });
      expect(
        (await client.listTools()).tools.some(
          (tool) => tool.name === 'storyboard.cancel_scene_task',
        ),
      ).toBe(allowed);
    },
  );

  it('blocks repeated storyline context reads in the same turn', () => {
    expect(() => assertStorylineContextAvailable(false)).not.toThrow();
    expect(() => assertStorylineContextAvailable(true)).toThrowError(/不得重复读取/u);
  });

  it('compacts focused storyline context without hiding the target episode', () => {
    const characterContent = characterSaveArguments();
    const characterDesign = mainAgentCharacterDesignContentSchema.parse({
      characters: characterContent.characters,
      relationships: characterContent.relationships,
      summary: characterContent.summary,
    });
    const storyContent = storySaveArguments();

    const compactCharacters = compactCharacterDesignForStoryline(characterDesign, [1], []);
    const fullStory = mainAgentStoryDesignContentSchema.parse({
      completeStory: storyContent.completeStory,
      decisionProposals: storyContent.decisionProposals,
      logline: storyContent.logline,
      openQuestions: storyContent.openQuestions,
      rationale: storyContent.rationale,
      storyCore: storyContent.storyCore,
      themeDirection: storyContent.themeDirection,
      title: storyContent.title,
    });
    const compactStory = compactStoryForStoryline(
      storyDocumentContentSchema.parse({
        completeStory: fullStory.completeStory,
        logline: fullStory.logline,
        storyCore: fullStory.storyCore,
        themeDirection: fullStory.themeDirection,
        title: fullStory.title,
        world: null,
      }),
      [1],
    );

    expect(compactCharacters.characters.map((character) => character.characterKey)).toEqual([
      'daughter',
    ]);
    expect(
      compactCharacters.characters[0]?.episodeStates.map((state) => state.episodeNumber),
    ).toEqual([1, 2]);
    expect(compactCharacters.relationships).toEqual([]);
    expect(compactStory.completeStory.episodes.map((episode) => episode.episodeNumber)).toEqual([
      1, 2,
    ]);
  });

  it('requires quality review between successful screenplay saves without charging failures', () => {
    expect(() => assertScreenplaySaveAvailable(false)).not.toThrow();
    expect(() => assertScreenplaySaveAvailable(true)).toThrowError(/screenplay\.check_quality/u);
  });

  it('stops repeated local-revision technical failures before the agent loops forever', () => {
    expect(() => assertScreenplayRevisionRetryAvailable(2)).not.toThrow();
    expect(() => assertScreenplayRevisionRetryAvailable(3)).toThrowError(/不重新生成/u);
  });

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
          sceneKey: 'e1a',
          storylineEventKeys: ['e1a'],
        },
      ],
      version: 1,
    });
    expect(Object.keys(result)[0]).toBe('revisionTargets');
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

  it('decodes nullable XML carriers before full output validation and records the conversion', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      name: 'submit_nullable',
      label: 'nullable',
      description: 'nullable',
      parameters: {
        type: 'object',
        required: ['index', 'value'],
        properties: {
          index: { type: 'integer', const: 0 },
          value: {
            anyOf: [
              {
                type: 'object',
                required: ['target'],
                properties: { target: { type: 'integer', const: 0 } },
                additionalProperties: false,
              },
              { type: 'null' },
            ],
          },
        },
        additionalProperties: false,
      },
    });
    const client = await connect(binding);
    const invalid = await client.callTool({
      name: 'submit_nullable',
      arguments: { index: 1, value: { $text: 'null' } },
    });
    expect(invalid.isError).toBe(true);
    expect(binding.readAgentOutput()).toBeUndefined();
    const accepted = await client.callTool({
      name: 'submit_nullable',
      arguments: { index: 0, value: { $text: 'null' } },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput()).toEqual({ index: 0, value: null });
    expect(JSON.stringify(accepted)).toContain('nullCarrierNormalizationCount');
  });

  it('accepts exact numeric enum encodings while retaining conditional reference checks', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      name: 'submit_numeric_evidence',
      label: '提交证据',
      description: '提交有效镜头证据。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['shotIndex', 'fieldPath'],
        properties: {
          shotIndex: { type: 'number', enum: [0, 1] },
          fieldPath: { type: 'string', enum: ['action', 'entry'] },
        },
        allOf: [
          {
            if: { properties: { shotIndex: { const: 0 } } },
            then: { properties: { fieldPath: { const: 'action' } } },
          },
        ],
      },
    });
    const client = await connect(binding);
    const rejected = await client.callTool({
      name: 'submit_numeric_evidence',
      arguments: { shotIndex: '0', fieldPath: 'entry' },
    });
    expect(rejected.isError).toBe(true);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const accepted = await client.callTool({
      name: 'submit_numeric_evidence',
      arguments: { shotIndex: '0', fieldPath: 'action' },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({ shotIndex: 0, fieldPath: 'action' });
    expect(accepted.content).toEqual([
      expect.objectContaining({ text: expect.stringContaining('numericEnumNormalizationCount') }),
    ]);
    binding.release();
  });

  it('normalizes every unambiguous screenplay integer string', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      name: 'submit_screenplay_timing',
      label: '提交剧本时长',
      description: '提交剧本对白时长。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['sceneNumber', 'targetDurationMilliseconds'],
        properties: {
          sceneNumber: { type: 'integer', minimum: 1 },
          targetDurationMilliseconds: {
            anyOf: [{ type: 'integer', minimum: 100, maximum: 120_000 }, { type: 'null' }],
          },
        },
      },
    });
    const client = await connect(binding);
    const accepted = await client.callTool({
      name: 'submit_screenplay_timing',
      arguments: { sceneNumber: '1', targetDurationMilliseconds: '6000' },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput()).toEqual({
      sceneNumber: 1,
      targetDurationMilliseconds: 6_000,
    });
    expect(accepted.content).toEqual([
      expect.objectContaining({ text: expect.stringContaining('integerStringNormalizationCount') }),
    ]);
    binding.release();
  });

  it('decodes double-serialized JSON containers before output validation', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      name: 'submit_characters',
      label: '提交人物',
      description: '提交人物数组。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['characters'],
        properties: {
          characters: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'limitations'],
              properties: {
                name: { type: 'string' },
                limitations: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
      },
    });
    const client = await connect(binding);
    const accepted = await client.callTool({
      name: 'submit_characters',
      arguments: {
        characters: '[{"name":"陈兰","limitations":"[\\"不擅长直说\\"]"}]',
      },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput()).toEqual({
      characters: [{ name: '陈兰', limitations: ['不擅长直说'] }],
    });
    expect(accepted.content).toEqual([
      expect.objectContaining({ text: expect.stringContaining('jsonContainerNormalizationCount') }),
    ]);
    binding.release();
  });

  it('names undeclared and missing fields in actual output-tool repair feedback', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交文字镜头候选。',
      label: '镜头候选',
      name: 'submit_candidate',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['shots'],
        properties: {
          shots: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['sound'],
              properties: {
                sound: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['dialogueElementIndices'],
                  properties: {
                    dialogueElementIndices: { type: 'array', items: { type: 'integer' } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const client = await connect(binding);
    const invalid = await client.callTool({
      name: 'submit_candidate',
      arguments: { shots: [{ dialogueElementIndices: [0] }] },
    });
    expect(invalid.isError).toBe(true);
    const text = (invalid.content as { type: string; text: string }[]).find(
      (item) => item.type === 'text',
    )!.text;
    const failure = JSON.parse(text);
    expect(failure).toMatchObject({
      code: 'OUTPUT_SCHEMA_INVALID',
      totalIssueCount: 2,
      omittedIssueCount: 0,
    });
    expect(failure.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keyword: 'additionalProperties',
          path: '$/shots/0/dialogueElementIndices',
          message: expect.stringContaining('dialogueElementIndices'),
        }),
        expect.objectContaining({ keyword: 'required', path: '$/shots/0/sound' }),
      ]),
    );
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const repaired = { shots: [{ sound: { dialogueElementIndices: [0] } }] };
    expect(failure.repair.fields).toEqual(
      expect.arrayContaining([
        { path: '$/shots/0/dialogueElementIndices', action: 'remove' },
        { path: '$/shots/0/sound', action: 'replace' },
      ]),
    );
    expect(
      (
        await client.callTool({
          name: 'submit_output_field_repair',
          arguments: {
            candidateId: failure.repair.candidateId,
            fields: [
              { path: '$/shots/0/dialogueElementIndices', remove: true },
              { path: '$/shots/0/sound', value: repaired.shots[0]!.sound },
            ],
          },
        })
      ).isError,
    ).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(repaired);
  });

  it('normalizes encoded and wrapped containers in internal review output before validation', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交内部审读。',
      label: '审读',
      name: 'submit_creation_review',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['issues', 'uncertainties', 'stateChecks'],
        properties: {
          issues: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['counterEvidenceTextIds'],
              properties: {
                counterEvidenceTextIds: { type: 'array', items: { type: 'string' } },
                affectedTextIds: { type: 'array', items: { type: 'string' } },
              },
            },
          },
          uncertainties: { type: 'array', items: { type: 'string' } },
          stateChecks: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['evidence'],
              properties: {
                evidence: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['textId'],
                    properties: { textId: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const client = await connect(binding);
    const result = await client.callTool({
      name: 'submit_creation_review',
      arguments: {
        issues: JSON.stringify([
          {
            counterEvidenceTextIds: { item: { item: ['c2'] } },
            affectedTextIds: { item: { item: ['c3', 'c4'] } },
          },
        ]),
        uncertainties: [
          {
            status: 'uncertain',
            description: '还需在分镜阶段确认门口停顿的实际时长。',
            evidence: [{ textId: 'c1' }],
          },
        ],
        stateChecks: JSON.stringify([
          { evidence: ['textId: c1', 'c2'] },
          { evidence: { item: { textId: 'c1' } } },
        ]),
      },
    });
    expect(result.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      issues: [{ counterEvidenceTextIds: ['c2'], affectedTextIds: ['c3', 'c4'] }],
      uncertainties: ['还需在分镜阶段确认门口停顿的实际时长。'],
      stateChecks: [
        { evidence: [{ textId: 'c1' }, { textId: 'c2' }] },
        { evidence: [{ textId: 'c1' }] },
      ],
    });
    binding.release();
  });

  it('fills neutral review arrays and unwraps common review envelopes before validation', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交内部审读。',
      label: '审读',
      name: 'submit_creation_review',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['issues', 'uncertainties', 'stateChecks'],
        properties: {
          issues: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['reason'],
              properties: { reason: { type: 'string' } },
            },
          },
          uncertainties: { type: 'array', items: { type: 'string' } },
          stateChecks: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['textId'],
              properties: { textId: { type: 'string' } },
            },
          },
        },
      },
    });
    const client = await connect(binding);
    const result = await client.callTool({
      name: 'submit_creation_review',
      arguments: {
        review: {
          issues: { reason: '需要核对动作结果。' },
          stateChecks: { 0: { textId: 'c1' } },
        },
      },
    });
    expect(result.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      issues: [{ reason: '需要核对动作结果。' }],
      uncertainties: [],
      stateChecks: [{ textId: 'c1' }],
    });
    binding.release();
  });

  it('flattens MiniMax nested string evidence and removes empty review evidence', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交剧本事实核对。',
      label: '事实核对',
      name: 'submit_screenplay_fact_review',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['additionalCanonStatus', 'additionalCanonEvidence'],
        properties: {
          additionalCanonStatus: {
            type: 'string',
            enum: ['consistent', 'contradicted', 'uncertain'],
          },
          additionalCanonEvidence: {
            type: 'array',
            maxItems: 5,
            items: { type: 'string', minLength: 1 },
          },
        },
      },
    });
    const client = await connect(binding);
    const result = await client.callTool({
      name: 'submit_screenplay_fact_review',
      arguments: {
        additionalCanonStatus: 'contradicted',
        additionalCanonEvidence: [['第1场与第3场的道具状态相互冲突。'], ''],
      },
    });
    expect(result.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      additionalCanonStatus: 'contradicted',
      additionalCanonEvidence: ['第1场与第3场的道具状态相互冲突。'],
    });
    binding.release();
  });

  it('seeds an evaluation candidate through the real gateway before the model starts', async () => {
    const gateway = await startGateway(kernelRequest());
    const seed = new SeededOutputReplay(gateway);
    const tool = {
      name: 'submit_seed',
      label: 'test',
      description: 'test',
      parameters: {
        type: 'object' as const,
        required: ['title'],
        properties: { title: { type: 'string' } },
        additionalProperties: false,
      },
    };
    const feedback = await seed.prepare(tool, {});
    expect(feedback).toMatchObject({ repair: { paths: ['$/title'] } });
    expect(() => seed.issueAgent({ ...tool, name: 'submit_wrong' })).toThrow('mismatch');
    const binding = seed.issueAgent(tool);
    const client = await connect(binding);
    const repair = feedback.repair as { candidateId: string };
    const result = await client.callTool({
      name: 'submit_output_field_repair',
      arguments: {
        candidateId: repair.candidateId,
        fields: [{ path: '$/title', value: '雨停之前' }],
      },
    });
    expect(result.isError).not.toBe(true);
    expect(binding.readAgentOutput()).toEqual({ title: '雨停之前' });
    binding.release();
    await expect(seed.prepare(tool, { title: 'already valid' })).rejects.toThrow('did not produce');
    seed.clear();
  });

  it('identifies an extra repair path and permits a corrected retry without changing valid content', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      name: 'submit_creation',
      label: '故事',
      description: '提交故事',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['storyCore', 'completeStory'],
        properties: {
          storyCore: {
            type: 'object',
            additionalProperties: false,
            required: ['premise', 'dramaticQuestion'],
            properties: { premise: { type: 'string' }, dramaticQuestion: { type: 'string' } },
          },
          completeStory: {
            type: 'object',
            additionalProperties: false,
            required: ['synopsis'],
            properties: { synopsis: { type: 'string' } },
          },
        },
      },
    });
    const client = await connect(binding);
    const rejected = await client.callTool({
      name: 'submit_creation',
      arguments: { storyCore: { premise: '原故事前提' } },
    });
    const repair = JSON.parse((rejected.content as { text: string }[])[0]!.text).repair;
    const fields = [
      { path: '$/completeStory', value: { synopsis: '完整故事' } },
      { path: '$/storyCore/dramaticQuestion', value: '能否一起承担？' },
    ];
    const invalid = await client.callTool({
      name: 'submit_output_field_repair',
      arguments: {
        candidateId: repair.candidateId,
        fields: [
          { path: '$/storyCore/premise', value: '擅自改写' },
          { path: '$/completeStory', value: { synopsis: '完整故事', synopsisNote: '多余字段' } },
          fields[1],
        ],
      },
    });
    expect(invalid.isError).toBe(true);
    const feedback = JSON.parse((invalid.content as { text: string }[])[0]!.text);
    expect(feedback).toMatchObject({
      code: 'OUTPUT_REPAIR_INVALID',
      repair: { candidateId: repair.candidateId, paths: repair.paths },
    });
    expect(feedback.message).toContain('"unlistedPaths":["$/storyCore/premise"]');
    expect(feedback.issues).toContainEqual(
      expect.objectContaining({
        keyword: 'additionalProperties',
        path: '$/completeStory/synopsisNote',
      }),
    );
    expect(binding.readAgentOutput()).toBeUndefined();
    const accepted = await client.callTool({
      name: 'submit_output_field_repair',
      arguments: { candidateId: feedback.repair.candidateId, fields },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput()).toEqual({
      storyCore: { premise: '原故事前提', dramaticQuestion: '能否一起承担？' },
      completeStory: { synopsis: '完整故事' },
    });
    binding.release();
  });

  it('merges missing output fields across MCP clients and still enforces the full schema', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交候选',
      label: '候选',
      name: 'submit_candidate',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['action', 'cut'],
        properties: {
          action: { type: 'string' },
          cut: { type: 'string', minLength: 2 },
        },
      },
    });
    const client = await connect(binding);
    const listed = await client.listTools();
    expect(listed.tools[0]?.inputSchema.required).toEqual(['action', 'cut']);
    expect(listed.tools[1]?.name).toBe('submit_output_field_repair');
    const failed = await client.callTool({
      name: 'submit_candidate',
      arguments: { action: '原动作' },
    });
    const feedback = JSON.parse((failed.content as { text: string }[])[0]!.text);
    expect(feedback.repair.paths).toEqual(['$/cut']);
    const another = await connect(binding);
    const invalid = await another.callTool({
      name: 'submit_output_field_repair',
      arguments: {
        candidateId: feedback.repair.candidateId,
        fields: [{ path: '$/cut', value: 2 }],
      },
    });
    expect(invalid.isError).toBe(true);
    expect(binding.readAgentOutput()).toBeUndefined();
    const fresh = await client.callTool({
      name: 'submit_candidate',
      arguments: { action: '原动作' },
    });
    const next = JSON.parse((fresh.content as { text: string }[])[0]!.text);
    const accepted = await another.callTool({
      name: 'submit_output_field_repair',
      arguments: {
        candidateId: next.repair.candidateId,
        fields: [{ path: '/cut', value: '跟随视线' }],
      },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput()).toEqual({ action: '原动作', cut: '跟随视线' });
    expect(accepted.structuredContent).toEqual(binding.readAgentOutput());
    expect(
      (
        await client.callTool({
          name: 'submit_candidate',
          arguments: { action: '另一次', cut: '切走' },
        })
      ).isError,
    ).toBe(true);
  });

  it('decodes schema-required JSON containers only for internal creation output', async () => {
    const gateway = await startGateway(kernelRequest());
    const schema = z
      .object({
        events: z
          .array(
            z
              .object({
                title: z.string().min(1),
                participants: z
                  .array(z.object({ characterKey: z.string().min(1) }).strict())
                  .min(1),
                knowledgeChange: z
                  .object({
                    audienceLearns: z.array(z.string()),
                    withheld: z.array(z.string()),
                  })
                  .strict(),
              })
              .strict(),
          )
          .min(1),
      })
      .strict();
    const binding = gateway.issueAgent({
      description: '提交内部创作结果。',
      label: '创作结果',
      name: 'submit_creation',
      parameters: z.toJSONSchema(
        schema,
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const rejected = await client.callTool({
      name: 'submit_creation',
      arguments: { events: '[not valid JSON]' },
    });
    expect(rejected.isError).toBe(true);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const accepted = await client.callTool({
      name: 'submit_creation',
      arguments: {
        events: JSON.stringify([
          {
            title: '收起收音机',
            participants: JSON.stringify([{ characterKey: 'suyun' }]),
            knowledgeChange: JSON.stringify({
              audienceLearns: JSON.stringify(['姐妹决定把收音机带回家']),
              withheld: '[]',
            }),
          },
        ]),
      },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      events: [
        {
          title: '收起收音机',
          participants: [{ characterKey: 'suyun' }],
          knowledgeChange: {
            audienceLearns: ['姐妹决定把收音机带回家'],
            withheld: [],
          },
        },
      ],
    });
  });

  it('decodes MiniMax JSON-string objects inside internal repair scope arrays', async () => {
    const gateway = await startGateway(kernelRequest());
    const schema = z
      .object({
        fields: z
          .object({
            f1: z.array(
              z
                .object({
                  issueIndex: z.number().int().nonnegative(),
                  reason: z.string().min(1),
                })
                .strict(),
            ),
          })
          .strict(),
      })
      .strict();
    const binding = gateway.issueAgent({
      description: '核对内部返修范围。',
      label: '返修范围',
      name: 'submit_creation_repair_scope',
      parameters: z.toJSONSchema(
        schema,
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const accepted = await client.callTool({
      name: 'submit_creation_repair_scope',
      arguments: {
        fields: {
          f1: [JSON.stringify({ issueIndex: 0, reason: '同一事实的遗漏副本' })],
        },
      },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      fields: { f1: [{ issueIndex: 0, reason: '同一事实的遗漏副本' }] },
    });
  });

  it('accepts an explicit directing movement patch without requiring a rewritten full plan', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交既有导演调度的明确修改。',
      label: '导演调度',
      name: 'submit_scene_directing_candidate',
      parameters: z.toJSONSchema(
        sceneDirectingStagingRevisionOutputSchema,
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const output = {
      proposalKind: 'staging_revision',
      approach: '保持当前空间关系。',
      summary: '海生由窗边走到门口观察风势。',
      openQuestions: [],
      movementChanges: [{ movementIndex: 4, description: '海生从窗边走到门口，观察天色和风势。' }],
    };
    const wrapped = await client.callTool({
      name: 'submit_scene_directing_candidate',
      arguments: { ...output, movementChanges: { entries: output.movementChanges } },
    });
    expect(wrapped.isError).toBe(true);
    expect(JSON.stringify(wrapped)).toContain('Do not wrap the array in an object');
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const bad = await client.callTool({
      name: 'submit_scene_directing_candidate',
      arguments: {
        ...output,
        movementChanges: [{ ...output.movementChanges[0], anchorId: randomUUID() }],
      },
    });
    expect(bad.isError).toBe(true);
    const badSummary = await client.callTool({
      name: 'submit_scene_directing_candidate',
      arguments: { ...output, summary: '按用户反馈重生成上一版候选供审阅。' },
    });
    expect(badSummary.isError).toBe(true);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const accepted = await client.callTool({
      name: 'submit_scene_directing_candidate',
      arguments: output,
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(output);
  });

  it('reports only the selected continuity branch while preserving full output validation', async () => {
    const gateway = await startGateway(kernelRequest());
    const dimension = {
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['transition', 'state'],
          properties: { transition: { const: 'maintain' }, state: { type: 'string' } },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['transition', 'beforeState', 'afterState'],
          properties: {
            transition: { enum: ['must_change', 'unconstrained'] },
            beforeState: { type: 'string' },
            afterState: { type: 'string' },
          },
        },
      ],
    };
    const binding = gateway.issueAgent({
      description: '提交剪切连续性。',
      label: '连续性',
      name: 'submit_candidate',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['boundaries'],
        properties: { boundaries: { type: 'array', items: dimension } },
      },
    });
    const client = await connect(binding);
    const mixed = {
      boundaries: [
        { transition: 'must_change', state: '多余', beforeState: '窗边', afterState: '门口' },
        { transition: 'maintain', state: '手表在窗台', beforeState: '多余', afterState: '多余' },
      ],
    };
    const invalid = await client.callTool({ name: 'submit_candidate', arguments: mixed });
    expect(invalid.isError).toBe(true);
    const failure = JSON.parse(
      (invalid.content as { type: string; text: string }[]).find((item) => item.type === 'text')!
        .text,
    );
    expect(failure.issues).toEqual([
      expect.objectContaining({ keyword: 'additionalProperties', path: '$/boundaries/0/state' }),
      expect.objectContaining({
        keyword: 'additionalProperties',
        path: '$/boundaries/1/beforeState',
      }),
      expect.objectContaining({
        keyword: 'additionalProperties',
        path: '$/boundaries/1/afterState',
      }),
    ]);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const unknown = await client.callTool({
      name: 'submit_candidate',
      arguments: { boundaries: [{ transition: 'invented', state: '未知' }] },
    });
    expect(unknown.isError).toBe(true);
    expect(JSON.stringify(unknown.content)).toContain('oneOf');
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const repaired = {
      boundaries: [
        { transition: 'must_change', beforeState: '窗边', afterState: '门口' },
        { transition: 'maintain', state: '手表在窗台' },
      ],
    };
    const accepted = await client.callTool({ name: 'submit_candidate', arguments: repaired });
    expect(accepted.isError, toolText(accepted)).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(repaired);
    expect(mixed.boundaries[0]?.state).toBe('多余');
  });

  it('enforces the visible review evidence vocabulary in the real MCP output tool', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '审读当前批次的镜头。',
      label: '镜头审读',
      name: 'submit_review',
      parameters: createBatchShotReviewParameters(
        [
          {
            shotIndex: 2,
            evidenceFields: [
              'targetDurationFrames',
              ...Array.from({ length: 120 }, (_, index) => `plan.otherFields.${index}.value`),
              'spokenDialogue',
            ],
          },
          { shotIndex: 3, evidenceFields: ['plan.performanceActions.0'] },
        ],
        [2],
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const candidate = (evidence: Record<string, unknown>) => ({
      checks: ['source_fidelity', 'action_states', 'spatial_eyeline', 'props_looks', 'timing'].map(
        (dimension) => ({
          dimension,
          verdict: 'pass',
          explanation: '未发现明确矛盾。',
          correction: '',
          evidence: [evidence],
        }),
      ),
    });
    for (const evidence of [
      { shotIndex: 4, fieldPath: 'targetDurationFrames' },
      { shotIndex: 2, fieldPath: 'plan.notVisible.0' },
      { shotIndex: 2, evidenceIndex: 124 },
    ]) {
      const invalid = await client.callTool({
        name: 'submit_review',
        arguments: candidate(evidence),
      });
      expect(invalid.isError).toBe(true);
      expect(binding.readAgentOutput?.()).toBeUndefined();
    }
    for (const verdict of ['blocking', 'uncertain']) {
      const neighborOnly = candidate({ shotIndex: 3, fieldPath: 'plan.performanceActions.0' });
      neighborOnly.checks[0]!.verdict = verdict;
      neighborOnly.checks[0]!.correction = '修正邻镜内部问题。';
      const invalid = await client.callTool({ name: 'submit_review', arguments: neighborOnly });
      expect(invalid.isError).toBe(true);
      const diagnostic = JSON.parse((invalid.content as { text: string }[])[0]!.text);
      expect(
        diagnostic.issues.some((issue: { keyword: string }) => issue.keyword === 'contains'),
      ).toBe(true);
      expect(
        diagnostic.issues.find((issue: { keyword: string }) => issue.keyword === 'contains')
          .message,
      ).toContain('"shotIndex":{"enum":[2]}');
      expect(diagnostic.issues.some((issue: { keyword: string }) => issue.keyword === 'enum')).toBe(
        false,
      );
      expect(binding.readAgentOutput?.()).toBeUndefined();
    }
    const missingLine = await client.callTool({
      name: 'submit_review',
      arguments: candidate({ shotIndex: 2, fieldPath: 'spokenDialogue.0.text' }),
    });
    expect(missingLine.isError).toBe(true);
    const diagnostic = JSON.parse((missingLine.content as { text: string }[])[0]!.text);
    expect(diagnostic.issues[0].message).toContain('Received "spokenDialogue.0.text"');
    expect(diagnostic.issues[0].message).toContain('"spokenDialogue"');
    expect(diagnostic.issues[0].message.length).toBeLessThanOrEqual(800);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const repaired = candidate({ shotIndex: 2, fieldPath: 'targetDurationFrames' });
    repaired.checks[0]!.verdict = 'blocking';
    repaired.checks[0]!.correction = '修正本镜与邻镜的衔接。';
    repaired.checks[0]!.evidence[0]!.purpose = 'repair_target';
    repaired.checks[0]!.evidence.push({
      shotIndex: 3,
      fieldPath: 'plan.performanceActions.0',
      purpose: 'support',
    });
    const duplicateDimension = structuredClone(repaired);
    duplicateDimension.checks[1]!.dimension = 'source_fidelity';
    const missingDimension = await client.callTool({
      name: 'submit_review',
      arguments: duplicateDimension,
    });
    expect(missingDimension.isError).toBe(true);
    const missingDiagnostic = JSON.parse((missingDimension.content as { text: string }[])[0]!.text);
    expect(JSON.stringify(missingDiagnostic.issues)).toContain('action_states');
    const emptyCorrection = structuredClone(repaired);
    emptyCorrection.checks[0]!.correction = ' ';
    expect(
      (await client.callTool({ name: 'submit_review', arguments: emptyCorrection })).isError,
    ).toBe(true);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const accepted = await client.callTool({ name: 'submit_review', arguments: repaired });
    expect(accepted.isError, toolText(accepted)).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(repaired);
  });

  it('preserves the original output schema and exposes a separate repair tool', async () => {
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
    expect(catalog.tools).toHaveLength(2);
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

  it('rejects invalid directing fields without inventing actors, anchors or coverage', async () => {
    const gateway = await startGateway(kernelRequest());
    const parameters = z.toJSONSchema(
      z
        .object({
          analysis: z
            .object({
              audienceInformation: z.array(z.string()).max(1),
              pointOfViewEntityIndices: z.array(z.number()),
              requiredDialogueLineIndices: z.array(z.number()),
            })
            .strict(),
          coverage: z
            .object({
              coverageUnits: z.array(
                z.object({ dialogueLineIndices: z.array(z.number()) }).strict(),
              ),
            })
            .strict(),
          profile: z.null(),
          openQuestions: z.array(z.string()),
          staging: z
            .object({
              movements: z.array(
                z
                  .object({
                    fromAnchorKey: z.string(),
                    toAnchorKey: z.string(),
                    order: z.number(),
                    storyEntityIndex: z.number(),
                  })
                  .strict(),
              ),
              participants: z.array(
                z
                  .object({
                    entryAnchorKey: z.string(),
                    exitAnchorKey: z.string(),
                    initialFacing: z.enum(['scene_front', 'unknown']),
                    storyEntityIndex: z.number(),
                  })
                  .strict(),
              ),
              spatialAnchors: z.array(z.object({ anchorKey: z.string() }).strict()),
            })
            .strict(),
        })
        .strict(),
    ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'];
    const binding = gateway.issueAgent({
      description: '提交场面导演候选。',
      label: '场面导演候选',
      name: 'submit_scene_directing_candidate',
      parameters,
    });
    const client = await connect(binding);
    const valid = {
      analysis: {
        audienceInformation: ['观众看到门外的来客'],
        pointOfViewEntityIndices: [0],
        requiredDialogueLineIndices: [0, 1],
      },
      coverage: { coverageUnits: [{ dialogueLineIndices: [0] }, { dialogueLineIndices: [1] }] },
      profile: null,
      openQuestions: [],
      staging: {
        movements: [
          { fromAnchorKey: 'door', toAnchorKey: 'workbench', order: 0, storyEntityIndex: 0 },
        ],
        participants: [
          {
            entryAnchorKey: 'door',
            exitAnchorKey: 'workbench',
            initialFacing: 'scene_front',
            storyEntityIndex: 0,
          },
        ],
        spatialAnchors: [{ anchorKey: 'door' }, { anchorKey: 'workbench' }],
      },
    };
    const invalid = await client.callTool({
      arguments: {
        ...valid,
        analysis: { ...valid.analysis, audienceInformation: ['门外的来客', '工作台上的信件'] },
        staging: {
          ...valid.staging,
          movements: [
            { fromAnchorKey: 'door', toAnchorKey: 'undeclared', order: 0, storyEntityIndex: null },
          ],
          participants: [{ ...valid.staging.participants[0], initialFacing: 'workbench' }],
        },
      },
      name: 'submit_scene_directing_candidate',
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content).toEqual([
      expect.objectContaining({ text: expect.stringContaining('OUTPUT_SCHEMA_INVALID') }),
    ]);
    expect(binding.readAgentOutput?.()).toBeUndefined();
    const accepted = await client.callTool({
      arguments: valid,
      name: 'submit_scene_directing_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(valid);
  });

  it('rejects compact revisions in a tool loaded for changed canonical sources', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '根据当前正式来源重新设计完整候选。',
      label: '镜头',
      name: 'submit_scene_shot_candidate',
      parameters: createSceneShotOutputParameters(
        8,
        false,
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const rejected = await client.callTool({
      name: 'submit_scene_shot_candidate',
      arguments: {
        proposalKind: 'revision',
        summary: '只修改时长。',
        openQuestions: [],
        shots: [],
        shotChanges: [{ shotIndex: 0, targetDurationFrames: 120 }],
        boundaries: [],
        sceneStartStates: [],
        sceneEndStates: [],
      },
    });
    expect(rejected.isError).toBe(true);
    expect(JSON.stringify(rejected)).toContain('proposalKind');
    expect(JSON.stringify(rejected)).toContain('full');
    expect(binding.readAgentOutput?.()).toBeUndefined();
  });

  it('accepts direct shot start/end state repairs and rejects competing revision boundary inputs', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交镜头候选。',
      label: '镜头候选',
      name: 'submit_scene_shot_candidate',
      parameters:
        createSceneShotOutputParameters() as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const state = {
      dimension: 'prop',
      entryState: '手表在腕上',
      exitState: '手表静置窗台',
      note: '本镜完成放表，下一镜延续窗台状态。',
    };
    const valid = {
      proposalKind: 'revision',
      summary: '修正第4镜放表后的出口状态。',
      openQuestions: [],
      shots: [],
      shotChanges: [
        {
          shotIndex: 3,
          continuityStates: [state],
          eyelines: [{ fromSubjectIndex: 0, target: { kind: 'spatial_anchor', index: 1 } }],
        },
      ],
      sceneStartStates: [],
      sceneEndStates: [],
      boundaries: [],
    };
    for (const invalidState of [
      { ...state, transition: 'maintain' },
      { ...state, dimension: 'axis' },
      { ...state, entryState: '' },
      { ...state, beforeState: '混用切点字段' },
      { ...state, entryFromPreviousExit: true },
    ]) {
      const invalid = await client.callTool({
        arguments: { ...valid, shotChanges: [{ shotIndex: 3, continuityStates: [invalidState] }] },
        name: 'submit_scene_shot_candidate',
      });
      expect(invalid.isError).toBe(true);
      expect(binding.readAgentOutput?.()).toBeUndefined();
    }
    for (const competing of [
      {
        boundaries: [
          {
            afterShotIndex: 3,
            dimensions: [{ dimension: 'prop', transition: 'maintain', state: '手表在窗台' }],
          },
        ],
      },
      { sceneStartStates: [{ dimension: 'prop', state: '手表在腕上' }] },
      { sceneEndStates: [{ dimension: 'prop', state: '手表在窗台' }] },
    ]) {
      const invalid = await client.callTool({
        arguments: { ...valid, ...competing },
        name: 'submit_scene_shot_candidate',
      });
      expect(invalid.isError).toBe(true);
      expect(binding.readAgentOutput?.()).toBeUndefined();
    }
    const accepted = await client.callTool({
      arguments: valid,
      name: 'submit_scene_shot_candidate',
    });
    expect(accepted.isError).not.toBe(true);
    expect(accepted.structuredContent).toEqual(valid);
    expect(binding.readAgentOutput?.()).toEqual(valid);
  });

  it('decodes MiniMax JSON-string containers in a shot candidate before validation', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交镜头候选。',
      label: '镜头候选',
      name: 'submit_scene_shot_candidate',
      parameters:
        createSceneShotOutputParameters() as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const state = {
      dimension: 'prop',
      entryState: '手表在腕上',
      exitState: '手表静置窗台',
      note: '本镜完成放表，下一镜延续窗台状态。',
    };
    const accepted = await client.callTool({
      name: 'submit_scene_shot_candidate',
      arguments: {
        proposalKind: 'revision',
        summary: '修正第4镜放表后的出口状态。',
        openQuestions: '[]',
        shots: '[]',
        shotChanges: JSON.stringify([
          {
            shotIndex: 3,
            continuityStates: JSON.stringify([state]),
            eyelines: JSON.stringify([
              { fromSubjectIndex: 0, target: { kind: 'spatial_anchor', index: 1 } },
            ]),
          },
        ]),
        sceneStartStates: '[]',
        sceneEndStates: '[]',
        boundaries: '[]',
      },
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      proposalKind: 'revision',
      summary: '修正第4镜放表后的出口状态。',
      openQuestions: [],
      shots: [],
      shotChanges: [
        {
          shotIndex: 3,
          continuityStates: [state],
          eyelines: [{ fromSubjectIndex: 0, target: { kind: 'spatial_anchor', index: 1 } }],
        },
      ],
      sceneStartStates: [],
      sceneEndStates: [],
      boundaries: [],
    });
  });

  it('normalizes schema-fixed production values without spending another model step', async () => {
    const gateway = await startGateway(kernelRequest());
    const state = z.union([
      z
        .object({
          dimension: z.literal('prop'),
          entryState: z.string(),
          exitState: z.string(),
        })
        .strict(),
      z
        .object({
          dimension: z.literal('prop'),
          entryFromPreviousExit: z.literal(true),
          exitState: z.string(),
        })
        .strict(),
    ]);
    const binding = gateway.issueAgent({
      description: '提交镜头状态修正。',
      label: '镜头状态修正',
      name: 'submit_shot_state_declarations',
      parameters: z.toJSONSchema(
        z
          .object({
            forbiddenItems: z.array(z.string()).max(0),
            profile: z.null(),
            repairs: z.array(z.object({ state }).strict()),
          })
          .strict(),
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const accepted = await client.callTool({
      name: 'submit_shot_state_declarations',
      arguments: {
        forbiddenItems: ['工具已明确不允许任何条目'],
        profile: { narrativePov: 'objective' },
        repairs: JSON.stringify([
          {
            state: {
              dimension: 'prop',
              entryFromPreviousExit: 'true',
              exitState: '收音机仍在姐姐怀里。',
            },
          },
        ]),
      },
    });

    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual({
      forbiddenItems: [],
      profile: null,
      repairs: [
        {
          state: {
            dimension: 'prop',
            entryFromPreviousExit: true,
            exitState: '收音机仍在姐姐怀里。',
          },
        },
      ],
    });
  });

  it('loads an explicit previous-exit entry alternative in the real shot output tool', async () => {
    const gateway = await startGateway(kernelRequest());
    const binding = gateway.issueAgent({
      description: '提交镜头修复',
      label: '镜头',
      name: 'submit_scene_shot_candidate',
      parameters: createSceneShotOutputParameters(
        8,
      ) as AgentRuntimeExecuteRequest['payload']['outputTool']['parameters'],
    });
    const client = await connect(binding);
    const candidate = {
      proposalKind: 'revision',
      summary: '连续切接后收回钳子。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [
        {
          shotIndex: 7,
          continuityStates: [
            {
              dimension: 'prop',
              entryFromPreviousExit: true,
              exitState: '钳子放回布卷。',
              note: '镜内收回。',
            },
          ],
        },
      ],
    };
    for (const invalid of [
      { ...candidate, shotChanges: [{ ...candidate.shotChanges[0]!, shotIndex: 0 }] },
      { ...candidate, shotOrder: [7, 6, 5, 4, 3, 2, 1, 0] },
    ]) {
      const rejected = await client.callTool({
        name: 'submit_scene_shot_candidate',
        arguments: invalid,
      });
      expect(rejected.isError).toBe(true);
      expect(JSON.stringify(rejected)).toContain('entryState');
      expect(binding.readAgentOutput?.()).toBeUndefined();
    }
    const accepted = await client.callTool({
      name: 'submit_scene_shot_candidate',
      arguments: candidate,
    });
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(candidate);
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

  it('serves the current bound project tool catalog through the official MCP transport', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);

    const catalog = await client.listTools();
    expect(catalog.tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'story.develop',
        'characters.develop',
        'storyline.develop_episode',
        'screenplay.develop',
        'director.get_workspace',
        'director.save_video_prompt',
        'director.prepare_shot_prompt',
        'director.confirm_shot',
        'director.generate_video',
        'production_design.develop',
        'production_design.get_context',
        'production_design.save_location',
        'production_design.save_prop',
        'production_design.save_scene_state',
        'production_design.restore_version',
        'character_visual.get_context',
        'character_visual.review_sources',
        'character_visual.restore_version',
        'character_visual.revise_prompt',
        'character_visual.prepare_prompt',
        'character_visual.develop',
        'character_visual.save_design',
        ...FLAT_CHARACTER_TOOLS.map((tool) => tool.name),
        'continuity.check',
        'directing.get_scene',
        'directing.review_scene_candidate',
        'directing.start_scene_design',
        'generation.get_scene_readiness',
        'generation.read_scene_specifications',
        'generation.prepare_scene',
        'media_generation.list_image_workflows',
        'media_generation.get_workflows',
        'media_generation.analyze_workflow',
        'media_generation.import_image_workflow',
        'media_generation.import_workflow',
        'media_generation.review_dependency',
        'media_generation.publish_workflow',
        'media_generation.revoke_workflow',
        'media_generation.save_preset',
        'media_generation.save_prompt_template',
        'media_generation.list_artifacts',
        'media_generation.validate_workflow',
        'media_generation.inspect_image',
        'media_generation.crop_reference_image',
        'media_generation.adopt_candidate',
        'media_generation.cancel_job',
        'media_generation.create_job',
        'media_generation.generate_character_image',
        'media_generation.generate_character_video',
        'media_generation.generate_shot_frames',
        'media_generation.prepare_image_prompt',
        'media_generation.present_candidates',
        'media_generation.get_workspace',
        'media_generation.retry_job',
        'production.prepare_directing_prerequisites',
        'project.get_overview',
        'project.list_sources',
        'screenplay.check_quality',
        'screenplay.get_context',
        'screenplay.list_scenes',
        'series.read_context',
        'tool.describe',
        'project.get_settings',
        'world.save',
        'storyline.get_context',
        'storyboard.get_scene',
        'storyboard.get_scene_task',
        'storyboard.cancel_scene_task',
        'storyboard.autonomously_remake_scene',
        'storyboard.check_scene_continuity',
        'storyboard.get_panel_candidate',
        'storyboard.get_shot_candidate',
        'storyboard.get_status',
        'storyboard.review_scene_shot_candidate',
        'storyboard.review_scene_board_candidate',
        'storyboard.start_scene_board',
        'storyboard.start_scene_shots',
      ].toSorted(),
    );
    expect(catalog.tools.map((tool) => tool.name).join('\n')).not.toMatch(
      /^(?:script\.(?:start_|review_episode_candidate)|workflow\.)/mu,
    );
    expect(JSON.stringify(catalog.tools.map((tool) => tool.inputSchema))).not.toContain(
      'projectId',
    );
    expect(
      JSON.stringify(
        catalog.tools
          .filter((tool) => !tool.name.startsWith('media_generation.'))
          .map((tool) => tool.inputSchema),
      ),
    ).not.toMatch(
      /storyBaselineId|plotPlanVersionId|validationReportVersionId|projectId|episodeContractId|candidateId|structuredScriptVersionId|scriptSceneId|shotId|panelId|sequenceId|releaseId/u,
    );
    expect(
      catalog.tools.find((tool) => tool.name === 'media_generation.create_job')?.description,
    ).toContain('真实提交到 ComfyUI');
    expect(
      catalog.tools.find((tool) => tool.name === 'media_generation.adopt_candidate')?.description,
    ).toContain('不得仅因任务完成就自行采用');
    expect(
      catalog.tools.some((tool) =>
        ['story.save_design', 'story.revise_design'].includes(tool.name),
      ),
    ).toBe(false);
    const adoptionSchema = catalog.tools.find(
      (tool) => tool.name === 'media_generation.adopt_candidate',
    )!.inputSchema;
    expect(adoptionSchema.properties).not.toHaveProperty('assetId');
    expect(adoptionSchema.properties).not.toHaveProperty('artifactId');
    expect(adoptionSchema.required).toEqual(['candidateId']);
    const formalWorldSave = catalog.tools.find((tool) => tool.name === 'world.save');
    expect(formalWorldSave?.description).toContain('右侧“世界”');
    expect(formalWorldSave?.description).toContain('必须优先调用本工具');
    expect(formalWorldSave?.description).toContain('不要调用 story.write');
    expect(formalWorldSave?.inputSchema).toMatchObject({
      properties: {
        governingRules: { description: expect.any(String) },
        timeAndPlace: { description: expect.any(String) },
        worldPremise: { description: expect.any(String) },
      },
      required: expect.arrayContaining(['governingRules', 'timeAndPlace', 'worldPremise']),
    });
    expect(
      catalog.tools.find((tool) => tool.name === 'storyline.get_context')?.description,
    ).toContain('revisionTargets');
    expect(
      catalog.tools.find((tool) => tool.name === 'storyline.get_context')?.description,
    ).toContain('current 完整字段');
    expect(
      JSON.stringify(
        catalog.tools.find((tool) => tool.name === 'storyline.get_context')?.inputSchema,
      ),
    ).toContain('focusEpisodeNumbers');
    expect(
      catalog.tools.find((tool) => tool.name === 'screenplay.get_context')?.description,
    ).toContain('screenplay.develop');
    expect(
      catalog.tools.find((tool) => tool.name === 'screenplay.get_context')?.description,
    ).toContain('严禁把后续集的首次揭示');
    const screenplayQualityDescription = catalog.tools.find(
      (tool) => tool.name === 'screenplay.check_quality',
    )?.description;
    expect(screenplayQualityDescription).toContain('repairTargets');
    expect(screenplayQualityDescription).toContain('P2 线索交由独立审稿核实');
    expect(screenplayQualityDescription).toContain('episodeAccepted=true');
    expect(screenplayQualityDescription).toContain('不需要先调用 screenplay.get_context');
  });

  it('keeps future character secrets out of the episode screenplay context', () => {
    const source = characterSaveArguments();
    const design = mainAgentCharacterDesignContentSchema.parse({
      characters: source.characters.map((character) => ({
        ...character,
        episodeStates: character.episodeStates.map((state, index) => ({
          ...state,
          episodeNumber: index + 1,
        })),
      })),
      relationships: source.relationships,
      summary: source.summary,
    });

    const context = compactCharacterContext(design, 1);

    expect(JSON.stringify(context)).not.toContain('secrets');
    expect(JSON.stringify(context)).not.toContain('withheldTruth');
    expect(context.characters.every((character) => character.episodeState !== null)).toBe(true);
    expect(context.characters[0]).toMatchObject({
      desire: design.characters[0]!.desire,
      fear: design.characters[0]!.fear,
      internalNeed: design.characters[0]!.internalNeed,
      limitations: design.characters[0]!.limitations,
      appearance: design.characters[0]!.appearance,
      speechStyle: design.characters[0]!.speechStyle,
    });
  });

  it('selects recent and entity-relevant canon instead of the first stored records', () => {
    const uuid = (value: number) =>
      `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
    const nodes: StoryKnowledgeSnapshot['nodes'] = Array.from({ length: 301 }, (_, index) => ({
      createdRevisionId: uuid(10_000),
      description: `人物${String(index + 1)}的正式说明`,
      displayName: `人物${String(index + 1)}`,
      nodeId: uuid(index + 1),
      nodeRevisionId: uuid(index + 1_000),
      nodeTypeKey: 'nos.node.character',
      version: 1,
    }));
    const events: StoryKnowledgeSnapshot['events'] = nodes.map((node, index) => ({
      causalPredecessorIds: index === 0 ? [] : [uuid(index + 20_000)],
      createdRevisionId: uuid(10_000),
      discourseRange: null,
      eventId: uuid(index + 20_001),
      eventRevisionId: uuid(index + 30_001),
      eventTypeKey: 'nos.event.story',
      evidence: [],
      evidenceIds: [],
      locationNodeId: null,
      participants: [{ nodeId: node.nodeId, ordinal: 0, roleKey: 'nos.role.event.actor' }],
      summary: `事件${String(index + 1)}发生`,
      title: `事件${String(index + 1)}`,
      version: 1,
      worldRange: { endOrdinal: index + 2, startOrdinal: index + 1 },
    }));
    const facts: StoryKnowledgeSnapshot['facts'] = [
      {
        assertedRevisionId: uuid(10_000),
        assertionKind: 'source_explicit',
        confidence: 1,
        discourseRange: null,
        effectiveEndOrdinal: null,
        evidence: [],
        evidenceIds: [],
        factId: uuid(40_001),
        predicateKey: 'nos.fact.must_keep',
        reviewStatus: 'accepted',
        subjectNodeId: nodes[300]!.nodeId,
        value: { kind: 'string', value: '当前事件相关事实' },
        worldRange: { endOrdinal: null, startOrdinal: 1 },
      },
      ...Array.from({ length: 500 }, (_, index) => ({
        assertedRevisionId: uuid(10_000),
        assertionKind: 'source_explicit' as const,
        confidence: 1,
        discourseRange: null,
        effectiveEndOrdinal: null,
        evidence: [],
        evidenceIds: [],
        factId: uuid(index + 40_002),
        predicateKey: `nos.fact.unrelated_${String(index + 1)}`,
        reviewStatus: 'accepted' as const,
        subjectNodeId: nodes[0]!.nodeId,
        value: { kind: 'string' as const, value: `旧事实${String(index + 1)}` },
        worldRange: { endOrdinal: null, startOrdinal: index + 2 },
      })),
    ];
    const snapshot: StoryKnowledgeSnapshot = {
      events,
      facts,
      nodes,
      relationships: [],
      revision: {
        branchId: uuid(50_001),
        createdAt: NOW,
        ontologyPackageId: CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
        parentRevisionId: null,
        projectId: PROJECT_ID,
        revisionId: uuid(50_002),
        sequence: 1,
        status: 'published',
      },
      worldOrdinal: 301,
    };

    const context = compactStoryKnowledgeForScreenplay(snapshot);

    expect(context.events).toHaveLength(300);
    expect(context.events[0]?.title).toBe('事件2');
    expect(context.events.at(-1)?.title).toBe('事件301');
    expect(context.activeFacts).toHaveLength(500);
    expect(context.activeFacts.some((fact) => fact.predicate === 'nos.fact.must_keep')).toBe(true);
    expect(context.selection).toEqual({
      omitted: { events: 1, facts: 1, nodes: 1, relationships: 0 },
      policy: 'current-world-recency-and-entity-relevance',
    });
    expect(context.truncated).toBe(true);
  });

  it('includes deterministic screenplay findings in continuity audit results', async () => {
    const screenplayQuality: ScreenplayQualityReport = {
      coverage: { completedEpisodes: 7, targetEpisodes: 80 },
      episodeReports: [],
      findingCounts: { P0: 1, P1: 0, P2: 0 },
      findings: [
        {
          code: 'SCREENPLAY_STORYLINE_PARTICIPANT_UNGROUNDED',
          episodeNumber: 7,
          evidence: '正式故事线加入了人物“叶青、叶诚”，但人物尚未在本集故事中成立。',
          message: '剧本依赖的故事线人物与正式故事不一致。',
          recommendation: '先修正第7集正式故事线人物。',
          sceneKey: null,
          severity: 'P0',
        },
      ],
      ledgers: [],
      status: 'blocked',
    };
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      null,
      null,
      null,
      screenplayQuality,
    );
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));

    await client.callTool({ arguments: {}, name: 'series.read_context' });
    const result = await client.callTool({ arguments: {}, name: 'continuity.check' });

    expect(result.structuredContent).toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({
          code: 'SCREENPLAY_STORYLINE_PARTICIPANT_UNGROUNDED',
          path: 'episode_screenplay:0007',
          severity: 'error',
        }),
      ]),
      screenplayQuality: {
        findingCounts: { P0: 1, P1: 0, P2: 0 },
        status: 'blocked',
      },
      valid: false,
    });
  });

  it('offers a dedicated world save for an existing story and hides structural rewrite', async () => {
    const existingStory = existingStoryDocument();
    const existingCharacters = existingCreativeCharacterDocuments();
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      existingStory,
      existingCharacters.characters,
      existingCharacters.relationships,
    );
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);
    binding.beginTurn?.();
    const context = await client.callTool({ arguments: {}, name: 'series.read_context' });
    expect(context.structuredContent).toMatchObject({
      nextRequiredAction: 'save_world',
      status: '正式故事的世界设定为空；下一步必须先保存世界设定。',
      story: { documentId: CREATIVE_DOCUMENT_ID },
    });
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'story.save_design',
    );

    const saved = await client.callTool({
      arguments: {
        changeKey: 'save-formal-world',
        changeSummary: '补全正式世界设定',
        documentId: existingStory.documentId,
        expectedCurrentVersionId: existingStory.current.versionId,
        governingRules: ['传呼机每晚午夜只能播放一条十年前录制的留言。'],
        timeAndPlace: '现代中国某城市，一座即将关闭的老地铁站。',
        worldPremise: '旧传呼机保存着失踪者预先录下、按时解锁的告别留言。',
      },
      name: 'world.save',
    });
    expect(saved.isError, toolText(saved)).not.toBe(true);
    const patchRequest = request.mock.calls
      .map(([input]) => input)
      .find(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_PATCH_STORY_OPERATION }
        > => input.operation === CREATIVE_DOCUMENT_PATCH_STORY_OPERATION,
      );
    expect(patchRequest?.payload.changes).toEqual({
      world: {
        governingRules: ['传呼机每晚午夜只能播放一条十年前录制的留言。'],
        timeAndPlace: '现代中国某城市，一座即将关闭的老地铁站。',
        worldPremise: '旧传呼机保存着失踪者预先录下、按时解锁的告别留言。',
      },
    });
  });

  it('composes a bounded project overview from Kernel queries', async () => {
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
  });

  it.each(['story.save_design', 'story.revise_design'])(
    'rejects removed legacy story tool %s without writing the old store',
    async (name) => {
      const request = kernelRequest();
      const gateway = await startGateway(request);
      const client = await connect(gateway.issue(PROJECT_ID));
      const result = await client.callTool({ name, arguments: storySaveArguments() });
      expect(result.isError).toBe(true);
      expect(request).not.toHaveBeenCalled();
    },
  );

  it.skipIf(process.env.NARRATIVEOS_TEST_SHIPPED_DSH !== '1')(
    'loads actual tool schemas and recovers in-turn without inventing user messages',
    async () => {
      const request = kernelRequest('cloud-allowed');
      const gateway = await startGateway(request);
      expect(await smokeShippedDshToolCatalog(gateway, PROJECT_ID)).toEqual({
        modelRequests: 10,
        completedTurns: 2,
      });
      expect(
        request.mock.calls.filter(
          ([input]) => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
        ),
      ).toHaveLength(2);
    },
    60_000,
  );

  it('returns live parameter contracts for every current skill tool', async () => {
    const request = kernelRequest('cloud-allowed');
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    const tools = (await client.listTools()).tools;
    const skillTools = [
      ...new Set(NARRATIVE_SKILL_NAMES.flatMap((skill) => NARRATIVE_SKILL_TOOL_GROUPS[skill])),
    ];
    expect(skillTools.length).toBeGreaterThan(0);
    for (const name of skillTools) {
      const listed = tools.find((tool) => tool.name === name);
      expect(listed, name).toBeDefined();
      const description = await client.callTool({
        name: 'tool.describe',
        arguments: { toolName: name },
      });
      expect(description.structuredContent).toMatchObject({
        available: true,
        name,
        callableName: narrativeCallableToolName(name),
        inputSchema: listed!.inputSchema,
      });
      expect(JSON.parse(toolText(description)).inputSchema).toEqual(listed!.inputSchema);
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('allows consecutive successful flat writes and exposes no nested character arguments', async () => {
    const request = kernelRequest('cloud-allowed');
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    binding.beginTurn?.();
    const client = await connect(binding);
    const tools = (await client.listTools()).tools;
    expect(tools.some((tool) => tool.name === 'characters.revise_design')).toBe(false);
    expect(tools.some((tool) => tool.name === 'characters.save_design')).toBe(false);
    const inspect = (schema: unknown): void => {
      if (schema === null || typeof schema !== 'object') return;
      const node = schema as Record<string, unknown>;
      expect(node.type).not.toBe('object');
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) child.forEach(inspect);
        else if (typeof child === 'object') inspect(child);
      }
    };
    for (const tool of tools.filter((tool) => tool.name.startsWith('characters.'))) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
      Object.values(tool.inputSchema.properties ?? {}).forEach(inspect);
    }
    for (let i = 0; i < 4; i++) {
      const result = await client.callTool({
        name: 'characters.update_character',
        arguments: {
          changeKey: `speech-${i}`,
          instruction: '调整说话风格',
          characterKey: 'daughter',
          speechStyle: `第${i}次调整的说话方式。`,
        },
      });
      expect(result.isError, toolText(result)).not.toBe(true);
    }
    expect(
      request.mock.calls.filter(
        ([input]) => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
      ),
    ).toHaveLength(4);
    const invalid = await client.callTool({
      name: 'characters.update_character',
      arguments: {
        changeKey: 'bad',
        instruction: '修改外貌',
        characterKey: 'daughter',
        appearance: { hairAndMakeup: '短发' },
      },
    });
    expect(invalid.isError).toBe(true);
    expect(
      request.mock.calls.filter(
        ([input]) => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
      ),
    ).toHaveLength(4);
  });

  it('counts only consecutive failures on the same character operation and resets next turn', async () => {
    const request = kernelRequest('cloud-allowed');
    request
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockRejectedValueOnce(new Error('temporary failure'));
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    binding.beginTurn?.();
    const client = await connect(binding);
    const edit = (characterKey: string, changeKey: string) =>
      client.callTool({
        name: 'characters.update_character',
        arguments: {
          characterKey,
          changeKey,
          instruction: '修改说话方式',
          speechStyle: '说话简短直接',
        },
      });
    expect((await edit('daughter', 'one')).isError).toBe(true);
    expect((await edit('daughter', 'one')).isError).toBe(true);
    const blocked = await edit('daughter', 'changed-key');
    expect(toolText(blocked)).toContain('CHARACTER_SAVE_RETRY_LIMIT_REACHED');
    expect(toolText(blocked)).toContain('"retryable":false');
    expect(request).toHaveBeenCalledTimes(2);
    expect((await edit('father', 'other-character')).isError).not.toBe(true);
    binding.beginTurn?.();
    expect((await edit('daughter', 'next-turn')).isError).not.toBe(true);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('把桌面端人物局部修改写回右侧正式人物文档', async () => {
    const creativeCharacters = existingCreativeCharacterDocuments();
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      existingStoryDocument(),
      creativeCharacters.characters,
      creativeCharacters.relationships,
    );
    const gateway = await startGateway(request);
    const client = await connect(
      gateway.issue(PROJECT_ID, {
        modelId: 'mimo-v2.5-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'medium',
      }),
    );

    await client.callTool({ arguments: {}, name: 'series.read_context' });
    const result = await client.callTool({
      arguments: {
        changeKey: 'daughter-episode-3-action',
        characterKey: 'daughter',
        episodeNumber: 3,
        action: '拿出旧图纸，与同伴逐项核对。',
        instruction: '把第三集行动写得更具体，其他人物和关系不变。',
      },
      name: 'characters.update_episode_state',
    });

    expect(result.isError, toolText(result)).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      characterCount: 2,
      completionLevel: 'full_character_design',
      contractVersion: 2,
      relationshipCount: 1,
    });
    expect(
      request.mock.calls.some(
        ([input]) => input.operation === NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
      ),
    ).toBe(false);
    const commit = request.mock.calls
      .map(([input]) => input)
      .find(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION }
        > => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
      );
    expect(commit?.payload).toMatchObject({
      changes: {
        episodeStates: [
          {
            characterKey: 'daughter',
            episodeNumber: 3,
            updates: { action: '拿出旧图纸，与同伴逐项核对。' },
          },
        ],
      },
      skillName: 'character-refinement',
    });
    expect(commit?.payload).not.toHaveProperty('content');
  });

  it('通过人物增量工具合并新增人物和关系且保留旧正式内容', async () => {
    const current = existingCreativeCharacterDocuments();
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      existingStoryDocument(),
      current.characters,
      current.relationships,
    );
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    await client.callTool({ name: 'series.read_context', arguments: {} });
    const added = {
      ...current.characters.current.content.characters[1]!,
      characterKey: 'clerk',
      name: '售票阿姨',
      role: 'supporting',
    };
    const edge = {
      ...current.relationships.current.content.relationships[0]!,
      relationshipKey: 'daughter-clerk',
      toCharacterKey: 'clerk',
    };
    const result = await client.callTool({
      name: 'characters.add_character',
      arguments: {
        changeKey: 'append-clerk',
        instruction: '加一位售票阿姨。',
        ...flatCharacterArguments(added, edge),
      },
    });
    expect(result.isError, toolText(result)).not.toBe(true);
    const commit = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION);
    expect(commit?.payload).toMatchObject({
      changes: {
        addedCharacters: [{ ...added, episodeStates: added.episodeStates.slice(0, 1) }],
        addedRelationships: [{ ...edge, changes: edge.changes.slice(0, 1) }],
      },
      skillName: 'character-refinement',
    });
    expect(commit?.payload).not.toHaveProperty('content');
    await client.callTool({
      name: 'characters.add_character',
      arguments: {
        changeKey: 'append-clerk',
        instruction: '加一位售票阿姨。',
        ...flatCharacterArguments(added, edge),
      },
    });
    const writes = request.mock.calls
      .map(([input]) => input)
      .filter((input) => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION);
    expect(writes[1]?.payload).toEqual(writes[0]?.payload);
  });

  it('waits for the exact candidate failure and prevents same-turn retries across tools and connections', async () => {
    const base = directingRequest();
    const run: NonNullable<SceneShotAgentWorkspace['activeRun']> = {
      agentPresetVersionId: 'test:v3',
      attemptCount: 1,
      baseShotSequenceVersionId: null,
      completedAt: null,
      contextSnapshotId: randomUUID(),
      createdAt: NOW,
      errorCode: null,
      modelId: 'test',
      promptTemplateVersionId: 'test:v1',
      providerId: 'loopback_openai',
      runId: randomUUID(),
      sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
      status: 'running',
      upstream: {
        ...directingUpstream,
        coveragePlanVersionId: randomUUID(),
        directingProfileVersionId: randomUUID(),
        sceneDramaticAnalysisVersionId: randomUUID(),
        stagingPlanVersionId: randomUUID(),
      },
    };
    const request = vi.fn(async (input: InternalKernelRequest): Promise<InternalKernelResponse> => {
      if (
        input.operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION ||
        input.operation === PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION
      ) {
        const finished = input.operation === PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION;
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: {
            ...shotEmptyWorkspace,
            activeRun: finished
              ? {
                  ...run,
                  status: 'failed',
                  completedAt: NOW,
                  errorCode: 'SHOT_STAGING_SOURCE_CONFLICT',
                  errorMessage: '门内锚点错误地归属门外雨棚。',
                }
              : run,
          },
        };
      }
      return base(input);
    });
    const gateway = await startGateway(request, undefined, {
      internalDirector: {} as ProjectInternalDirectorService,
    });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'candidate-wait');
    const setTask = () =>
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'candidate-wait',
        projectId: PROJECT_ID,
        userMessage: '只生成第一场文字镜头候选，不采用，不修改导演。',
        authorizationSource: '只生成第一场文字镜头候选，不采用，不修改导演。',
        intent: {
          objective: '生成候选',
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          authorizationQuote: '生成第一场文字镜头候选',
          continuesPrevious: false,
          constraints: [],
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
    setTask();
    const client = await connect(binding);
    const call = (target: Client) =>
      target.callTool({
        name: 'storyboard.start_scene_shots',
        arguments: { episodeNumber: 1, sceneNumber: 1, instruction: '生成镜头候选' },
      });
    const initialNames = (await client.listTools()).tools.map((t) => t.name);
    expect(initialNames).toContain('storyboard.start_scene_shots');
    expect(initialNames).toContain('storyboard.get_scene_task');
    for (const name of [
      'series.read_context',
      'storyboard.get_scene',
      'directing.get_scene',
      'storyboard.get_shot_candidate',
    ])
      expect(initialNames).not.toContain(name);
    const result = await call(client);
    const afterNames = (await client.listTools()).tools.map((t) => t.name);
    expect(afterNames).toContain('storyboard.get_shot_candidate');
    expect(afterNames).toContain('storyboard.get_scene_task');
    expect(afterNames).not.toContain('directing.get_scene');
    expect(result.structuredContent).toMatchObject({
      status: 'failed',
      candidate: null,
      waitExpired: false,
      issueCode: 'SHOT_STAGING_SOURCE_CONFLICT',
      issue: '门内锚点错误地归属门外雨棚。',
      message: expect.stringContaining('本次未生成'),
    });
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
      ),
    ).toHaveLength(1);
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
      ),
    ).toHaveLength(0);
    const reconnected = await connect(binding);
    expect((await call(reconnected)).isError).toBe(true);
    expect(
      (
        await reconnected.callTool({
          name: 'storyboard.autonomously_remake_scene',
          arguments: { episodeNumber: 1, sceneNumber: 1, restartFrom: 'shots' },
        })
      ).isError,
    ).toBe(true);
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
      ),
    ).toHaveLength(1);
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
      ),
    ).toHaveLength(0);
    setTask();
    expect((await reconnected.listTools()).tools.map((t) => t.name)).not.toContain(
      'storyboard.get_shot_candidate',
    );
    expect((await call(reconnected)).structuredContent).toMatchObject({ status: 'failed' });
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
      ),
    ).toHaveLength(2);
  });

  describe.each([
    [
      'directing.start_scene_design',
      PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
      PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
      PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    ],
    [
      'storyboard.start_scene_shots',
      PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
      PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
      PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
    ],
    [
      'storyboard.start_scene_board',
      PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
      PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
      PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
    ],
  ] as const)('%s cancellation', (name, startOperation, readOperation, cancelOperation) => {
    it.each(['notification', 'binding'] as const)(
      'preserves disconnected work until explicit %s cancellation',
      async (mode) => {
        const runId = randomUUID();
        const common = {
          agentPresetVersionId: 'test:v3',
          attemptCount: 1,
          completedAt: null,
          contextSnapshotId: randomUUID(),
          createdAt: NOW,
          errorCode: null,
          modelId: 'test',
          promptTemplateVersionId: 'test:v1',
          providerId: 'loopback_openai' as const,
          runId,
          sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
          status: 'running' as const,
        };
        const shotUpstream = {
          ...directingUpstream,
          coveragePlanVersionId: randomUUID(),
          directingProfileVersionId: randomUUID(),
          sceneDramaticAnalysisVersionId: randomUUID(),
          stagingPlanVersionId: randomUUID(),
        };
        const workspace =
          name === 'directing.start_scene_design'
            ? {
                ...directingEmptyWorkspace,
                activeRun: {
                  ...common,
                  baseCoveragePlanVersionId: null,
                  baseDirectingProfileVersionId: null,
                  baseSceneDramaticAnalysisVersionId: null,
                  baseStagingPlanVersionId: null,
                  upstream: directingUpstream,
                },
              }
            : name === 'storyboard.start_scene_shots'
              ? {
                  ...shotEmptyWorkspace,
                  activeRun: { ...common, baseShotSequenceVersionId: null, upstream: shotUpstream },
                }
              : {
                  ...panelEmptyWorkspace,
                  activeRun: {
                    ...common,
                    upstream: {
                      baseTimingPlanVersionId: null,
                      shotPlanVersionIds: [randomUUID()],
                      shotSequenceVersionId: randomUUID(),
                      shotUpstream,
                    },
                  },
                };
        const base = directingRequest();
        let entered!: () => void;
        const reading = new Promise<void>((resolve) => {
          entered = resolve;
        });
        let finishRead!: (value: InternalKernelResponse) => void;
        let acknowledge!: () => void;
        const cancellationAck = new Promise<void>((resolve) => {
          acknowledge = resolve;
        });
        let readRequest!: InternalKernelRequest;
        const request = vi.fn(
          async (input: InternalKernelRequest): Promise<InternalKernelResponse> => {
            if (input.operation === startOperation)
              return {
                ok: true,
                operation: input.operation,
                protocolVersion: PROTOCOL_VERSION,
                requestId: input.requestId,
                result: workspace,
              } as InternalKernelResponse;
            if (input.operation === readOperation) {
              readRequest = input;
              entered();
              return new Promise((resolve) => {
                finishRead = resolve;
              });
            }
            if (input.operation === cancelOperation) {
              await cancellationAck;
              return {
                ok: true,
                operation: input.operation,
                protocolVersion: PROTOCOL_VERSION,
                requestId: input.requestId,
                result: {
                  ...workspace,
                  activeRun: { ...workspace.activeRun, status: 'cancelled', completedAt: NOW },
                },
              } as InternalKernelResponse;
            }
            return base(input);
          },
        );
        const gateway = await startGateway(request);
        const binding = gateway.issue(PROJECT_ID);
        const headers = {
          Authorization: binding.authorization,
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
        };
        const response = await fetch(binding.url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'owned-candidate',
            method: 'tools/call',
            params: {
              name,
              arguments: {
                episodeNumber: 1,
                sceneNumber: 1,
                instruction: '生成本场文字候选，不采用',
                ...(name === 'directing.start_scene_design' ? { directingScope: 'full' } : {}),
              },
            },
          }),
        });
        await reading;
        await response.body!.cancel();
        const cancels = () =>
          request.mock.calls.filter(([input]) => input.operation === cancelOperation);
        expect(cancels()).toHaveLength(0);
        let cancellationSettled = false;
        let cancellation: Promise<void> | undefined;
        if (mode === 'notification') {
          const result = await fetch(binding.url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'notifications/cancelled',
              params: { requestId: 'owned-candidate' },
            }),
          });
          expect(result.status).toBe(202);
        } else
          cancellation = binding.cancel!().then(() => {
            cancellationSettled = true;
          });
        await vi.waitFor(() => expect(cancels()).toHaveLength(1));
        expect(cancels()[0]![0].payload).toEqual({ projectId: PROJECT_ID, runId });
        expect(cancellationSettled).toBe(false);
        acknowledge();
        await cancellation;
        // A pending workspace read may finish after cancellation; it must not restart work.
        finishRead({
          ok: true,
          operation: readRequest.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: readRequest.requestId,
          result: workspace,
        } as InternalKernelResponse);
        await binding.cancel!();
        expect(cancels()).toHaveLength(1);
        expect(
          request.mock.calls.filter(([input]) => input.operation === startOperation),
        ).toHaveLength(1);
        expect(
          request.mock.calls.filter(([input]) => input.operation === readOperation),
        ).toHaveLength(1);
      },
    );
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
        directingScope: 'full',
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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({
      instruction: '第一集第一场我想拍得更克制，先用雾笛和背影压住，别马上给船票特写。',
      directingScope: 'full',
      provider: { modelId: 'deepseek-v4-pro', providerId: 'deepseek', reasoningEffort: 'max' },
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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
    ]);
    const startRequest = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION);
    expect(startRequest?.payload).toMatchObject({ instruction, scriptSceneId: SCRIPT_SCENE_ID });
  });

  it('reuses a stopped scene dispatch across stateless calls and permits a later user request', async () => {
    const base = directingRequest();
    const request = vi.fn(async (input: InternalKernelRequest): Promise<InternalKernelResponse> => {
      const response = await base(input);
      if (
        response.ok &&
        response.operation === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION
      ) {
        return {
          ...response,
          result: {
            ...response.result,
            activeStageId: 'shots',
            completedAt: null,
            completedStageIds: ['directing'],
            progress: { completed: 1, total: 3 },
            status: 'blocked',
            blocked: {
              code: 'AGENT_REQUEST_SCHEMA_INVALID',
              message: '本次返修上下文过长',
              stageId: 'shots',
            },
          },
        };
      }
      return response;
    });
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'scene-dispatch-scope');
    const startUserTurn = () => {
      binding.beginTurn?.({ allowWrites: true });
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'scene-dispatch-scope',
        projectId: PROJECT_ID,
        userMessage: '重新设计第一场镜头并自动采用文字成果，不重复重跑。',
        authorizationSource: '重新设计第一场镜头并自动采用文字成果，不重复重跑。',
        intent: {
          objective: '第一场文字制作',
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          authorizationQuote: '自动采用文字成果',
          continuesPrevious: false,
          constraints: [],
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
    };
    startUserTurn();
    const firstClient = await connect(binding);
    expect((await firstClient.listTools()).tools.map((tool) => tool.name)).toContain(
      'storyboard.get_scene_task',
    );
    const call = (client: Client, extra: Record<string, unknown> = {}) =>
      client.callTool({
        name: 'storyboard.autonomously_remake_scene',
        arguments: { sceneNumber: 1, restartFrom: 'shots', ...extra },
      });
    expect((await call(firstClient, { episodeNumber: 1 })).structuredContent).toMatchObject({
      status: 'blocked',
    });
    const secondClient = await connect(binding);
    const repeated = await call(secondClient, {
      restartFrom: 'directing',
      instruction: '改写措辞再次尝试',
    });
    expect(repeated.structuredContent).toMatchObject({
      status: 'blocked',
      repeatedDispatch: true,
      issue: '本次返修上下文过长',
    });
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
      ),
    ).toHaveLength(1);
    startUserTurn();
    expect((await call(secondClient)).structuredContent).toMatchObject({ status: 'blocked' });
    expect(
      request.mock.calls.filter(
        ([r]) => r.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
      ),
    ).toHaveLength(2);
  });

  it.each(['continue', 'directing', 'shots', 'storyboard_panels'] as const)(
    'requires a new production %s request to dispatch before reading an old scene receipt',
    async (productionStartingStage) => {
      const request = directingRequest();
      const gateway = await startGateway(request);
      const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-continuation');
      const message = '继续把第一场文字分镜做完。';
      binding.beginTurn?.({ allowWrites: true });
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'production-continuation',
        projectId: PROJECT_ID,
        userMessage: message,
        authorizationSource: message,
        intent: {
          objective: message,
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          productionStartingStage,
          authorizationQuote: message,
          continuesPrevious: productionStartingStage === 'continue',
          constraints: [],
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
      const client = await connect(binding);
      expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
        'storyboard.get_scene_task',
      );
      const readBeforeDispatch = await client.callTool({
        name: 'storyboard.get_scene_task',
        arguments: { episodeNumber: 1, sceneNumber: 1 },
      });
      expect(readBeforeDispatch.isError).toBe(true);
      expect(
        request.mock.calls.some(
          ([input]) => input.operation === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
        ),
      ).toBe(false);

      const started = await client.callTool({
        name: 'storyboard.autonomously_remake_scene',
        arguments: { episodeNumber: 1, sceneNumber: 1 },
      });
      expect(started.isError).not.toBe(true);
      expect((await client.listTools()).tools.map((tool) => tool.name)).toContain(
        'storyboard.get_scene_task',
      );
    },
  );

  it('keeps an automatic consumer production request on the durable scene pipeline', async () => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'automatic-production');
    const message =
      '把这场戏做成可拍的文字分镜，镜头怎么安排你来定。先只看文字方案，不生成图片视频。';
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'automatic-production',
      projectId: PROJECT_ID,
      userMessage: message,
      authorizationSource: message,
      intent: {
        objective: message,
        mode: 'edit',
        deliverable: 'production',
        writeDomains: ['production'],
        productionStartingStage: 'continue',
        authorizationQuote: message,
        continuesPrevious: false,
        constraints: ['不生成图片视频'],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const names = (await client.listTools()).tools.map((tool) => tool.name);

    expect(names).toContain('storyboard.autonomously_remake_scene');
    for (const name of [
      'directing.start_scene_design',
      'directing.review_scene_candidate',
      'storyboard.start_scene_shots',
      'storyboard.review_scene_shot_candidate',
      'storyboard.start_scene_board',
      'storyboard.review_scene_board_candidate',
    ])
      expect(names).not.toContain(name);
    expect(
      (
        await client.callTool({
          name: 'storyboard.start_scene_shots',
          arguments: { episodeNumber: 1, sceneNumber: 1 },
        })
      ).isError,
    ).toBe(true);
  });

  it('deduplicates each scene while allowing all scenes in the authorized turn', () => {
    const taskRunId = randomUUID();
    const dispatches = new Set<string>();
    const firstSceneId = randomUUID();

    expect(claimSceneDispatch(dispatches, taskRunId, firstSceneId)).toBe('start');
    expect(claimSceneDispatch(dispatches, taskRunId, firstSceneId)).toBe('repeat');
    const secondSceneId = randomUUID();
    expect(claimSceneDispatch(dispatches, taskRunId, secondSceneId)).toBe('start');
    expect(claimSceneDispatch(dispatches, taskRunId, secondSceneId)).toBe('repeat');
    expect(dispatches).toEqual(
      new Set([`${taskRunId}:${firstSceneId}`, `${taskRunId}:${secondSceneId}`]),
    );
  });

  it.each(['shots', 'continue'] as const)(
    'hands an authorized scene request to the durable pipeline (restart=%s)',
    async (restartFrom) => {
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
        arguments: {
          episodeNumber: 1,
          instruction,
          restartFrom,
          sceneNumber: 1,
          directingScope: 'auto',
        },
        name: 'storyboard.autonomously_remake_scene',
      });

      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        currentStage: null,
        message: expect.stringContaining('本次文字流程已完成'),
        progress: { completed: 3, total: 3 },
        scene: { episodeNumber: 1, heading: '内·旧灯塔一层·夜', sceneNumber: 1 },
        status: 'completed',
      });
      expect(JSON.stringify(result.structuredContent)).not.toMatch(
        /candidateId|projectId|runId|scriptSceneId|VersionId/u,
      );
      expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
        PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
        NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
        NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
        ...(restartFrom === 'continue' ? [PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION] : []),
        PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
        PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
      ]);
      const startRequest = request.mock.calls
        .map(([input]) => input)
        .find((input) => input.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION);
      expect(startRequest?.payload).toMatchObject({
        instruction,
        provider: { modelId: 'mimo-v2.5-pro' },
        restartFromStageId: restartFrom === 'continue' ? null : restartFrom,
        scriptSceneId: SCRIPT_SCENE_ID,
      });
    },
  );

  it('keeps a local camera correction at the host-planned shot stage despite agent detours', async () => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'local-camera');
    const message = '只把这一镜改成中景，其他镜头、动作、对白和时长保留。';
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'local-camera',
      projectId: PROJECT_ID,
      userMessage: message,
      authorizationSource: message,
      intent: {
        objective: message,
        mode: 'edit',
        deliverable: 'production',
        writeDomains: ['production'],
        productionStartingStage: 'shots',
        authorizationQuote: message,
        continuesPrevious: false,
        constraints: ['其他镜头、动作、对白和时长保留'],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const client = await connect(binding);
    const result = await client.callTool({
      name: 'storyboard.autonomously_remake_scene',
      arguments: {
        episodeNumber: 1,
        sceneNumber: 1,
        restartFrom: 'directing',
        directingScope: 'auto',
      },
    });
    expect(result.isError).not.toBe(true);
    const start = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION);
    expect(start?.payload).toMatchObject({
      restartFromStageId: 'shots',
      instruction: expect.stringContaining(message),
    });
    const callsBeforeDetour = request.mock.calls.length;
    const detour = await client.callTool({
      name: 'production_design.develop',
      arguments: { kind: 'scene_state', episodeNumber: 1, sceneNumber: 1 },
    });
    expect(detour.isError).toBe(true);
    expect(JSON.stringify(detour)).toContain('Tool production_design.develop disabled');
    expect(request.mock.calls).toHaveLength(callsBeforeDetour);
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'production_design.develop',
    );
  });

  it.each([
    ['directing.start_scene_design', PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION],
    ['storyboard.start_scene_shots', PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION],
    ['storyboard.start_scene_board', PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION],
    ['storyboard.autonomously_remake_scene', PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION],
  ])('preserves the host user request through %s', async (name, operation) => {
    const request = directingRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'production-original');
    const original =
      name === 'directing.start_scene_design'
        ? '修正门内门外锚点归属与路线，保留剧情分析和覆盖，不采用。'
        : name === 'storyboard.autonomously_remake_scene'
          ? '只改窗边到门口的走位描述，保留锚点。镜头时长不要固定为7秒。'
          : '只生成窗边到门口的文字候选，不采用。保留锚点，镜头时长不要固定为7秒。';
    const scope =
      name === 'directing.start_scene_design' ? 'staging_spatial' : 'staging_descriptions';
    const setTask = () =>
      binding.setTask?.({
        version: 1,
        runId: randomUUID(),
        sessionId: 'production-original',
        projectId: PROJECT_ID,
        userMessage: original,
        authorizationSource: original,
        intent: {
          objective: '完成文字返修',
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          authorizationQuote: original,
          continuesPrevious: false,
          constraints: [],
        },
        status: 'running',
        updatedAt: NOW,
        detail: '',
      });
    setTask();
    const client = await connect(binding);
    const suggestion = '从课桌开始，镜头固定7秒。';
    const result = await client.callTool({
      name: name!,
      arguments: {
        episodeNumber: 1,
        sceneNumber: 1,
        instruction: suggestion,
        ...(['storyboard.autonomously_remake_scene', 'directing.start_scene_design'].includes(name!)
          ? { directingScope: scope }
          : {}),
        ...(name === 'storyboard.autonomously_remake_scene' ? { restartFrom: 'directing' } : {}),
      },
    });
    expect(result.isError).not.toBe(true);
    const start = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.operation === operation);
    expect(start?.payload).toMatchObject({ instruction: expect.stringContaining(original) });
    if (['storyboard.autonomously_remake_scene', 'directing.start_scene_design'].includes(name!))
      expect(start?.payload).toMatchObject({ directingScope: scope });
    const forwarded = (start!.payload as { instruction: string }).instruction;
    expect(JSON.parse(forwarded.slice(forwarded.indexOf('\n') + 1))).toEqual({
      creatorRequest: original,
    });
    {
      // Every creation entry accepts the original request without model paraphrasing.
      setTask();
      const minimal = await client.callTool({
        name,
        arguments: {
          episodeNumber: 1,
          sceneNumber: 1,
          ...(name === 'directing.start_scene_design' ? { directingScope: scope } : {}),
        },
      });
      expect(minimal.isError).not.toBe(true);
      const continued = request.mock.calls
        .map(([input]) => input)
        .filter((input) => input.operation === operation)
        .at(-1);
      if (name === 'storyboard.autonomously_remake_scene')
        expect(continued?.payload).toMatchObject({
          directingScope: 'auto',
          restartFromStageId: null,
        });
      const actual = (continued!.payload as { instruction: string }).instruction;
      expect(JSON.parse(actual.slice(actual.indexOf('\n') + 1))).toEqual({
        creatorRequest: original,
      });
    }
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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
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

  it.each(['ready', 'stale'] as const)(
    'reads exact saved generation specifications by page and preserves %s status',
    async (state) => {
      const archive = JSON.parse(
        await readFile(
          new URL(
            '../../../../docs/evaluations/2026-09-07/tide-text-production/fifth-current-formal-production.json',
            import.meta.url,
          ),
          'utf8',
        ),
      );
      const handoff = sceneMediaGenerationHandoffSchema.parse({
        ...archive.handoff,
        projectId: PROJECT_ID,
        scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
      });
      const workspace: SceneMediaGenerationWorkspace = {
        projectId: PROJECT_ID,
        scriptSceneRef: handoff.scriptSceneRef,
        currentHandoff: handoff,
        history: [handoff],
        state,
        issues: state === 'stale' ? ['正式剧本已修改。'] : [],
      };
      const request = generationHandoffRequest(workspace);
      const gateway = await startGateway(request);
      const client = await connect(gateway.issue(PROJECT_ID));
      const result = await client.callTool({
        name: 'generation.read_scene_specifications',
        arguments: { episodeNumber: 1, sceneNumber: 1, page: 2, pageSize: 1, kind: 'shot_video' },
      });
      const videos = handoff.units.filter((unit) => unit.kind === 'shot_video');
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        readiness: state,
        page: 2,
        total: videos.length,
        hasMore: true,
        specifications: [
          {
            shotNumber: 2,
            textSpecification: videos[1]!.textSpecification,
            durationFrames: videos[1]!.durationFrames,
            inputPlan: {
              compilerVersion: 'nos.production-input-plan:v1',
              status: 'incomplete',
              mediaGenerated: false,
              issues: expect.arrayContaining([
                { code: 'WORKFLOW_UNSELECTED', slotId: null, message: expect.any(String) },
              ]),
            },
          },
        ],
      });
      if (state === 'stale')
        expect(result.structuredContent).toMatchObject({
          message: expect.stringContaining('已过期'),
        });
      expect(request.mock.calls.every(([input]) => /\.get/u.test(input.operation))).toBe(true);
    },
  );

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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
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
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
      NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
      NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
      PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
    ]);
  });

  it('returns an explicit empty source state', async () => {
    const gateway = await startGateway(kernelRequest());
    const client = await connect(gateway.issue(PROJECT_ID));

    const sources = await client.callTool({ arguments: {}, name: 'project.list_sources' });
    expect(sources.structuredContent).toMatchObject({
      artifacts: [],
      documents: [],
      returnedArtifacts: 0,
      totalDocuments: 0,
    });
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
      timing: expect.objectContaining({
        targetSeconds: 960,
        plannedSeconds: 0,
        formalSceneCount: 0,
        missingEpisodeCount: 8,
        status: 'no_formal_scenes',
      }),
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
      PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
      PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
      PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
      PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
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

    const unboundResult = await callProjectOverview(gateway.issue(null));
    expect(unboundResult.isError).toBe(true);
    expect('structuredContent' in unboundResult).toBe(false);
    expect(toolText(unboundResult)).toContain('PROJECT_REQUIRED');

    const localOnlyResult = await callProjectOverview(gateway.issue(PROJECT_ID));
    expect(localOnlyResult.isError).toBe(true);
    expect(toolText(localOnlyResult)).toContain('PROJECT_DATA_CLOUD_RESTRICTED');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('returns an explicit empty result when the project narrative is not initialized', async () => {
    const gateway = await startGateway(kernelRequest('cloud-allowed', null));

    const result = await callProjectOverview(gateway.issue(PROJECT_ID));

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      initialized: false,
      narrative: null,
      project: { name: '星海计划' },
    });
  });

  it('keeps the saved receipt when the integrated post-save review fails', async () => {
    const internalWriting = { screenplay: vi.fn() } as unknown as ProjectInternalWritingService;
    const { client, context, binding } = await prepareQualityTransport(undefined, {
      internalWriting,
    });
    vi.mocked(internalWriting.screenplay).mockImplementation(async () => {
      Object.defineProperty(context, 'screenplays', {
        get() {
          throw new Error('Refresh transport failed');
        },
      });
      return { status: 'saved', changed: true, version: 2, runId: 'saved-run' };
    });
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'quality-transport',
      projectId: PROJECT_ID,
      userMessage: '优化第一集剧本',
      authorizationSource: '优化第一集剧本',
      intent: {
        objective: '优化第一集剧本',
        mode: 'edit',
        deliverable: 'screenplay',
        writeDomains: ['screenplay'],
        authorizationQuote: '优化第一集剧本',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const result = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, instruction: '让对白更克制' },
    });
    expect(result.isError, toolText(result)).not.toBe(true);
    expect(JSON.parse(toolText(result))).toMatchObject({
      status: 'saved',
      version: 2,
      qualityPending: true,
      episodeAccepted: false,
      automaticReviewStopped: true,
      nextRequiredAction: expect.stringContaining('同一任务不再重跑'),
    });
    const repeatedReview = await client.callTool({
      name: 'screenplay.check_quality',
      arguments: {},
    });
    expect(repeatedReview.isError).toBe(true);
    expect(JSON.parse(toolText(repeatedReview)).code).toBe('QUALITY_REVIEW_STOPPED');
    const repeatedWrite = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, instruction: '再试一次' },
    });
    expect(repeatedWrite.isError).toBe(true);
    expect(JSON.parse(toolText(repeatedWrite)).code).toBe('REPAIR_LIMIT_REACHED');
    expect(internalWriting.screenplay).toHaveBeenCalledTimes(1);
  });

  it('does not restart a terminal internal screenplay failure in the same user task', async () => {
    const internalWriting = {
      screenplay: vi
        .fn()
        .mockRejectedValue(
          new ProjectAgentToolError(
            'SCOPE_TOO_LARGE',
            '同一问题涉及的返修字段超过单次范围，候选保留但未修改。',
          ),
        ),
    } as unknown as ProjectInternalWritingService;
    const { client, binding } = await prepareQualityTransport(undefined, { internalWriting });
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'quality-transport',
      projectId: PROJECT_ID,
      userMessage: '优化第一集剧本',
      authorizationSource: '优化第一集剧本',
      intent: {
        objective: '优化第一集剧本',
        mode: 'edit',
        deliverable: 'screenplay',
        writeDomains: ['screenplay'],
        authorizationQuote: '优化第一集剧本',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });

    const failed = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, sceneNumber: 1, instruction: '让对白更克制' },
    });
    expect(failed.isError).toBe(true);
    expect(JSON.parse(toolText(failed))).toMatchObject({
      code: 'SCOPE_TOO_LARGE',
      retryable: false,
    });

    const repeated = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, sceneNumber: 1, instruction: '再试一次' },
    });
    expect(repeated.isError).toBe(true);
    expect(JSON.parse(toolText(repeated))).toMatchObject({
      code: 'REPAIR_LIMIT_REACHED',
      retryable: false,
    });
    expect(internalWriting.screenplay).toHaveBeenCalledTimes(1);
  });

  it('blocks repeated internal writing after an upstream review exceeds the authorized scope', async () => {
    const internalWriting = {
      screenplay: vi.fn().mockResolvedValue({ status: 'saved', changed: true, version: 2 }),
    } as unknown as ProjectInternalWritingService;
    const { client, context, binding } = await prepareQualityTransport(undefined, {
      internalWriting,
    });
    vi.mocked(internalWriting.screenplay).mockResolvedValue({
      status: 'saved',
      changed: true,
      version: context.screenplays[0]!.current.versionNumber,
    });
    context.screenplayQuality.findings.push({
      code: 'SCREENPLAY_UPSTREAM_DEPENDENCY_STALE',
      episodeNumber: 1,
      sceneKey: null,
      severity: 'P0',
      evidence: '故事线引用旧人物版本',
      message: '上游来源待复核',
      recommendation: '先复核故事线',
    });
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'quality-transport',
      projectId: PROJECT_ID,
      userMessage: '只修改第一场',
      authorizationSource: '只修改第一场',
      intent: {
        objective: '只修改第一场',
        mode: 'edit',
        deliverable: 'screenplay',
        writeDomains: ['screenplay'],
        authorizationQuote: '只修改第一场',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const first = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, sceneNumber: 1, instruction: '细化动作' },
    });
    expect(first.isError, toolText(first)).not.toBe(true);
    expect(JSON.parse(toolText(first))).toMatchObject({
      status: 'saved',
      blockedByScope: true,
      sourceReviewRequired: true,
      episodeAccepted: false,
    });
    const retry = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, instruction: '只刷新来源，重新保存' },
    });
    expect(retry.isError).toBe(true);
    expect(JSON.parse(toolText(retry)).code).toBe('SOURCE_REVIEW_OUTSIDE_SCOPE');
    expect(internalWriting.screenplay).toHaveBeenCalledTimes(1);
  });

  it('performs one internal screenplay repair and reviews the new formal version through one business call', async () => {
    const internalWriting = { screenplay: vi.fn() } as unknown as ProjectInternalWritingService;
    const review = vi
      .fn()
      .mockResolvedValueOnce({
        accepted: false,
        durationSupport: 'insufficient',
        criticalProblems: ['关键选择未发生'],
        canonConflicts: [],
        recommendedEdits: ['补足选择的反作用'],
        evidence: ['这是一段不应回传给主 Agent 或返修模型的长篇审读证据。'.repeat(200)],
        constraintResults: [{ source: 'story.world.governingRules[0]', status: 'consistent' }],
        dramaticDrive: 2,
        characterVoice: 4,
        causality: 4,
        endingPayoff: 2,
        pacing: 4,
        specificity: 4,
      })
      .mockResolvedValue({
        accepted: true,
        durationSupport: 'supported',
        criticalProblems: [],
        canonConflicts: [],
        dramaticDrive: 4,
        characterVoice: 4,
        causality: 4,
        endingPayoff: 4,
        pacing: 4,
        specificity: 4,
      });
    const { client, context, binding } = await prepareQualityTransport(review, { internalWriting });
    const versions: string[] = [];
    vi.mocked(internalWriting.screenplay).mockImplementation(async () => {
      const current = context.screenplays[0]!.current;
      current.versionId = randomUUID();
      current.versionNumber += 1;
      versions.push(current.versionId);
      return { version: current.versionNumber, changed: true };
    });
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'quality-transport',
      projectId: PROJECT_ID,
      userMessage: '优化整集剧本',
      authorizationSource: '优化整集剧本',
      intent: {
        objective: '优化整集剧本',
        mode: 'edit',
        deliverable: 'screenplay',
        writeDomains: ['screenplay'],
        authorizationQuote: '优化整集剧本',
        continuesPrevious: false,
        constraints: [],
      },
      status: 'running',
      updatedAt: NOW,
      detail: '',
    });
    const result = await client.callTool({
      name: 'screenplay.develop',
      arguments: { episodeNumber: 1, rewriteWhole: true, instruction: '让核心选择真正发生' },
    });
    expect(result.isError, toolText(result)).not.toBe(true);
    expect(JSON.parse(toolText(result))).toMatchObject({
      episodeAccepted: true,
      repairAttempts: 1,
      reviewedVersionId: versions[1],
    });
    expect(internalWriting.screenplay).toHaveBeenCalledTimes(2);
    expect(review).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(internalWriting.screenplay).mock.calls;
    expect(calls[1]![1]).toEqual(calls[0]![1]);
    expect(calls[1]![3]).toMatchObject({
      reviewedVersionId: versions[0],
      editorial: { criticalProblems: ['关键选择未发生'] },
    });
    expect(calls[1]![3]?.editorial).not.toHaveProperty('evidence');
    expect(calls[1]![3]?.editorial).not.toHaveProperty('constraintResults');
    expect(calls[1]![3]?.editorial).not.toHaveProperty('recommendedEdits');
  });

  it('rejects quality acceptance if formal references change during the review', async () => {
    let change: () => void = () => undefined;
    const review = vi.fn(async () => {
      change();
      return { accepted: true, durationSupport: 'supported' } as ScreenplayEditorialReview;
    });
    const { client, context } = await prepareQualityTransport(review);
    change = () => {
      context.story!.current.versionId = randomUUID();
    };
    const result = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('审读期间正式来源已变化');
  });

  it('automatically loads the only saved episode before a quality check', async () => {
    const review = vi.fn(async () => ({
      accepted: true,
      durationSupport: 'supported',
    })) as unknown as NonNullable<NarrativeToolGatewayDependencies['reviewScreenplay']>;
    const { client } = await prepareQualityTransport(review, {}, false);

    const result = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });

    expect(result.isError, toolText(result)).not.toBe(true);
    expect(JSON.parse(toolText(result))).toMatchObject({
      episodeAccepted: true,
      currentEpisode: { episodeNumber: 1 },
    });
    expect(review).toHaveBeenCalledTimes(1);
  });

  it('shares an in-flight review and invalidates its cache when formal references change', async () => {
    let finish!: (result: ScreenplayEditorialReview) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = new Promise<ScreenplayEditorialReview>((resolve) => {
      finish = resolve;
    });
    const review = vi.fn(async () => {
      entered();
      return pending;
    });
    const { client, context, knowledge } = await prepareQualityTransport(review);
    const readsBefore = knowledge.mock.calls.length;
    const first = client.callTool({ name: 'screenplay.check_quality', arguments: {} });
    await started;
    const second = client.callTool({ name: 'screenplay.check_quality', arguments: {} });
    await vi.waitFor(() =>
      expect(knowledge.mock.calls.length).toBeGreaterThanOrEqual(readsBefore + 2),
    );
    expect(review).toHaveBeenCalledTimes(1);
    finish({ accepted: true } as ScreenplayEditorialReview);
    const results = await Promise.all([first, second]);
    for (const result of results) expect(result.isError, toolText(result)).not.toBe(true);
    expect(review).toHaveBeenCalledTimes(1);
    context.story!.current.versionId = randomUUID();
    expect(
      (await client.callTool({ name: 'screenplay.check_quality', arguments: {} })).isError,
    ).not.toBe(true);
    expect(review).toHaveBeenCalledTimes(2);
  });

  it('does not accept a structurally ready screenplay without independent capacity review', async () => {
    const { client } = await prepareQualityTransport();
    const result = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
    expect(result.isError, toolText(result)).not.toBe(true);
    expect(JSON.parse(toolText(result))).toMatchObject({
      structuralAccepted: true,
      episodeAccepted: false,
      performedDurationVerified: false,
    });
  });

  it.each(['supported', 'insufficient', 'uncertain'] as const)(
    'keeps content capacity and performed timing separate in the actual MCP receipt: %s',
    async (durationSupport) => {
      const review = vi.fn(
        async () =>
          ({
            accepted: durationSupport === 'supported',
            durationSupport,
            durationSupportReason: '核对实际正文后的测试结论。',
            evidence: ['不应回传给主 Agent 的完整逐行审读证据。'],
            recommendedEdits: ['可选的局部润色建议。'],
            criticalProblems: [],
            canonConflicts: [],
            dramaticDrive: 4,
            characterVoice: 4,
            causality: 4,
            endingPayoff: 4,
            pacing: 4,
            specificity: 4,
          }) as unknown as ScreenplayEditorialReview,
      );
      const { client } = await prepareQualityTransport(review);
      const result = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(result.isError, toolText(result)).not.toBe(true);
      const receipt = JSON.parse(toolText(result));
      expect(receipt).toMatchObject({
        episodeAccepted: durationSupport === 'supported',
        acceptanceScope: 'literary_draft',
        performedDurationVerified: false,
        timingReviewPending: durationSupport === 'uncertain',
        repairRequired: durationSupport === 'insufficient',
        episodeReport: { durationAssessment: { totalDurationStatus: 'unverified' } },
      });
      expect(receipt.editorial).not.toHaveProperty('evidence');
      expect(receipt.editorial).not.toHaveProperty('recommendedEdits');
      await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(review).toHaveBeenCalledTimes(1);
    },
  );

  it('defers uncertain timing without rewriting an otherwise usable screenplay', async () => {
    const review = vi.fn(
      async () =>
        ({
          accepted: false,
          durationSupport: 'uncertain',
          durationSupportReason: '动作有连续变化，但仍需试读或分镜计时确认九十秒节奏。',
          criticalProblems: [],
          canonConflicts: [],
          dramaticDrive: 4,
          characterVoice: 4,
          causality: 4,
          endingPayoff: 4,
          pacing: 3,
          specificity: 4,
        }) as unknown as ScreenplayEditorialReview,
    );
    const { client } = await prepareQualityTransport(review);

    const result = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });

    expect(result.isError, toolText(result)).not.toBe(true);
    expect(JSON.parse(toolText(result))).toMatchObject({
      episodeAccepted: false,
      timingReviewPending: true,
      repairRequired: false,
      editorial: { durationSupport: 'uncertain' },
      nextRequiredAction: expect.stringContaining('不要为得到通过反复重跑审读'),
    });
  });

  it.each(['cancel', 'timeout'])(
    'propagates MCP %s, blocks same-task retries and permits a new user turn',
    async (mode) => {
      let entered!: () => void;
      let stopped!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const aborted = new Promise<void>((resolve) => {
        stopped = resolve;
      });
      const review = vi
        .fn<NonNullable<NarrativeToolGatewayDependencies['reviewScreenplay']>>()
        .mockImplementationOnce(
          async ({ signal }) =>
            new Promise((_, reject) => {
              signal.addEventListener(
                'abort',
                () => {
                  stopped();
                  reject(new Error('Review cancelled'));
                },
                { once: true },
              );
              entered();
            }),
        )
        .mockResolvedValue({ accepted: true } as ScreenplayEditorialReview);
      const { client, binding } = await prepareQualityTransport(review);
      const abort = new AbortController();
      const call = client.callTool({ name: 'screenplay.check_quality', arguments: {} }, undefined, {
        signal: abort.signal,
        timeout: mode === 'timeout' ? 100 : 1000,
      });
      const failed = expect(call).rejects.toThrow();
      await started;
      if (mode === 'cancel') abort.abort();
      await failed;
      await aborted;
      const repeated = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(JSON.parse(toolText(repeated)).code).toBe('QUALITY_REVIEW_STOPPED');
      expect(review).toHaveBeenCalledTimes(1);
      binding.beginTurn?.({ allowWrites: false });
      await client.callTool({ name: 'screenplay.get_context', arguments: { episodeNumber: 1 } });
      const fresh = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(fresh.isError, toolText(fresh)).not.toBe(true);
      expect(review).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['reconnect', 'cancel'])(
    'preserves disconnected review work until %s explicitly resolves it',
    async (mode) => {
      let finish!: (result: ScreenplayEditorialReview) => void;
      let observedSignal: AbortSignal | undefined;
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      let stopped!: () => void;
      const cancelled = new Promise<void>((resolve) => {
        stopped = resolve;
      });
      const review = vi
        .fn<NonNullable<NarrativeToolGatewayDependencies['reviewScreenplay']>>()
        .mockImplementationOnce(
          async ({ signal }) =>
            new Promise((resolve, reject) => {
              finish = resolve;
              observedSignal = signal;
              signal.addEventListener('abort', () => {
                stopped();
                reject(new Error('Explicitly cancelled'));
              });
              entered();
            }),
        )
        .mockResolvedValue({ accepted: true } as ScreenplayEditorialReview);
      const { client, binding } = await prepareQualityTransport(review);
      const headers = {
        Authorization: binding.authorization,
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
      };
      const response = await fetch(binding.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'disconnected-review',
          method: 'tools/call',
          params: { name: 'screenplay.check_quality', arguments: {} },
        }),
      });
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      await started;
      await response.body!.cancel();
      expect(observedSignal?.aborted).toBe(false);
      if (mode === 'cancel') {
        const cancellation = await fetch(binding.url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'notifications/cancelled',
            params: { requestId: 'disconnected-review' },
          }),
        });
        expect(cancellation.status).toBe(202);
        await cancelled;
        await vi.waitFor(() => expect(observedSignal?.aborted).toBe(true));
        const repeated = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
        expect(JSON.parse(toolText(repeated)).code).toBe('QUALITY_REVIEW_STOPPED');
        binding.beginTurn?.({ allowWrites: false });
        await client.callTool({ name: 'screenplay.get_context', arguments: { episodeNumber: 1 } });
      } else {
        finish({ accepted: true } as ScreenplayEditorialReview);
      }
      const fresh = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(fresh.isError, toolText(fresh)).not.toBe(true);
      expect(review).toHaveBeenCalledTimes(mode === 'cancel' ? 2 : 1);
    },
  );

  it('returns the stable Kernel error without querying later narrative operations', async () => {
    const request = missingProjectRequest();
    const gateway = await startGateway(request);

    const result = await callProjectOverview(gateway.issue(PROJECT_ID));

    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('NOT_FOUND');
    expect(request).toHaveBeenCalledOnce();
  });
});

async function startGateway(
  request: ReturnType<typeof kernelRequest>,
  modelConfigurationProvider?: { get(): Promise<TextModelSettings> },
  dependencies?: NarrativeToolGatewayDependencies,
): Promise<NarrativeToolGateway> {
  const gateway = new NarrativeToolGateway(
    { request } as unknown as KernelClient,
    logger,
    modelConfigurationProvider,
    dependencies,
  );
  await gateway.start();
  openGateways.push(gateway);
  return gateway;
}

async function prepareQualityTransport(
  reviewScreenplay?: NonNullable<NarrativeToolGatewayDependencies['reviewScreenplay']>,
  dependencies: NarrativeToolGatewayDependencies = {},
  loadContext = true,
) {
  const raw = JSON.parse(
    await readFile(
      join(process.cwd(), 'docs/evaluations/2026-09-06/samples/ferry-first-draft.json'),
      'utf8',
    ),
  );
  const context = parseScreenplayEvaluationContext(raw.reports[0].after);
  const request = kernelRequest();
  const knowledge = storyKnowledgeRequest();
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (input) => {
    if (
      input.operation === STORY_KNOWLEDGE_INITIALIZE_OPERATION ||
      input.operation === STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION
    )
      return knowledge(input);
    if (input.operation === CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION) {
      return {
        ok: true,
        operation: input.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: input.requestId,
        result: context,
      };
    }
    return original(input);
  });
  const gateway = await startGateway(request, undefined, {
    ...dependencies,
    ...(reviewScreenplay ? { reviewScreenplay } : {}),
  });
  const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'quality-transport');
  const client = await connect(binding);
  if (loadContext) {
    const loaded = await client.callTool({
      name: 'screenplay.get_context',
      arguments: { episodeNumber: 1 },
    });
    expect(loaded.isError, toolText(loaded)).not.toBe(true);
  }
  return { client, context, knowledge, binding };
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

async function callProjectOverview(binding: ProjectToolBinding) {
  const client = await connect(binding);
  return client.callTool({ arguments: {}, name: 'project.get_overview' });
}

function toolText(result: Awaited<ReturnType<Client['callTool']>>): string {
  if (!Array.isArray(result.content)) return '';
  const first = result.content[0];
  if (typeof first !== 'object' || first === null || !('type' in first) || !('text' in first)) {
    return '';
  }
  return first.type === 'text' && typeof first.text === 'string' ? first.text : '';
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

function flatCharacterArguments(
  character: Record<string, unknown> & {
    appearance: Record<string, unknown>;
    episodeStates: Record<string, unknown>[];
  },
  relationship: Record<string, unknown> & { changes: Record<string, unknown>[] },
) {
  const { appearance, episodeStates, ...profile } = character;
  const { changes, ...edge } = relationship;
  const prefix = (name: string, fields: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key.startsWith(name) ? key : `${name}${key[0]!.toUpperCase()}${key.slice(1)}`,
        value,
      ]),
    );
  return {
    ...profile,
    ...appearance,
    ...prefix('episode', episodeStates[0]!),
    ...prefix('relationship', edge),
    ...prefix('change', changes[0]!),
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
      episodeNumber,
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

function existingStoryDocument(): StoryCreativeDocument {
  const story = storySaveArguments();
  return {
    createdAt: NOW,
    current: {
      authorType: 'agent',
      changeSet: {},
      changeSummary: story.instruction,
      content: {
        completeStory: story.completeStory,
        logline: story.logline,
        storyCore: story.storyCore,
        themeDirection: story.themeDirection,
        title: story.title,
        world: null,
      },
      createdAt: NOW,
      dependencies: [],
      documentId: CREATIVE_DOCUMENT_ID,
      modelId: 'deepseek-v4-flash',
      parentVersionId: null,
      providerId: 'deepseek-official',
      skillName: 'original-series-development',
      skillVersion: '1',
      versionId: CREATIVE_DOCUMENT_VERSION_ID,
      versionNumber: 3,
    },
    documentId: CREATIVE_DOCUMENT_ID,
    documentKey: 'main',
    documentType: 'story_design',
    projectId: PROJECT_ID,
    updatedAt: NOW,
  };
}

function existingCreativeCharacterDocuments(): {
  readonly characters: CharacterCreativeDocument;
  readonly relationships: CharacterRelationshipCreativeDocument;
} {
  const input = characterSaveArguments();
  const content = mainAgentCharacterDesignContentSchema.parse({
    characters: input.characters.map((character) => ({
      ...character,
      episodeStates: character.episodeStates.map((state, index) => ({
        ...state,
        episodeNumber: index + 1,
      })),
    })),
    relationships: input.relationships,
    summary: input.summary,
  });
  const metadata = {
    authorType: 'agent' as const,
    changeSet: {},
    changeSummary: input.instruction,
    createdAt: NOW,
    dependencies: [],
    modelId: 'mimo-v2.5-pro',
    parentVersionId: null,
    providerId: 'deepseek-official',
    skillName: 'character-refinement',
    skillVersion: '1',
    versionNumber: 1,
  };
  return {
    characters: {
      createdAt: NOW,
      current: {
        ...metadata,
        content: { characters: content.characters, summary: content.summary },
        documentId: CHARACTER_DOCUMENT_ID,
        versionId: CHARACTER_DOCUMENT_VERSION_ID,
      },
      documentId: CHARACTER_DOCUMENT_ID,
      documentKey: 'main',
      documentType: 'character_design',
      projectId: PROJECT_ID,
      updatedAt: NOW,
    },
    relationships: {
      createdAt: NOW,
      current: {
        ...metadata,
        content: { relationships: content.relationships },
        documentId: RELATIONSHIP_DOCUMENT_ID,
        versionId: RELATIONSHIP_DOCUMENT_VERSION_ID,
      },
      documentId: RELATIONSHIP_DOCUMENT_ID,
      documentKey: 'main',
      documentType: 'character_relationships',
      projectId: PROJECT_ID,
      updatedAt: NOW,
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
  seriesStory: StoryCreativeDocument | null = null,
  seriesCharacters: CharacterCreativeDocument | null = null,
  seriesRelationships: CharacterRelationshipCreativeDocument | null = null,
  screenplayQuality: ScreenplayQualityReport = EMPTY_SCREENPLAY_QUALITY,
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
    if (request.operation === CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION) {
      const project = projectDetails(privacy);
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          characterRelationships: seriesRelationships,
          characters: seriesCharacters,
          project: {
            aspectRatio: project.deliveryClassification.aspectRatio,
            contentFormTermId: project.deliveryClassification.contentFormTermId,
            language: project.deliveryClassification.language,
            name: project.name,
            projectId: project.projectId,
            quality: project.deliveryClassification.quality,
            structure: project.deliveryClassification.structure,
          },
          screenplayQuality,
          screenplayVersions: [],
          screenplays: [],
          story: seriesStory,
          storylines: [],
        },
      };
    }
    if (request.operation === CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          checkedVersionId: null,
          issues: [
            {
              code: 'STORY_DOCUMENT_MISSING',
              message: '正式故事文档尚未创建。',
              path: 'story',
              severity: 'error',
            },
          ],
          knowledgeGraph: {
            causalEdges: 0,
            characterNodes: 0,
            coveredEpisodes: 0,
            eventNodes: 0,
            relationshipEdges: 0,
            status: 'not_ready',
            targetEpisodes: 3,
          },
          valid: false,
        },
      };
    }
    if (request.operation === CREATIVE_DOCUMENT_PATCH_STORY_OPERATION) {
      const payload = (
        request as Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_PATCH_STORY_OPERATION }
        >
      ).payload;
      const previous = seriesStory ?? existingStoryDocument();
      const versionNumber = previous.current.versionNumber + 1;
      const world = payload.changes.world;
      const completeWorld =
        world === undefined
          ? previous.current.content.world
          : {
              governingRules: world.governingRules!,
              timeAndPlace: world.timeAndPlace!,
              worldPremise: world.worldPremise!,
            };
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          document: {
            ...previous,
            current: {
              ...previous.current,
              changeSet: {},
              changeSummary: payload.changeSummary,
              content: {
                ...previous.current.content,
                world: completeWorld,
              },
              parentVersionId: previous.current.versionId,
              versionId: PATCHED_CREATIVE_DOCUMENT_VERSION_ID,
              versionNumber,
            },
            updatedAt: NOW,
          },
          event: {
            documentId: previous.documentId,
            documentKey: previous.documentKey,
            documentType: previous.documentType,
            eventId: CREATIVE_DOCUMENT_EVENT_ID,
            eventType: 'creative-document.committed',
            occurredAt: NOW,
            projectId: payload.projectId,
            versionId: PATCHED_CREATIVE_DOCUMENT_VERSION_ID,
            versionNumber,
          },
          replayed: false,
        },
      };
    }
    if (request.operation === CREATIVE_DOCUMENT_WRITE_STORY_OPERATION) {
      const payload = (
        request as Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_STORY_OPERATION }
        >
      ).payload;
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          document: {
            createdAt: NOW,
            current: {
              authorType: 'agent',
              changeSet: {},
              changeSummary: payload.changeSummary,
              content: payload.content,
              createdAt: NOW,
              dependencies: [],
              documentId: CREATIVE_DOCUMENT_ID,
              modelId: payload.modelId,
              parentVersionId: null,
              providerId: payload.providerId,
              skillName: payload.skillName,
              skillVersion: payload.skillVersion,
              versionId: CREATIVE_DOCUMENT_VERSION_ID,
              versionNumber: 1,
            },
            documentId: CREATIVE_DOCUMENT_ID,
            documentKey: 'main',
            documentType: 'story_design',
            projectId: payload.projectId,
            updatedAt: NOW,
          },
          event: {
            documentId: CREATIVE_DOCUMENT_ID,
            documentKey: 'main',
            documentType: 'story_design',
            eventId: CREATIVE_DOCUMENT_EVENT_ID,
            eventType: 'creative-document.committed',
            occurredAt: NOW,
            projectId: payload.projectId,
            versionId: CREATIVE_DOCUMENT_VERSION_ID,
            versionNumber: 1,
          },
          replayed: false,
        },
      };
    }
    if (request.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION) {
      const payload = (
        request as Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION }
        >
      ).payload;
      const defaults = existingCreativeCharacterDocuments();
      const content =
        payload.content ??
        mergeCharacterDesignRevision(
          {
            ...defaults.characters.current.content,
            ...defaults.relationships.current.content,
          },
          payload.changes!,
        );
      const metadata = {
        authorType: 'agent' as const,
        changeSet: {},
        changeSummary: payload.changeSummary,
        createdAt: NOW,
        modelId: payload.modelId,
        parentVersionId: null,
        providerId: payload.providerId,
        skillName: payload.skillName,
        skillVersion: payload.skillVersion,
        versionNumber: 1,
      };
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          characters: {
            document: {
              createdAt: NOW,
              current: {
                ...metadata,
                content: {
                  characters: content.characters,
                  summary: content.summary,
                },
                dependencies: [],
                documentId: CHARACTER_DOCUMENT_ID,
                versionId: CHARACTER_DOCUMENT_VERSION_ID,
              },
              documentId: CHARACTER_DOCUMENT_ID,
              documentKey: 'main',
              documentType: 'character_design',
              projectId: payload.projectId,
              updatedAt: NOW,
            },
            event: {
              documentId: CHARACTER_DOCUMENT_ID,
              documentKey: 'main',
              documentType: 'character_design',
              eventId: CHARACTER_DOCUMENT_EVENT_ID,
              eventType: 'creative-document.committed',
              occurredAt: NOW,
              projectId: payload.projectId,
              versionId: CHARACTER_DOCUMENT_VERSION_ID,
              versionNumber: 1,
            },
            replayed: false,
          },
          relationships: {
            document: {
              createdAt: NOW,
              current: {
                ...metadata,
                content: { relationships: content.relationships },
                dependencies: [],
                documentId: RELATIONSHIP_DOCUMENT_ID,
                versionId: RELATIONSHIP_DOCUMENT_VERSION_ID,
              },
              documentId: RELATIONSHIP_DOCUMENT_ID,
              documentKey: 'main',
              documentType: 'character_relationships',
              projectId: payload.projectId,
              updatedAt: NOW,
            },
            event: {
              documentId: RELATIONSHIP_DOCUMENT_ID,
              documentKey: 'main',
              documentType: 'character_relationships',
              eventId: RELATIONSHIP_DOCUMENT_EVENT_ID,
              eventType: 'creative-document.committed',
              occurredAt: NOW,
              projectId: payload.projectId,
              versionId: RELATIONSHIP_DOCUMENT_VERSION_ID,
              versionNumber: 1,
            },
            replayed: false,
          },
        },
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
    if (request.operation === PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        requestId: request.requestId,
        protocolVersion: PROTOCOL_VERSION,
        result: {
          projectId: PROJECT_ID,
          state: 'empty',
          currentProfile: null,
          profileVersions: [],
          dramaticAnalysisVersions: [],
          stagingPlanVersions: [],
          coveragePlanVersions: [],
          scenes: [],
          freshness: { assessedAt: NOW, freshness: 'unknown', reasons: [] },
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
  const base = kernelRequest();
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (
      request.operation === PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION ||
      request.operation === PROJECT_OPEN_OPERATION
    )
      return base(request);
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
    if (
      request.operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION ||
      request.operation === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION
    ) {
      const completed = request.operation === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION;
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          activeStageId: completed ? null : 'shots',
          authorization: 'user_scoped_auto_adopt',
          blocked: null,
          childRunId: null,
          completedAt: completed ? NOW : null,
          completedStageIds: completed
            ? ['directing', 'shots', 'storyboard_panels']
            : ['directing'],
          createdAt: NOW,
          failure: null,
          policy: 'auto_adopt_with_gates',
          progress: { completed: completed ? 3 : 1, total: 3 },
          projectId: PROJECT_ID,
          resumeCount: 0,
          runId: AUTONOMOUS_SCENE_RUN_ID,
          scriptSceneId: SCRIPT_SCENE_ID,
          stageAttempt: 0,
          status: completed ? 'completed' : 'running',
          target: 'storyboard_formal',
          updatedAt: NOW,
          version: completed ? 3 : 2,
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

function generationHandoffRequest(workspaceOverride?: SceneMediaGenerationWorkspace) {
  const base = directingRequest();
  return vi.fn(async (request: InternalKernelRequest): Promise<InternalKernelResponse> => {
    if (request.operation === PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION) {
      return {
        ok: true,
        operation: request.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: workspaceOverride ?? {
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
  if (request.operation !== NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION)
    throw new Error('Expected screenplay workspace operation.');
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
