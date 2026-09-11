import { SeededOutputReplay } from './evaluation/seeded-output-replay';
import { ProjectAgentToolError } from './project-agent-query-service';
import type { ProjectInternalCharacterVisualService } from './project-internal-character-visual-service';
import type { ProjectInternalProductionDesignService } from './project-internal-production-design-service';
import type { ProjectImagePromptService } from './project-image-prompt-service';
import type { ProjectInternalWritingService } from './project-internal-writing-service';
import type { ProjectInternalDirectorService } from './project-internal-director-service';
import { sceneDirectingStagingRevisionOutputSchema } from '@narrativeos/contracts/internal';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  sceneMediaGenerationHandoffSchema,
  type SceneMediaGenerationWorkspace,
} from '@narrativeos/contracts';
import { createKernelService } from '../../../kernel/src/kernel-service';
import { createSceneShotOutputParameters } from '../../../kernel/src/modules/production/storyboard/agent/scene-shot-model-output';
import { createBatchShotReviewParameters } from '../../../kernel/src/modules/production/storyboard/agent/scene-shot-quality-review';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import { FLAT_DOCUMENT_TOOLS } from './flat-document-drafts';
import { NARRATIVE_SKILL_TOOL_GROUPS } from '@narrativeos/runtime-dsh';
import { smokeShippedDshToolCatalog } from './dsh-tool-catalog-smoke';
import { narrativeCallableToolName, NARRATIVE_SKILL_NAMES } from '@narrativeos/runtime-dsh';
import { FLAT_CHARACTER_TOOLS } from './flat-character-tools';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  ARTIFACT_LIST_OPERATION,
  mergeCharacterDesignRevision,
  CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION,
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION,
  CREATIVE_DOCUMENT_PATCH_STORY_OPERATION,
  CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
  CREATIVE_DOCUMENT_WRITE_STORY_OPERATION,
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
  PROJECT_OPEN_OPERATION,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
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
  type PlotPlanVersion,
  type ProjectDetails,
  type SceneDirectingAgentWorkspace,
  type SceneShotAgentWorkspace,
  type CharacterCreativeDocument,
  type CharacterRelationshipCreativeDocument,
  type ContinuityEvaluationReport,
  type StoryboardPanelAgentWorkspace,
  type ScreenplayAgentWorkspace,
  type ScreenplayQualityReport,
  type StoryKnowledgeSnapshot,
  type StoryCreativeDocument,
  type StoryDevelopmentWorkflow,
  type TextModelSettings,
  type StructuredScriptDraft,
  type StructuredScriptVersion,
  type WorldStateSnapshot,
  mainAgentCharacterDesignContentSchema,
  mainAgentStoryDesignContentSchema,
  storyDocumentContentSchema,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  InternalKernelRequest,
  InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { parseScreenplayEvaluationContext } from './evaluation/replay-context';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  NarrativeToolGateway,
  assertScreenplayRevisionRetryAvailable,
  assertScreenplaySaveAvailable,
  assertStorylineContextAvailable,
  compactCharacterDesignForStoryline,
  compactCharacterContext,
  compactStoryKnowledgeForScreenplay,
  compactStoryForStoryline,
  type ProjectToolBinding,
  type NarrativeToolGatewayDependencies,
} from './narrative-tool-gateway';
import type { ScreenplayEditorialReview } from './screenplay-editorial-review';
import { createEditableScreenplayEpisode } from './project-main-agent-screenplay-context';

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
      binding.activateSkill?.('character-visual-development');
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
      otherBinding.activateSkill?.('character-visual-development');
      expect(toolText(await (await connect(otherBinding)).callTool(input))).toContain(
        'CONTEXT_REQUIRED',
      );
      binding.beginTurn?.();
      binding.activateSkill?.('character-visual-development');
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
  });
  it('keeps internal creation tools compact and expands exact editing only on demand without granting writes', async () => {
    const internalWriting = {
      characters: vi.fn().mockResolvedValue({ status: 'saved' }),
    } as unknown as ProjectInternalWritingService;
    const gateway = await startGateway(kernelRequest(), undefined, { internalWriting });
    const binding = gateway.issue(PROJECT_ID, undefined, undefined, 'internal-tools');
    binding.beginTurn?.({ allowWrites: true });
    binding.setTask?.({
      version: 1,
      runId: randomUUID(),
      sessionId: 'internal-tools',
      projectId: PROJECT_ID,
      userMessage: '完善小林的人物设定',
      authorizationSource: '完善小林的人物设定',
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
    const client = await connect(binding);
    const catalog = await client.listTools();
    expect(catalog.tools.map((t) => t.name).toSorted()).toEqual(
      [
        'characters.develop',
        'continuity.check',
        'project.get_settings',
        'screenplay.list_scenes',
        'skill.activate',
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
  it('exposes production inspection only when explicitly loaded or performing read-only work', async () => {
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
    expect(inspection.structuredContent).toHaveProperty('shots.items');
    expect(inspection.structuredContent).toHaveProperty('panels.shots');
    expect(inspection.structuredContent).toMatchObject({
      continuity: fullView.continuity,
      issues: fullView.issues,
    });
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'storyboard.autonomously_remake_scene',
    );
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
    await client.callTool({
      name: 'skill.activate',
      arguments: { name: 'original-series-development' },
    });
    expect(await client.listTools()).toEqual(initialCatalog);
    await client.callTool({ name: 'skill.activate', arguments: { name: 'screenplay-writing' } });
    expect(await client.listTools()).toEqual(initialCatalog);
    await client.callTool({
      name: 'tool.load',
      arguments: { domains: ['story', 'character_visual'] },
    });
    expect(await client.listTools()).toEqual(initialCatalog);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain('cast.begin_draft');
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
    expect(initial.some((tool) => tool.name === 'screenplay.write_scene')).toBe(true);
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
          ? '把第一场自动做成文字分镜，直接采用，不要生成图片视频'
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

  it('persists every creative domain through flat MCP calls against the real kernel, resumes drafts, and rejects stale commits', async () => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'nos-flat-creative-'));
    const kernel = await createKernelService({ workspaceRoot, logger });
    const gateway = new NarrativeToolGateway(
      {
        request: (input: InternalKernelRequest) => kernel.handle(input),
      } as unknown as KernelClient,
      logger,
    );
    const clients: Client[] = [];
    try {
      await gateway.start();
      let projectId = '';
      const creation = {
        idempotencyKey: randomUUID(),
        onProjectCreated: (project: { projectId: string }) => {
          projectId = project.projectId;
        },
      };
      const initial = gateway.issue(null, undefined, creation, 'flat-session');
      initial.beginTurn?.({ allowWrites: true, allowProjectCreation: true });
      const connect = async (binding: ProjectToolBinding) => {
        const client = new Client({ name: 'flat-real-kernel', version: '1' });
        await client.connect(
          new StreamableHTTPClientTransport(new URL(binding.url), {
            requestInit: { headers: { Authorization: binding.authorization } },
          }) as Transport,
        );
        clients.push(client);
        return client;
      };
      let client = await connect(initial);
      const call = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await client.callTool({ name, arguments: args });
        expect(result.isError, `${name}: ${toolText(result)}`).not.toBe(true);
        return JSON.parse(toolText(result));
      };
      await call('project.create', {
        name: '字段接口集成测试',
        structureKind: 'series',
        targetEpisodeCount: 3,
        targetEpisodeDurationSeconds: 120,
      });
      await call('skill.activate', { name: 'original-series-development' });
      await call('series.read_context');
      const story = {
        ...existingStoryDocument().current.content,
        world: {
          timeAndPlace: '当代中国城市的旧照相馆。',
          worldPremise: '底片保留了失踪者的最后线索。',
          governingRules: ['所有证据必须通过现实中的查证确认。'],
        },
      };
      story.completeStory = {
        ...story.completeStory,
        seasons: [
          {
            seasonNumber: 1,
            startEpisodeNumber: 1,
            endEpisodeNumber: 3,
            title: '底片真相',
            centralConflict: '父女需要共同面对证据和家庭责任。',
            seasonGoal: '在拆迁前查明底片的真相。',
            climax: '女儿公开证据，父亲承认责任。',
            endingState: '父女建立不再隐瞒的关系。',
            nextSeasonHook: null,
          },
        ],
      };
      await saveFlatFixture(client, {
        name: 'story.write',
        arguments: {
          changeKey: 'story-initial',
          changeSummary: '保存测试故事',
          content: JSON.parse(
            JSON.stringify(story).replaceAll('女儿', '林遥').replaceAll('父亲', '林正'),
          ),
        },
      });
      const cast = characterSaveArguments();
      await saveFlatFixture(client, {
        name: 'characters.write',
        arguments: {
          changeKey: 'cast-initial',
          changeSummary: '保存初始人物及关系',
          content: {
            characters: cast.characters,
            relationships: cast.relationships,
            summary: cast.summary,
          },
        },
      });
      await call('continuity.check');
      const pending = await call('story.begin_draft', {
        changeKey: 'resume-story',
        instruction: '仅更新主题',
      });
      await call('story.set_fields', {
        draftId: pending.draftId,
        themeDirection: '共同面对家庭责任。',
      });
      const rebound = gateway.issue(projectId, undefined, undefined, 'flat-session');
      rebound.beginTurn?.({ allowWrites: true });
      client = await connect(rebound);
      await call('skill.activate', { name: 'original-series-development' });
      await call('series.read_context');
      expect(
        (await call('story.read_draft', { draftId: pending.draftId })).content.themeDirection,
      ).toBe('共同面对家庭责任。');
      const stale = await call('story.begin_draft', {
        changeKey: 'stale-story',
        instruction: '另一份修改',
      });
      await call('story.set_fields', {
        draftId: stale.draftId,
        themeDirection: '不得覆盖新的版本。',
      });
      const savedStory = await call('story.commit_draft', { draftId: pending.draftId });
      expect(await call('story.commit_draft', { draftId: pending.draftId })).toEqual(savedStory);
      await call('continuity.check');
      const conflict = await client.callTool({
        name: 'story.commit_draft',
        arguments: { draftId: stale.draftId },
      });
      expect(conflict.isError).toBe(true);
      expect(JSON.parse(toolText(conflict)).code).toBe('CONFLICT');
      rebound.beginTurn?.({ allowWrites: true });
      await call('skill.activate', { name: 'episode-storyline' });
      await call('storyline.get_context');
      const line = await call('storyline.begin_draft', {
        changeKey: 'line-first',
        instruction: '创建第一集事件',
        episodeNumbers: [1],
      });
      await call('storyline.set_fields', {
        draftId: line.draftId,
        summary: '女儿发现旧底片，决定留下查明真相。',
      });
      const eventKeys = ['find-film', 'keep-film'];
      for (const [index, eventKey] of eventKeys.entries()) {
        await call('storyline.set_event', {
          draftId: line.draftId,
          eventKey,
          episodeNumber: 1,
          sequenceInEpisode: index + 1,
          title: index ? '决定查证' : '发现底片',
          eventType: index ? 'decision' : 'discovery',
          action: '女儿从暗房中取出底片，放在灯下查看。',
          objective: '确认母亲留下的线索。',
          outcome: '女儿保留底片，决定继续查证。',
          trigger: '照相馆即将拆除，旧底片被重新找到。',
          turn: '父亲拒绝回答底片的问题。',
          stakes: '拆迁将毁掉唯一的证据。',
          predecessorEventKeys: index ? [eventKeys[0]] : [],
          episodeEndHook: index ? '底片上还有一道划痕。' : null,
          knowledgeChangeAudienceLearns: ['女儿找到了旧底片。'],
        });
        await call('storyline.set_participant', {
          draftId: line.draftId,
          eventKey,
          characterKey: 'daughter',
          role: 'actor',
        });
        await call('storyline.set_state_change', {
          draftId: line.draftId,
          eventKey,
          kind: index ? 'decision' : 'information',
          before: null,
          after: '女儿决定继续查证底片。',
        });
      }
      const savedLine = await call('storyline.commit_draft', { draftId: line.draftId });
      expect(savedLine.formalSaved).toBe(true);
      expect(await call('storyline.commit_draft', { draftId: line.draftId })).toEqual(savedLine);
      rebound.beginTurn?.({ allowWrites: true });
      await call('skill.activate', { name: 'screenplay-writing' });
      const script = await call('screenplay.begin_draft', {
        changeKey: 'script-first',
        instruction: '创建第一集文学剧本',
        episodeNumber: 1,
      });
      const writingContext = script.writingContext;
      expect(Object.keys(writingContext)[0]).toBe('continuityReference');
      expect(writingContext.continuityReference.world).toEqual(story.world);
      expect(writingContext.continuityReference.ending).toBeNull();
      expect(writingContext.informationBoundary.allowedSources).toContain('story.world');
      expect(writingContext.episodeGate.hardRequirements).toContain(
        '不得提前使用后续集才首次揭示的事实、证据、道具、地点、能力或关系变化；本集仍须完成当前事件和具体后果。',
      );
      expect(await call('screenplay.get_context', { episodeNumber: 1 })).toEqual(writingContext);
      expect(await call('screenplay.get_context', { episodeNumber: 1 })).toEqual(writingContext);
      const draftId = script.draftId;
      await call('screenplay.set_scene', {
        draftId,
        sceneKey: 'darkroom',
        heading: '内景 · 暗房 · 日',
        summary: '女儿找到旧底片，决定继续查证。',
        interiorExterior: 'interior',
        location: '暗房',
        timeOfDay: '日',
        storylineEventKeys: eventKeys,
      });
      await call('screenplay.set_action', {
        draftId,
        sceneKey: 'darkroom',
        position: 1,
        text: '女儿推开暗房的门，从柜子中取出一卷底片，举到灯下。她用手指划过边缘，父亲退到门后。',
      });
      const incomplete = await client.callTool({
        name: 'screenplay.commit_draft',
        arguments: { draftId },
      });
      expect(incomplete.isError).toBe(true);
      await call('screenplay.get_context', { episodeNumber: 1 });
      const resumed = await call('screenplay.begin_draft', {
        changeKey: 'repair-after-failure',
        instruction: '修正刚才未保存的剧本',
        episodeNumber: 1,
      });
      expect(resumed).toMatchObject({ draftId, resumedExistingDraft: true });
      expect(resumed).not.toHaveProperty('writingContext');
      expect(resumed.elementPositions[0].currentText).toContain('父亲退到门后');
      await call('screenplay.set_dialogue', {
        draftId,
        sceneKey: 'darkroom',
        position: 2,
        characterKey: 'daughter',
        text: '你不说，我就自己查。',
        emotionalIntent: '克制愤怒',
        deliveryIntent: '明确决定',
        presentation: 'voice_over',
        targetDurationMilliseconds: 3000,
      });
      const savedScript = await call('screenplay.commit_draft', { draftId });
      expect(savedScript.formalSaved).toBe(true);
      const sceneDirectory = await call('screenplay.list_scenes', { episodeNumber: 1 });
      expect(sceneDirectory).toMatchObject({
        totalScenes: 1,
        nextOffset: null,
        scenes: [{ sceneNumber: 1, sceneKey: 'darkroom', heading: '内景 · 暗房 · 日' }],
      });
      expect(JSON.stringify(sceneDirectory)).not.toContain('你不说，我就自己查。');
      expect(
        (await call('screenplay.list_scenes', { episodeNumber: 1, offset: 10 })).scenes,
      ).toEqual([]);

      expect(savedScript.currentEpisode).not.toHaveProperty('editableContent');
      expect(JSON.stringify(savedScript)).not.toContain('你不说，我就自己查。');
      expect(await call('screenplay.commit_draft', { draftId })).toEqual(savedScript);
      const uncheckedSwitch = await client.callTool({
        name: 'screenplay.begin_draft',
        arguments: { episodeNumber: 2, changeKey: 'episode-2', instruction: '继续下一集' },
      });
      expect(uncheckedSwitch.isError).toBe(true);
      expect(JSON.parse(toolText(uncheckedSwitch)).code).toBe('SCREENPLAY_QUALITY_CHECK_REQUIRED');
      await call('screenplay.check_quality', { episodeNumber: 1 });
      const revision = await call('screenplay.begin_draft', {
        changeKey: 'script-revise',
        instruction: '仅改一句对白',
        episodeNumber: 1,
      });
      await call('screenplay.set_dialogue', {
        draftId: revision.draftId,
        sceneKey: 'darkroom',
        position: 2,
        text: '底片留下。我自己查。',
      });
      await call('screenplay.commit_draft', { draftId: revision.draftId });
      const document = (await call('screenplay.read_draft', { draftId: revision.draftId })).content;
      expect(document.scenes[0].elements[1]).toMatchObject({
        presentation: 'voice_over',
        targetDurationMilliseconds: 3000,
        text: '底片留下。我自己查。',
      });
      expect(document.scenes[0].elements[0].text).toContain('父亲退到门后');
      const checked = await call('screenplay.check_quality', { episodeNumber: 1 });
      expect(checked.currentEpisode).toMatchObject({
        version: 2,
        scenes: [{ sceneKey: 'darkroom', position: 1, elementCount: 2 }],
      });
      expect(checked.currentEpisode).not.toHaveProperty('editableContent');
      expect(checked.repairTargets[0]).not.toHaveProperty('elements');
      expect(checked.ledgers.length).toBeGreaterThan(0);
      for (const ledger of checked.ledgers) expect(ledger).not.toHaveProperty('evidence');
      expect(checked).toMatchObject({ episodeAccepted: false, performedDurationVerified: false });
      expect(checked).toMatchObject({ sourceReviewRequired: true, structuralAccepted: false });
      expect(checked.nextRequiredAction).toContain('先核对来源链');
      // A new request key with identical content is neither a new version nor a
      // reason to require another review before a genuine revision.
      for (let attempt = 0; attempt < 5; attempt++) {
        const duplicate = await call('screenplay.begin_draft', {
          changeKey: `unchanged-${attempt}`,
          instruction: '重复提交相同正文。',
          episodeNumber: 1,
        });
        const receipt = await call('screenplay.commit_draft', { draftId: duplicate.draftId });
        expect(receipt).toMatchObject({
          changed: false,
          currentEpisode: { version: 2 },
          nextRequiredAction: expect.stringContaining('重复相同正文不会完成返修'),
        });
        expect(await call('screenplay.commit_draft', { draftId: duplicate.draftId })).toEqual(
          receipt,
        );
      }
      // A successful revision is progress, not a failed retry. Continue beyond
      // the former five-save cap while requiring a check between versions.
      for (let version = 3; version <= 6; version++) {
        const continued = await call('screenplay.begin_draft', {
          changeKey: `revision-${version}`,
          instruction: '继续调整对白，保存后检查。',
          episodeNumber: 1,
        });
        await call('screenplay.set_dialogue', {
          draftId: continued.draftId,
          sceneKey: 'darkroom',
          position: 2,
          text:
            version === 6
              ? '底片留下。我自己查。'
              : `这卷底片由我保管。第${version}次查看也不会交给你。`,
        });
        expect(await call('screenplay.commit_draft', { draftId: continued.draftId })).toMatchObject(
          { formalSaved: true, currentEpisode: { version } },
        );
        await call('screenplay.check_quality', { episodeNumber: 1 });
      }
      const nextDraft = await call('screenplay.begin_draft', {
        changeKey: 'script-after-review',
        instruction: '根据审查结果继续修改',
        episodeNumber: 1,
      });
      const full = await call('screenplay.read_draft', { draftId: nextDraft.draftId });
      expect(full.content.scenes[0].elements[1]).toMatchObject({
        text: '底片留下。我自己查。',
        presentation: 'voice_over',
        targetDurationMilliseconds: 3000,
      });
      await call('screenplay.discard_draft', { draftId: nextDraft.draftId });
      const fresh = await call('screenplay.begin_draft', {
        changeKey: 'fresh-after-discard',
        instruction: '从正式版本重新修改',
        episodeNumber: 1,
      });
      expect(fresh.draftId).not.toBe(nextDraft.draftId);
      expect(fresh.elementPositions[1].currentText).toBe('底片留下。我自己查。');
      const other = gateway.issue(projectId, undefined, undefined, 'other-session');
      client = await connect(other);
      expect(
        (await client.callTool({ name: 'screenplay.read_draft', arguments: { draftId } })).isError,
      ).toBe(true);
      other.beginTurn?.({ allowWrites: true });
      await call('skill.activate', { name: 'scene-production' });
      expect(await call('production_design.get_context')).toMatchObject({
        document: null,
        versions: [],
      });
      const propInput = {
        changeKey: 'film-design',
        expectedVersionNumber: null,
        instruction: '建立底片道具设计',
        propName: '底片',
        description: '从柜中取出的照片底片',
        form: '一卷胶片',
        materials: ['半透明醋酸片基'],
        palette: ['褐色'],
        markings: ['边缘帧号'],
        scaleReference: '35毫米胶片',
        function: '照片原始底片',
        defaultCondition: '保存完好',
        immutableConstraints: ['保持边缘帧号'],
        unresolvedFacts: [],
      };
      const propSaved = await call('production_design.save_prop', propInput);
      expect(propSaved.document.current.versionNumber).toBe(1);
      expect(propSaved.nextExpectedVersionNumber).toBe(1);
      expect(await call('production_design.save_prop', propInput)).toMatchObject({
        replayed: true,
      });
      const propRevised = await call('production_design.save_prop', {
        ...propInput,
        changeKey: 'film-condition',
        expectedVersionNumber: '1',
        defaultCondition: '边缘有轻微折痕',
      });
      expect(propRevised.document.current.versionNumber).toBe(2);
      for (const invalidVersion of ['01', '1.0', '1e0', 'version 1', 'null']) {
        const invalid = await client.callTool({
          name: 'production_design.save_prop',
          arguments: { ...propInput, expectedVersionNumber: invalidVersion },
        });
        expect(invalid.isError).toBe(true);
      }
      const staleProp = await client.callTool({
        name: 'production_design.save_prop',
        arguments: {
          ...propInput,
          changeKey: 'stale-film',
          expectedVersionNumber: 1,
          defaultCondition: '全新',
        },
      });
      expect(staleProp.isError).toBe(true);
      expect(JSON.parse(toolText(staleProp))).toMatchObject({ code: 'CONFLICT', retryable: true });
      const latestDesign = await call('production_design.get_context');
      expect(latestDesign.document.current.versionNumber).toBe(2);
      const recovered = await call('production_design.save_prop', {
        ...propInput,
        changeKey: 'stale-film',
        expectedVersionNumber: latestDesign.document.current.versionNumber,
        defaultCondition: '全新',
      });
      expect(recovered.document.current.versionNumber).toBe(3);
      expect(recovered.document.current.content.props[0].defaultCondition).toBe('全新');
      const restored = await call('production_design.restore_version', {
        changeKey: 'restore-film',
        expectedVersionNumber: 3,
        sourceVersionNumber: 1,
        instruction: '恢复底片原设计',
      });
      expect(restored.document.current).toMatchObject({
        versionNumber: 4,
        content: propSaved.document.current.content,
      });
      const designContext = await call('production_design.get_context');
      expect(designContext.versions).toHaveLength(4);
      expect(designContext.document.current.versionId).toBe(restored.document.current.versionId);
      const location = await call('production_design.save_location', {
        changeKey: 'darkroom-location',
        expectedVersionNumber: 4,
        instruction: '建立暗房布局',
        locationName: full.content.scenes[0].location,
        description: '保存底片的暗房',
        architecture: '室内暗房',
        materials: ['木质柜门'],
        palette: ['灰色'],
        spatialLayout: '柜子靠墙，出口在另一侧。',
        entrances: ['暗房门'],
        sightlines: ['柜门可见'],
        lightingRules: '室内稳定光源',
        environmentRules: '室内无雨',
        immutableConstraints: ['柜门位置固定'],
        unresolvedFacts: [],
      });
      const sceneState = {
        changeKey: 'darkroom-prop-state',
        expectedVersionNumber: location.document.current.versionNumber,
        instruction: '记录本场道具状态',
        episodeNumber: 1,
        sceneKey: 'darkroom',
        lighting: '室内稳定光源',
        weather: '室内无雨',
        setDressingChanges: [],
        characterStates: [],
        unresolvedFacts: [],
        propStates: [
          {
            propName: '手表',
            entryPosition: '柜中',
            entryHolderCharacterKey: null,
            entryCondition: '完好',
            exitPosition: '柜中',
            exitHolderCharacterKey: null,
            exitCondition: '完好',
            changeEvidence: '本场未转移。',
          },
        ],
      };
      const missingProp = await client.callTool({
        name: 'production_design.save_scene_state',
        arguments: sceneState,
      });
      expect(missingProp.isError).toBe(true);
      expect(JSON.parse(toolText(missingProp))).toMatchObject({
        code: 'VALIDATION_ERROR',
        retryable: true,
        message: expect.stringContaining('手表'),
      });
      expect((await call('production_design.get_context')).document.current.versionId).toBe(
        location.document.current.versionId,
      );
      const repairedState = await call('production_design.save_scene_state', {
        ...sceneState,
        propStates: [{ ...sceneState.propStates[0], propName: '底片' }],
      });
      expect(repairedState.document.current.content.sceneStates[0].propStates[0].propName).toBe(
        '底片',
      );
    } finally {
      await Promise.all(clients.map((client) => client.close()));
      await gateway.close();
      await kernel.close();
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 30_000);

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
    expect(() => assertScreenplayRevisionRetryAvailable(3)).toThrowError(
      /screenplay\.write_scene/u,
    );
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
    expect(
      (await client.callTool({ name: 'submit_candidate', arguments: repaired })).isError,
    ).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(repaired);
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
    const encoded = await client.callTool({
      name: 'submit_scene_directing_candidate',
      arguments: {
        ...output,
        openQuestions: '[]',
        movementChanges: JSON.stringify(output.movementChanges),
      },
    });
    expect(encoded.isError).toBe(true);
    expect(JSON.stringify(encoded)).toContain('native JSON array');
    expect(JSON.stringify(encoded)).toContain('without enclosing quotes');
    expect(binding.readAgentOutput?.()).toBeUndefined();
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
    expect(accepted.isError).not.toBe(true);
    expect(binding.readAgentOutput?.()).toEqual(repaired);
    expect(mixed.boundaries[0]?.state).toBe('多余');
  });

  it('enforces each review shot’s actual evidence paths in the real MCP output tool', async () => {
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
      { shotIndex: 2, fieldPath: 'plan.performanceActions.0' },
      { shotIndex: 4, fieldPath: 'targetDurationFrames' },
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
    repaired.checks[0]!.evidence.push({ shotIndex: 3, fieldPath: 'plan.performanceActions.0' });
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
    expect(accepted.isError).not.toBe(true);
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

  it('serves the bound project characters through the official MCP transport', async () => {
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
        ...FLAT_DOCUMENT_TOOLS.map((tool) => tool.name),
        'characters.save_design',
        'characters.revise_design',
        'characters.write',
        'continuity.check',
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
        'media_generation.prepare_image_prompt',
        'media_generation.get_workspace',
        'media_generation.retry_job',
        'plot.get_plan',
        'production.prepare_directing_prerequisites',
        'project.get_overview',
        'project.list_sources',
        'screenplay.check_quality',
        'screenplay.get_context',
        'screenplay.list_scenes',
        'screenplay.revise_episode',
        'screenplay.save_episode',
        'series.read_context',
        'skill.activate',
        'tool.describe',
        'project.get_settings',
        'story.patch',
        'story.write',
        'world.save',
        'storyline.save_design',
        'storyline.revise_design',
        'storyline.get_context',
        'script.get_episode',
        'script.get_scene',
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
    const formalStoryPatch = catalog.tools.find((tool) => tool.name === 'story.patch');
    expect(formalStoryPatch?.description).toContain('正式世界设定只能写入 changes.world');
    expect(formalStoryPatch?.description).toContain('不得把世界设定塞进 changes.storyCore.premise');
    expect(formalStoryPatch?.description).toContain('timeAndPlace、worldPremise、governingRules');
    expect(formalStoryPatch?.inputSchema).toMatchObject({
      properties: {
        changes: {
          properties: {
            world: {
              description: expect.stringContaining('首次补建必须同时提交'),
              properties: {
                governingRules: { description: expect.any(String) },
                timeAndPlace: { description: expect.any(String) },
                worldPremise: { description: expect.any(String) },
              },
            },
          },
        },
      },
    });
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
    const characterDescription = catalog.tools.find(
      (tool) => tool.name === 'characters.save_design',
    )?.description;
    expect(characterDescription).toContain('character-refinement');
    expect(characterDescription).toContain('关系图谱');
    expect(characterDescription).toContain('不创建场景对白剧本');
    const characterRevisionDescription = catalog.tools.find(
      (tool) => tool.name === 'characters.revise_design',
    )?.description;
    expect(characterRevisionDescription).toContain('局部修改只提交');
    expect(characterRevisionDescription).toContain('addedCharacters');
    expect(characterRevisionDescription).toContain('addedRelationships');
    expect(characterRevisionDescription).toContain('characters.save_design');
    const storylineDescription = catalog.tools.find(
      (tool) => tool.name === 'storyline.save_design',
    )?.description;
    expect(storylineDescription).toContain('episode-storyline');
    expect(storylineDescription).toContain('因果链');
    expect(storylineDescription).toContain('sequenceInEpisode');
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
      catalog.tools.find((tool) => tool.name === 'storyline.revise_design')?.description,
    ).toContain('只读取和口头判断不算完成');
    expect(
      catalog.tools.find((tool) => tool.name === 'screenplay.get_context')?.description,
    ).toContain('revisionTargets');
    expect(
      catalog.tools.find((tool) => tool.name === 'screenplay.get_context')?.description,
    ).toContain('严禁把后续集的首次揭示');
    const screenplayDescription = catalog.tools.find(
      (tool) => tool.name === 'screenplay.save_episode',
    )?.description;
    expect(screenplayDescription).toContain('screenplay-writing');
    expect(screenplayDescription).toContain('自然可表演对白');
    expect(screenplayDescription).toContain('严禁提前写入后续集首次揭示');
    expect(screenplayDescription).toContain('保留正式上游锁定的故事事实与结局');
    expect(screenplayDescription).toContain('逐场填写独立的 objective、obstacle、turn、outcome');
    expect(screenplayDescription).toContain('不得混入景别、运镜、分镜或生成提示词');
    expect(screenplayDescription).toContain('不创建后台任务');
    expect(screenplayDescription).toContain('不创建下一集');
    const screenplayRevisionDescription = catalog.tools.find(
      (tool) => tool.name === 'screenplay.revise_episode',
    )?.description;
    expect(screenplayRevisionDescription).toContain('只修改已经存在');
    expect(screenplayRevisionDescription).toContain('elementId');
    expect(screenplayRevisionDescription).toContain('sceneKey、kind 与 currentText');
    expect(screenplayRevisionDescription).toContain('连续三次局部修改技术失败');
    expect(screenplayRevisionDescription).toContain('保留其他场景、元素、对白文字');
    const screenplayQualityDescription = catalog.tools.find(
      (tool) => tool.name === 'screenplay.check_quality',
    )?.description;
    expect(screenplayQualityDescription).toContain('repairTargets');
    expect(screenplayQualityDescription).toContain('P2 线索交由独立审稿核实');
    expect(screenplayQualityDescription).toContain('episodeAccepted=true');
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

    await client.callTool({ arguments: { name: 'continuity-audit' }, name: 'skill.activate' });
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

  it('resets each turn to skill activation and enforces the active skill whitelist', async () => {
    const request = kernelRequest();
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);
    const originalSeriesTools = [...NARRATIVE_SKILL_TOOL_GROUPS['original-series-development']];

    binding.beginTurn?.();
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual([
      'skill.activate',
      'tool.describe',
      'project.get_settings',
    ]);

    const blockedBeforeActivation = await client.callTool({
      arguments: {},
      name: 'story.save_design',
    });
    expect(blockedBeforeActivation.isError).toBe(true);
    expect(toolText(blockedBeforeActivation)).toContain('not found');

    const activated = await client.callTool({
      arguments: { name: 'original-series-development' },
      name: 'skill.activate',
    });
    expect(activated.isError).not.toBe(true);
    expect(activated.structuredContent).toMatchObject({
      activated: 'original-series-development',
      nextRequiredAction: 'read_context',
      status: '必须读取本轮最新正式数据；每个新用户回合都需要重新读取一次。',
      tools: originalSeriesTools,
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...originalSeriesTools,
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
    const outOfOrderContinuity = await client.callTool({
      arguments: {},
      name: 'continuity.check',
    });
    expect(outOfOrderContinuity.isError).toBe(true);
    expect(toolText(outOfOrderContinuity)).toContain('ORIGINAL_SERIES_STAGE_MISMATCH');
    const context = await client.callTool({ arguments: {}, name: 'series.read_context' });
    expect(Object.keys(context.structuredContent ?? {})[0]).toBe('revisionTargets');
    expect(context.structuredContent).toMatchObject({
      contentCounts: { characters: 0, episodes: 0, relationships: 0 },
      project: { projectId: PROJECT_ID },
      revisionTargets: {
        characterRelationships: null,
        characterVisual: null,
        characters: null,
        story: null,
      },
      nextRequiredAction: 'create_story',
      status: '当前没有正式故事；下一步必须保存完整故事，不得跳到人物或剧本。',
      story: null,
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...originalSeriesTools,
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
    const repeatedActivation = await client.callTool({
      arguments: { name: 'original-series-development' },
      name: 'skill.activate',
    });
    expect(repeatedActivation.structuredContent).toMatchObject({
      nextRequiredAction: 'create_story',
      tools: originalSeriesTools,
    });
    const attemptedMidTurnSwitch = await client.callTool({
      arguments: { name: 'continuity-audit' },
      name: 'skill.activate',
    });
    expect(attemptedMidTurnSwitch.structuredContent).toMatchObject({
      activated: 'original-series-development',
      nextRequiredAction: 'create_story',
      tools: originalSeriesTools,
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...originalSeriesTools,
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
    const story = storySaveArguments();
    const write = await saveFlatFixture(client, {
      arguments: {
        changeKey: story.changeKey,
        changeSummary: story.instruction,
        content: {
          completeStory: story.completeStory,
          logline: story.logline,
          storyCore: story.storyCore,
          themeDirection: story.themeDirection,
          title: story.title,
          world: {
            governingRules: ['每张底片只能显现一次被隐瞒的事实。'],
            timeAndPlace: '当代旧城区，一座三天后拆除的老照相馆。',
            worldPremise: '未冲洗的底片保留了失踪者当时看见的证据。',
          },
        },
        expectedCurrentVersionId: 'null',
      },
      name: 'story.write',
    });
    expect(write.isError, toolText(write)).not.toBe(true);
    expect(write.structuredContent).toMatchObject({ nextRequiredAction: 'save_cast' });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...originalSeriesTools,
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
    const writeRequest = request.mock.calls
      .map(([input]) => input)
      .find(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_STORY_OPERATION }
        > => input.operation === CREATIVE_DOCUMENT_WRITE_STORY_OPERATION,
      );
    expect(writeRequest?.payload.expectedCurrentVersionId).toBeNull();

    const characterInput = characterSaveArguments();
    const { changeKey, instruction, ...characterContent } = characterInput;
    const characterWrite = await saveFlatFixture(client, {
      arguments: {
        changeKey,
        changeSummary: instruction,
        content: characterContent,
        expectedCharacterVersionId: 'null',
        expectedRelationshipVersionId: 'null',
      },
      name: 'characters.write',
    });
    expect(characterWrite.isError, toolText(characterWrite)).not.toBe(true);
    expect(characterWrite.structuredContent).toMatchObject({
      nextRequiredAction: 'audit_continuity',
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...originalSeriesTools,
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
    const characterWriteRequest = request.mock.calls
      .map(([input]) => input)
      .find(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION }
        > => input.operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
      );
    expect(characterWriteRequest?.payload).toMatchObject({
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      skillName: 'original-series-development',
    });

    const continuity = await client.callTool({ arguments: {}, name: 'continuity.check' });
    expect(continuity.structuredContent).toMatchObject({
      issues: [{ code: 'STORY_DOCUMENT_MISSING' }],
      valid: false,
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...originalSeriesTools,
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );

    const blockedByStorySkill = await client.callTool({
      arguments: {},
      name: 'narrative.list_characters',
    });
    expect(blockedByStorySkill.isError).toBe(true);
    expect(toolText(blockedByStorySkill)).toContain('disabled');

    binding.beginTurn?.();
    binding.activateSkill?.('character-refinement');
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        ...FLAT_CHARACTER_TOOLS.map((tool) => tool.name),
        'characters.develop',
        'continuity.check',
        'series.read_context',
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );

    binding.beginTurn?.();
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual([
      'skill.activate',
      'tool.describe',
      'project.get_settings',
    ]);

    binding.activateSkill?.('character-visual-development');
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'character_visual.get_context',
        'character_visual.review_sources',
        'character_visual.restore_version',
        'character_visual.revise_prompt',
        'character_visual.prepare_prompt',
        'character_visual.develop',
        'character_visual.save_design',
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );

    binding.beginTurn?.();
    binding.activateSkill?.('media-generation');
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'director.get_workspace',
        'director.save_video_prompt',
        'director.prepare_shot_prompt',
        'director.confirm_shot',
        'director.generate_video',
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
        'media_generation.prepare_image_prompt',
        'media_generation.get_workspace',
        'media_generation.retry_job',
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );

    binding.beginTurn?.({ allowWrites: false });
    const readOnlyActivation = await client.callTool({
      arguments: { name: 'media-generation' },
      name: 'skill.activate',
    });
    expect(JSON.parse(toolText(readOnlyActivation))).toMatchObject({
      accessMode: 'read_only',
      writeUnavailableReason: expect.stringContaining('重复激活不会改变权限'),
      activated: 'media-generation',
      tools: [
        'director.get_workspace',
        'media_generation.list_image_workflows',
        'media_generation.get_workflows',
        'media_generation.analyze_workflow',
        'media_generation.list_artifacts',
        'media_generation.inspect_image',
        'media_generation.get_workspace',
      ],
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'director.get_workspace',
        'media_generation.list_image_workflows',
        'media_generation.get_workflows',
        'media_generation.analyze_workflow',
        'media_generation.list_artifacts',
        'media_generation.inspect_image',
        'media_generation.get_workspace',
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
    const blockedReadOnlyGeneration = await client.callTool({
      arguments: {
        candidateCount: 1,
        mediaType: 'image',
        negativePrompt: '不要文字',
        objectKind: 'character',
        positivePrompt: '人物正面全身图',
        presetVersionId: '11111111-1111-4111-8111-111111111111',
        purpose: '正面全身标准图',
        requestKey: 'read-only-turn-must-not-write',
        targetName: '林晚秋',
      },
      name: 'media_generation.create_job',
    });
    expect(blockedReadOnlyGeneration.isError).toBe(true);
    expect(toolText(blockedReadOnlyGeneration)).toContain('disabled');

    binding.activateSkill?.('character-visual-development');
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [
        'director.get_workspace',
        'media_generation.list_image_workflows',
        'media_generation.get_workflows',
        'media_generation.analyze_workflow',
        'media_generation.list_artifacts',
        'media_generation.inspect_image',
        'media_generation.get_workspace',
        'skill.activate',
        'tool.describe',
        'project.get_settings',
      ].toSorted(),
    );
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
    const originalSeriesTools = [
      ...NARRATIVE_SKILL_TOOL_GROUPS['original-series-development'],
      'skill.activate',
      'tool.describe',
    ];

    binding.beginTurn?.();
    await client.callTool({
      arguments: { name: 'original-series-development' },
      name: 'skill.activate',
    });
    const context = await client.callTool({ arguments: {}, name: 'series.read_context' });
    expect(context.structuredContent).toMatchObject({
      nextRequiredAction: 'save_world',
      status: '正式故事的世界设定为空；下一步必须先保存世界设定。',
      story: { documentId: CREATIVE_DOCUMENT_ID },
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [...originalSeriesTools, 'project.get_settings'].toSorted(),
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
    expect(saved.structuredContent).toMatchObject({
      nextRequiredAction: 'audit_continuity',
    });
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
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [...originalSeriesTools, 'project.get_settings'].toSorted(),
    );
    await client.callTool({ arguments: {}, name: 'continuity.check' });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [...originalSeriesTools, 'project.get_settings'].toSorted(),
    );

    const begun = await client.callTool({
      name: 'story.begin_draft',
      arguments: { changeKey: 'clean-formal-premise', instruction: '移除故事前提中的重复世界设定' },
    });
    const draftId = JSON.parse(toolText(begun)).draftId;
    const edited = await client.callTool({
      name: 'story.set_fields',
      arguments: { draftId, storyCorePremise: '林晚秋在地铁站关闭前追寻母亲留下的最后留言。' },
    });
    expect(edited.isError, toolText(edited)).not.toBe(true);
    const patched = await client.callTool({ name: 'story.commit_draft', arguments: { draftId } });
    expect(patched.isError, toolText(patched)).not.toBe(true);
    const latestPatchRequest = request.mock.calls
      .map(([input]) => input)
      .filter(
        (
          input,
        ): input is Extract<
          InternalKernelRequest,
          { readonly operation: typeof CREATIVE_DOCUMENT_PATCH_STORY_OPERATION }
        > => input.operation === CREATIVE_DOCUMENT_PATCH_STORY_OPERATION,
      )
      .at(-1);
    expect(latestPatchRequest?.payload.changes).toMatchObject({
      storyCore: { premise: '林晚秋在地铁站关闭前追寻母亲留下的最后留言。' },
    });
  });

  it('keeps a continued incomplete story turn on the missing-cast stage', async () => {
    const baseStory = existingStoryDocument();
    const existingStory: StoryCreativeDocument = {
      ...baseStory,
      current: {
        ...baseStory.current,
        content: {
          ...baseStory.current.content,
          world: {
            governingRules: ['潮间石路只在每日退潮窗口出现。'],
            timeAndPlace: '2003年夏末，福建南部沿海小镇与湾内小岛。',
            worldPremise: '新桥通车前夕，旧渡口和小学同时退出两人的生活。',
          },
        },
      },
    };
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      existingStory,
    );
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);
    const originalSeriesTools = [
      ...NARRATIVE_SKILL_TOOL_GROUPS['original-series-development'],
      'skill.activate',
      'tool.describe',
    ];

    binding.beginTurn?.();
    await client.callTool({
      arguments: { name: 'original-series-development' },
      name: 'skill.activate',
    });
    const context = await client.callTool({ arguments: {}, name: 'series.read_context' });
    expect(context.structuredContent).toMatchObject({
      nextRequiredAction: 'save_cast',
      status: expect.stringContaining('不要重新激活技能或重复读取'),
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [...originalSeriesTools, 'project.get_settings'].toSorted(),
    );

    const repeatedActivation = await client.callTool({
      arguments: { name: 'original-series-development' },
      name: 'skill.activate',
    });
    expect(repeatedActivation.structuredContent).toMatchObject({
      nextRequiredAction: 'save_cast',
      tools: originalSeriesTools.filter(
        (tool) => !['skill.activate', 'tool.describe'].includes(tool),
      ),
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [...originalSeriesTools, 'project.get_settings'].toSorted(),
    );

    const duplicateRead = await client.callTool({
      arguments: {},
      name: 'series.read_context',
    });
    expect(duplicateRead.isError).toBe(true);
    expect(toolText(duplicateRead)).toContain('ORIGINAL_SERIES_STAGE_MISMATCH');

    const characterInput = characterSaveArguments();
    const { changeKey, instruction, ...content } = characterInput;
    const savedCharacters = await saveFlatFixture(client, {
      arguments: {
        changeKey,
        changeSummary: instruction,
        content,
        expectedCharacterVersionId: 'null',
        expectedRelationshipVersionId: 'null',
      },
      name: 'characters.write',
    });
    expect(savedCharacters.isError, toolText(savedCharacters)).not.toBe(true);
    expect(savedCharacters.structuredContent).toMatchObject({
      nextRequiredAction: 'audit_continuity',
    });
    expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual(
      [...originalSeriesTools, 'project.get_settings'].toSorted(),
    );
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

  it.each(NARRATIVE_SKILL_NAMES)(
    'returns callable names and the live parameter contract for %s',
    async (skill) => {
      const request = kernelRequest('cloud-allowed');
      const gateway = await startGateway(request);
      const binding = gateway.issue(PROJECT_ID);
      binding.beginTurn?.();
      const client = await connect(binding);
      const activation = await client.callTool({
        name: 'skill.activate',
        arguments: { name: skill },
      });
      const result = JSON.parse(toolText(activation));
      const tools = (await client.listTools()).tools;
      expect(result.callableTools.length).toBeGreaterThan(0);
      for (const { name, callableName } of result.callableTools) {
        expect(callableName).toBe(narrativeCallableToolName(name));
        const listed = tools.find((tool) => tool.name === name);
        expect(listed).toBeDefined();
        const description = await client.callTool({
          name: 'tool.describe',
          arguments: { toolName: name },
        });
        expect(description.structuredContent).toMatchObject({
          available: true,
          name,
          callableName,
          inputSchema: listed!.inputSchema,
        });
        expect(JSON.parse(toolText(description)).inputSchema).toEqual(listed!.inputSchema);
      }
      expect(request).not.toHaveBeenCalled();
      binding.beginTurn?.({ allowWrites: false });
      const unavailable = await client.callTool({
        name: 'tool.describe',
        arguments: { toolName: 'characters.add_character' },
      });
      expect(unavailable.structuredContent).toMatchObject({ available: false, activeSkill: null });
      expect(unavailable.structuredContent).not.toHaveProperty('inputSchema');
      expect((await client.listTools()).tools.map((tool) => tool.name).toSorted()).toEqual([
        'project.get_settings',
        'skill.activate',
        'tool.describe',
      ]);
    },
  );

  it('allows consecutive successful flat writes and exposes no nested character arguments', async () => {
    const request = kernelRequest('cloud-allowed');
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    binding.beginTurn?.();
    const client = await connect(binding);
    await client.callTool({ name: 'skill.activate', arguments: { name: 'character-refinement' } });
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
    await client.callTool({ name: 'skill.activate', arguments: { name: 'character-refinement' } });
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
    await client.callTool({ name: 'skill.activate', arguments: { name: 'character-refinement' } });
    expect((await edit('daughter', 'next-turn')).isError).not.toBe(true);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('forwards raw character revisions to the formal Kernel command without reading or merging in Main', async () => {
    const request = kernelRequest('cloud-allowed');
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
      CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
    ]);
    const commit = request.mock.calls[0]![0];
    expect(commit.payload).toMatchObject({
      changes: {
        characters: [
          { characterKey: 'daughter', updates: { speechStyle: '只问事实，不替别人下结论。' } },
        ],
        episodeStates: [
          {
            characterKey: 'daughter',
            episodeNumber: 3,
            updates: { action: '先沉默，再只说“是我”。' },
          },
        ],
      },
      changeSummary: '只修改林遥的语言和第三集行动，其他人物和关系不变。',
      modelId: 'mimo-v2.5-pro',
      providerId: 'deepseek-official',
    });
    expect(commit.payload).not.toHaveProperty('content');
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

    await client.callTool({
      arguments: { name: 'character-refinement' },
      name: 'skill.activate',
    });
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
    await client.callTool({ name: 'skill.activate', arguments: { name: 'character-refinement' } });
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
    for (const name of [
      'series.read_context',
      'storyboard.get_scene',
      'directing.get_scene',
      'storyboard.get_shot_candidate',
      'storyboard.get_scene_task',
    ])
      expect(initialNames).not.toContain(name);
    const result = await call(client);
    const afterNames = (await client.listTools()).tools.map((t) => t.name);
    expect(afterNames).toContain('storyboard.get_shot_candidate');
    expect(afterNames).not.toContain('directing.get_scene');
    expect(afterNames).not.toContain('storyboard.get_scene_task');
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
        : '只改窗边到门口的走位描述，保留锚点。镜头时长不要固定为7秒。';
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

  it('revokes new calls immediately but drains an already started formal write before cancellation settles', async () => {
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      existingStoryDocument(),
    );
    const original = request.getMockImplementation()!;
    let unblock!: () => void;
    let entered!: () => void;
    const enteredWrite = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const blockedWrite = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    request.mockImplementation(async (input) => {
      if (input.operation === CREATIVE_DOCUMENT_PATCH_STORY_OPERATION) {
        entered();
        await blockedWrite;
      }
      return original(input);
    });
    const gateway = await startGateway(request);
    const binding = gateway.issue(PROJECT_ID);
    const client = await connect(binding);
    const begun = await client.callTool({
      name: 'story.begin_draft',
      arguments: { changeKey: 'cancel-save', instruction: '修改故事前提' },
    });
    const draftId = JSON.parse(toolText(begun)).draftId;
    await client.callTool({
      name: 'story.set_fields',
      arguments: { draftId, storyCorePremise: '林晚秋在末班车离开前寻找母亲的留言。' },
    });
    const saving = client.callTool({ name: 'story.commit_draft', arguments: { draftId } });
    await enteredWrite;
    let drained = false;
    const cancel = binding.cancel!().then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);
    const denied = await fetch(binding.url, { headers: { Authorization: binding.authorization } });
    expect(denied.status).toBe(401);
    unblock();
    expect((await saving).isError).not.toBe(true);
    await cancel;
    expect(drained).toBe(true);
  });

  it('loads screenplay prerequisites automatically without hiding missing formal documents', async () => {
    const { client, context, binding } = await prepareQualityTransport(async () => {
      throw new Error('Draft initialization must not start a review');
    });
    binding.beginTurn?.({ allowWrites: true });
    await client.callTool({ name: 'skill.activate', arguments: { name: 'screenplay-writing' } });
    context.story = null;
    const missing = await client.callTool({
      name: 'screenplay.begin_draft',
      arguments: { episodeNumber: 1, changeKey: 'missing-story', instruction: '写剧本' },
    });
    expect(missing.isError).toBe(true);
    expect(JSON.parse(toolText(missing)).code).toBe('SCREENPLAY_PREREQUISITES_REQUIRED');
    const drafts = await client.callTool({ name: 'screenplay.read_draft', arguments: {} });
    expect(JSON.parse(toolText(drafts)).drafts).toEqual([]);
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
      nextRequiredAction: 'screenplay.check_quality',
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
      await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(review).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['cancel', 'timeout'])(
    'propagates MCP %s to the isolated review and permits a fresh check',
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
      const { client } = await prepareQualityTransport(review);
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
      } else {
        finish({ accepted: true } as ScreenplayEditorialReview);
      }
      const fresh = await client.callTool({ name: 'screenplay.check_quality', arguments: {} });
      expect(fresh.isError, toolText(fresh)).not.toBe(true);
      expect(review).toHaveBeenCalledTimes(mode === 'cancel' ? 2 : 1);
    },
  );

  it('checks the current privacy policy before reading a previously created draft', async () => {
    const request = kernelRequest(
      'cloud-allowed',
      narrativeOverview,
      { panels: [], release: [], shots: [] },
      existingStoryDocument(),
    );
    const gateway = await startGateway(request);
    const client = await connect(gateway.issue(PROJECT_ID));
    const begun = await client.callTool({
      name: 'story.begin_draft',
      arguments: { changeKey: 'private-draft', instruction: '编辑私有草稿' },
    });
    const draftId = JSON.parse(toolText(begun)).draftId;
    await client.callTool({
      name: 'story.set_fields',
      arguments: { draftId, title: '不应外发的故事标题' },
    });
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (input) =>
      input.operation === PROJECT_OPEN_OPERATION
        ? {
            ok: true,
            operation: input.operation,
            protocolVersion: PROTOCOL_VERSION,
            requestId: input.requestId,
            result: projectDetails('local-only'),
          }
        : original(input),
    );
    const result = await client.callTool({ name: 'story.read_draft', arguments: { draftId } });
    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('PROJECT_DATA_CLOUD_RESTRICTED');
    expect(toolText(result)).not.toContain('不应外发的故事标题');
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
  await client.callTool({ name: 'skill.activate', arguments: { name: 'screenplay-writing' } });
  const loaded = await client.callTool({
    name: 'screenplay.get_context',
    arguments: { episodeNumber: 1 },
  });
  expect(loaded.isError, toolText(loaded)).not.toBe(true);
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

function fixtureFields(value: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const name = prefix ? prefix + key[0]!.toUpperCase() + key.slice(1) : key;
      if (Array.isArray(item) && item.some((value) => value !== null && typeof value === 'object'))
        return [];
      if (item !== null && typeof item === 'object' && !Array.isArray(item))
        return Object.entries(fixtureFields(item as Record<string, unknown>, name));
      return [[name, item]];
    }),
  );
}
async function saveFlatFixture(
  client: Client,
  request: { name: string; arguments: Record<string, unknown> },
) {
  const domain = request.name === 'story.write' ? 'story' : 'cast';
  const begin = await client.callTool({
    name: `${domain}.begin_draft`,
    arguments: {
      changeKey: request.arguments.changeKey,
      instruction: request.arguments.changeSummary,
    },
  });
  expect(begin.isError, toolText(begin)).not.toBe(true);
  const draftId = JSON.parse(toolText(begin)).draftId;
  const put = async (name: string, fields: Record<string, unknown>) => {
    const result = await client.callTool({
      name: `${domain}.${name}`,
      arguments: { draftId, ...fields },
    });
    expect(result.isError, toolText(result)).not.toBe(true);
  };
  if (domain === 'story') {
    const content = storyDocumentContentSchema.parse(request.arguments.content);
    await put('set_fields', fixtureFields(content));
    for (const episode of content.completeStory.episodes) await put('set_episode', episode);
    for (const season of content.completeStory.seasons ?? []) await put('set_season', season);
    for (const [index, cause] of content.completeStory.causalSpine.causalChain.entries())
      await put('set_cause', { position: index + 1, ...cause });
    for (const [index, payoff] of content.completeStory.causalSpine.setupPayoffs.entries())
      await put('set_payoff', { position: index + 1, ...payoff });
  } else {
    const content = mainAgentCharacterDesignContentSchema.parse(request.arguments.content);
    await put('set_fields', { summary: content.summary });
    for (const character of content.characters) {
      await put('set_character', fixtureFields(character));
      for (const state of character.episodeStates)
        await put('set_state', { characterKey: character.characterKey, ...state });
    }
    for (const relationship of content.relationships) {
      await put('set_relationship', fixtureFields(relationship));
      for (const change of relationship.changes)
        await put('set_change', { relationshipKey: relationship.relationshipKey, ...change });
    }
  }
  const result = await client.callTool({ name: `${domain}.commit_draft`, arguments: { draftId } });
  expect(result.isError, toolText(result)).not.toBe(true);
  return result;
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
