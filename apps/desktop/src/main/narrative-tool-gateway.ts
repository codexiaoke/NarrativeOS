import { boundedReview } from './bounded-review';
import {
  developCharacterVisualSchema,
  type ProjectInternalCharacterVisualService,
} from './project-internal-character-visual-service';
import {
  developProductionDesignSchema,
  type ProjectInternalProductionDesignService,
} from './project-internal-production-design-service';
import {
  prepareImagePromptSchema,
  type ProjectImagePromptService,
} from './project-image-prompt-service';
import {
  prepareDirectorPromptSchema,
  type ProjectInternalDirectorService,
} from './project-internal-director-service';
import {
  type ProjectInternalWritingService,
  developStorySchema,
  developCharactersSchema,
  developStorylineSchema,
  developScreenplaySchema,
  writingSourceFingerprint,
} from './project-internal-writing-service';
import { runInternalScreenplayWorkflow } from './internal-screenplay-workflow';
import type { InternalCreationTask } from './internal-creation-task';
import { normalizeAgentOutputNullCarriers } from './agent-output-null-carriers';
import { normalizeAgentOutputNumericEnums } from './agent-output-numeric-enums';
import { registerDirectorWorkbenchTools } from './director-workbench-tools';
import {
  prepareCharacterPromptSchema,
  type CharacterPromptTask,
} from './character-prompt-preparation';
import { registerProjectImageTools } from './project-image-tools';
import type { ComfyUiWorkflowValidator } from './workflow-validation';
import { createSourceReviewSummary } from './project-main-agent-source-review';
import { formatToolValidationIssues } from './tool-validation-errors';
import {
  AgentOutputFieldRepair,
  supportsOutputFieldRepair,
  outputFieldRepairParameters,
  OUTPUT_FIELD_REPAIR_TOOL,
} from './agent-output-field-repair';
import {
  describeAgentOutputContainsError,
  describeAgentOutputEnumError,
  selectAgentOutputErrors,
} from './agent-output-validation';
import { productionCreatorInstruction } from './production-creator-instruction';
import {
  ProjectProductionDesignToolService,
  productionLocationArgumentsSchema,
  productionPropArgumentsSchema,
  productionSceneStateArgumentsSchema,
  productionDesignRestoreArgumentsSchema,
} from './project-production-design-tool-service';
import {
  flatProjectArgumentsSchema,
  assembleFlatProjectCreate,
  assembleFlatProjectUpdate,
} from './flat-project-tools';
import {
  projectGetSettingsResponseSchema,
  projectUpdateSettingsResponseSchema,
  createProjectGetSettingsRequest,
  createProjectOpenRequest,
  projectOpenResponseSchema,
  createProjectUpdateSettingsRequest,
  type ProjectSettings,
  type ProjectUpdateSettingsRequest,
} from '@narrativeos/contracts';
import {
  deliveryClassificationSelectionSchema,
  DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
  createProjectCreateRequest,
  projectCreateResponseSchema,
  projectSummarySchema,
} from '@narrativeos/contracts';
import {
  runtimeTaskRecordSchema,
  runtimeTaskDomainSchema,
  runtimeTaskPlanningSchema,
  runtimeToolDomain,
  type RuntimeTaskRecord,
  type RuntimeTaskDomain,
  type RuntimeCreatedProject,
} from '@narrativeos/runtime-contracts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { ScreenplayEditorialReview } from './screenplay-editorial-review';
import { keepMcpToolStreamAlive } from './mcp-stream-keepalive';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { McpServer, type RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { Server as McpProtocolServer } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  mainAgentCharacterDesignContentSchema,
  storyDocumentContentSchema,
  mainAgentStorylineDesignContentSchema,
  mainAgentScreenplayEpisodeDraftSchema,
  createCreativeDocumentWriteStorylineRequest,
  creativeDocumentWriteStorylineResponseSchema,
  storylineProposalSchema,
  worldBuildingProposalSchema,
  type MainAgentCharacterDesignContent,
  type MainAgentScreenplayEpisodeDraft,
  type MainAgentStorylineDesignContent,
  type SeriesCreativeDocumentContext,
  type StoryCreativeDocument,
  type StoryKnowledgeSnapshot,
  type StoryAgentProvider,
  type TextModelSettings,
} from '@narrativeos/contracts';
import {
  sceneDirectingSemanticOutputSchema,
  type AgentRuntimeExecuteRequest,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import {
  NARRATIVE_SKILL_NAMES,
  NARRATIVE_WRITE_TOOL_NAMES,
  NARRATIVE_DRAFT_MUTATION_TOOL_NAMES,
  narrativeSkillToolNames,
  narrativeCallableToolName,
  type NarrativeSkillName,
} from '@narrativeos/runtime-dsh';
import { type ErrorObject, type ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import { z } from 'zod';

import { FLAT_CHARACTER_TOOLS } from './flat-character-tools';
import {
  FLAT_DOCUMENT_TOOLS,
  DocumentDraftStore,
  draftPositions,
  draftReceipt,
  editDocumentDraft,
  validateDocumentDraft,
} from './flat-document-drafts';
import { ProjectAgentQueryService, ProjectAgentToolError } from './project-agent-query-service';
import {
  ProjectCreativeDocumentToolService,
  charactersWriteArgumentsSchema,
  storyPatchArgumentsSchema,
  storyWriteArgumentsSchema,
  worldSaveArgumentsSchema,
} from './project-creative-document-tool-service';
import {
  characterReviseDesignArgumentsSchema,
  characterSaveDesignArgumentsSchema,
  normalizeCharacterDesignContent,
} from './project-main-agent-character-tool-service';
import {
  characterVisualReviewSourcesArgumentsSchema,
  characterVisualRestoreVersionArgumentsSchema,
  characterVisualRevisePromptArgumentsSchema,
  characterVisualSaveArgumentsSchema,
  ProjectMainAgentCharacterVisualToolService,
} from './project-main-agent-character-visual-tool-service';
import {
  createStorylineContextView,
  ProjectMainAgentStorylineToolService,
  storylineGetContextArgumentsSchema,
  storylineReviseDesignArgumentsSchema,
  storylineSaveDesignArgumentsSchema,
} from './project-main-agent-storyline-tool-service';
import {
  screenplayReviseEpisodeArgumentsSchema,
  ProjectMainAgentScreenplayToolService,
  screenplaySaveEpisodeArgumentsSchema,
} from './project-main-agent-screenplay-tool-service';
import {
  createEditableCreativeScreenplayEpisode,
  summarizeEditableScreenplayEpisode,
  type ScreenplayRevisionTargets,
} from './project-main-agent-screenplay-context';
import { ProjectDirectingToolService } from './project-directing-tool-service';
import type { MediaGenerationJobExecutor } from './media-generation-executor';
import {
  mediaGenerationAdoptCandidateArgumentsSchema,
  mediaGenerationCreateJobArgumentsSchema,
  mediaGenerationGetWorkspaceArgumentsSchema,
  mediaGenerationJobActionArgumentsSchema,
  ProjectMediaGenerationToolService,
} from './project-media-generation-tool-service';
import { ProjectProductionPreparationService } from './project-production-preparation-service';
import {
  ProjectStoryKnowledgeToolService,
  storyKnowledgeGetArgumentsSchema,
  storyKnowledgePatchArgumentsSchema,
} from './project-story-knowledge-tool-service';

const LOOPBACK_HOST = '127.0.0.1';
const MCP_PATH = '/mcp';
const CAPABILITY_LIFETIME_MILLISECONDS = 24 * 60 * 60 * 1_000;
const MAX_SEARCH_RESULTS = 50;
const MAX_SOURCE_RESULTS = 50;
const MAX_SCREENPLAY_KNOWLEDGE_FACTS = 500;
const MAX_SCREENPLAY_KNOWLEDGE_EVENTS = 300;
const MAX_SCREENPLAY_KNOWLEDGE_NODES = 300;
const MAX_SCREENPLAY_KNOWLEDGE_RELATIONSHIPS = 300;
const agentOutputAjv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });

const searchKindSchema = z.enum([
  'character',
  'concept',
  'event',
  'location',
  'organization',
  'prop',
  'world_rule',
]);
const narrativeSearchArgumentsSchema = z.object({
  kinds: z.array(searchKindSchema).max(7).optional(),
  limit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).default(20),
  query: z.string().trim().min(1).max(120),
});
const narrativeGetEntityArgumentsSchema = z.object({ entityId: z.uuid() });
const plotGetPlanArgumentsSchema = z.object({
  episodeNumber: z.number().int().min(1).max(1_000).optional(),
});
const scriptGetEpisodeArgumentsSchema = z.object({
  episodeNumber: z.number().int().min(1).max(1_000),
});
const scriptGetSceneArgumentsSchema = z.object({ sceneId: z.uuid() });
const directingSceneArgumentsSchema = z.object({
  episodeNumber: z.number().int().min(1).max(1_000).optional(),
  sceneNumber: z.number().int().min(1).max(10_000),
});
const directingStartSceneArgumentsSchema = directingSceneArgumentsSchema.extend({
  instruction: z
    .string()
    .trim()
    .min(1)
    .max(4_000)
    .describe(
      '传达本次用户目标、保留约束和有来源的审读发现。子 Agent 会读取正式正文及当前方案；不要在委派中另写整套逐镜方案、猜空间下标或指定没有依据的动作秒数。',
    ),
});
// Candidate creation uses the same host-owned instruction boundary as directing.
const sceneCandidateStartArgumentsSchema = directingStartSceneArgumentsSchema.extend({
  instruction: directingStartSceneArgumentsSchema.shape.instruction
    .optional()
    .describe(
      '省略：宿主传入本次用户原话和续作授权，内部读取正式资料。仅旧会话无宿主任务时填写原始要求，不重写或扩写。',
    ),
});
const directingScopeArgument = z
  .enum(['auto', 'full', 'staging_descriptions'])
  .describe(
    '导演修改范围：仅纠正现有走位文字且保留锚点、人物、动作引用与覆盖设计时必须选 staging_descriptions；新建或明确允许重做导演结构选 full；无需导演修改或继续旧任务选 auto。full 是范围上限，不强迫子 Agent 重建；用户只要求局部返修时仍必须保留其他正式设计与引用。局部模式不允许升级成整套重建。',
  );
const storyboardAutonomousRemakeSceneArgumentsSchema = directingStartSceneArgumentsSchema.extend({
  instruction: directingStartSceneArgumentsSchema.shape.instruction
    .optional()
    .describe(
      '通常省略：宿主直接注入用户原话，不需要改写委派正文。仅兼容旧会话无宿主任务记录时使用。',
    ),
  directingScope: directingScopeArgument.default('auto'),
  restartFrom: z
    .enum(['continue', 'directing', 'shots', 'storyboard_panels'])
    .describe(
      'continue：首次完成或接续原有未完成任务，复用有效成果，不会修改已完成方案。新返修按最上游修改选择：包含走位/场面调度/导演描述修改选 directing（即使还要改镜头）；仅镜头内容/数量/摄影/时长修改选 shots；仅文字关键画面选 storyboard_panels。所选阶段会接续更新下游。',
    )
    .default('continue'),
});
const directingReviewSceneArgumentsSchema = directingSceneArgumentsSchema.extend({
  decision: z.enum(['adopt', 'reject']),
});
const productionPrepareDirectingArgumentsSchema = z.object({
  confirmed: z.literal(true),
});
const storyboardGetSceneArgumentsSchema = z.object({
  episodeNumber: z.number().int().min(1).max(1_000).optional(),
  sceneNumber: z.number().int().min(1).max(10_000),
});
const projectListSourcesArgumentsSchema = z.object({
  limit: z.number().int().min(1).max(MAX_SOURCE_RESULTS).default(20),
  state: z.enum(['active', 'all', 'trashed']).default('active'),
});
const narrativeSkillActivationArgumentsSchema = z.object({
  name: z.enum(NARRATIVE_SKILL_NAMES),
});

interface ProjectCapability {
  readonly characterVisualReviewState: { context: SeriesCreativeDocumentContext | undefined };
  readonly abort: AbortController;
  readonly editorialReviews: Map<string, ScreenplayEditorialReview>;
  readonly sceneTaskDispatches: Set<string>;
  readonly sceneCandidateDispatches: Map<string, string>;
  readonly pendingEditorialReviews: Map<string, Promise<ScreenplayEditorialReview>>;
  readonly requestControllers: Map<string | number, AbortController>;
  revoked: boolean;
  readonly inFlight: Set<Promise<unknown>>;
  task: RuntimeTaskRecord | undefined;
  readonly loadedToolDomains: Set<RuntimeTaskDomain>;
  readonly detailedToolDomains: Set<RuntimeTaskDomain>;
  readonly creationToolsEnabled: boolean;
  readonly drafts: DocumentDraftStore;
  readonly draftSessionId: string;
  activeSkill: NarrativeSkillName | null | undefined;
  allowWrites: boolean;
  allowProjectCreation: boolean;
  allowProjectUpdate: boolean;
  settingsContext: ProjectSettings | undefined;
  readonly settingsCommands: Map<string, ProjectUpdateSettingsRequest['payload']>;
  readonly onProjectUpdated: ((project: RuntimeCreatedProject) => void) | undefined;
  readonly creationKey: string;
  readonly onProjectCreated: ((project: RuntimeCreatedProject) => void) | undefined;
  notifiedProjectId: string | undefined;
  readonly characterSaveFailures: Map<string, number>;
  readonly expiresAt: number;
  readonly kind: 'project';
  readonly modelSelection: RuntimeModelSelection;
  projectId: string | null;
  screenplayContext: {
    readonly editableContent: MainAgentScreenplayEpisodeDraft | null;
    readonly episodeNumber: number;
    readonly expectedCurrentVersionId: string | null;
    readonly revisionTargets: ScreenplayRevisionTargets;
  } | null;
  screenplayQualityCheckRequired: boolean;
  screenplaySourceBlocked: Set<number>;
  screenplayRepairStopped: Set<number>;
  screenplayRevisionFailures: number;
  screenplayDrafts: Map<number, string>;
  seriesCastMissing: boolean | null;
  seriesContinuityCheckRequired: boolean;
  seriesContextRead: boolean;
  seriesStoryExists: boolean | null;
  seriesWorldMissing: boolean | null;
  storylineContextRead: boolean;
  storylineSaveAttempts: number;
  readonly toolScopeRefreshers: Set<() => void>;
}

const MAX_SCREENPLAY_REVISION_FAILURES = 3;

interface ProjectMcpServerSession {
  disposeToolScope(): void;
  readonly pendingOperations: Set<Promise<unknown>>;
  readonly server: McpServer;
}

interface AgentOutputCapability {
  readonly fieldRepair: AgentOutputFieldRepair | undefined;
  readonly capture: {
    output: Readonly<Record<string, unknown>> | undefined;
    submitted: boolean;
  };
  readonly expiresAt: number;
  readonly kind: 'agent-output';
  readonly outputTool: AgentRuntimeExecuteRequest['payload']['outputTool'];
  readonly semanticOutputSchema: z.ZodType | undefined;
  readonly validateOutput: ValidateFunction<Readonly<Record<string, unknown>>>;
}

type ToolCapability = AgentOutputCapability | ProjectCapability;

export interface ProjectToolBinding {
  readonly authorization: string;
  readonly expiresAt: number;
  readonly url: string;
  activateSkill?(name: NarrativeSkillName): void;
  setTask?(task: RuntimeTaskRecord): void;
  cancel?(): Promise<void>;
  beginTurn?(access?: {
    readonly allowWrites: boolean;
    readonly allowProjectCreation?: boolean;
    readonly allowProjectUpdate?: boolean;
  }): void;
  release(): void;
}

export interface ProjectAgentToolBinding extends ProjectToolBinding {
  readonly readAgentOutput: () => Readonly<Record<string, unknown>> | undefined;
}

export interface ProjectToolBindingProvider {
  issue(
    projectId: string | null,
    selection?: RuntimeModelSelection,
    creation?: {
      readonly idempotencyKey: string;
      readonly onProjectCreated: (project: RuntimeCreatedProject) => void;
      readonly onProjectUpdated?: (project: RuntimeCreatedProject) => void;
    },
    ownerSessionId?: string,
  ): ProjectToolBinding;
  issueAgent(
    outputTool: AgentRuntimeExecuteRequest['payload']['outputTool'],
  ): ProjectAgentToolBinding;
}

export interface ProjectModelConfigurationProvider {
  get(): Promise<TextModelSettings>;
}

export interface NarrativeToolGatewayDependencies {
  readonly internalWriting?: ProjectInternalWritingService;
  readonly internalDirector?: ProjectInternalDirectorService;
  readonly internalProductionDesign?: ProjectInternalProductionDesignService;
  readonly internalCharacterVisual?: ProjectInternalCharacterVisualService;
  readonly internalImagePrompt?: ProjectImagePromptService;
  readonly prepareCharacterPrompt?: (
    task: Omit<CharacterPromptTask, 'modelConfigurationKey'>,
  ) => Promise<Record<string, unknown>>;
  readonly validateWorkflow?: ComfyUiWorkflowValidator;
  readonly mediaGenerationExecutor?: MediaGenerationJobExecutor;
  readonly draftRoot?: string;
  readonly reviewScreenplay?: (input: {
    readonly context: SeriesCreativeDocumentContext;
    readonly request: string;
    readonly episodeNumber: number;
    readonly selection: RuntimeModelSelection;
    readonly signal: AbortSignal;
  }) => Promise<ScreenplayEditorialReview>;
}

/**
 * Routes project-scoped DSH Query Tools to the Production Kernel.
 * The server is loopback-only. Project scope comes from the session or a successful Kernel
 * creation; model arguments cannot choose a project ID.
 */
export class NarrativeToolGateway implements ProjectToolBindingProvider {
  readonly #internalWriting: ProjectInternalWritingService | undefined;
  readonly #internalDirector: ProjectInternalDirectorService | undefined;
  readonly #internalProductionDesign: ProjectInternalProductionDesignService | undefined;
  readonly #internalCharacterVisual: ProjectInternalCharacterVisualService | undefined;
  readonly #internalImagePrompt: ProjectImagePromptService | undefined;
  readonly #prepareCharacterPrompt: NarrativeToolGatewayDependencies['prepareCharacterPrompt'];
  readonly #validateWorkflow: ComfyUiWorkflowValidator | undefined;
  readonly #reviewScreenplay: NarrativeToolGatewayDependencies['reviewScreenplay'];
  readonly #draftStores = new Map<string, DocumentDraftStore>();
  readonly #capabilities = new Map<string, ToolCapability>();
  readonly #kernel: KernelClient;
  readonly #logger: Logger;
  readonly #mediaGenerationExecutor: MediaGenerationJobExecutor | undefined;
  readonly #modelConfigurationProvider: ProjectModelConfigurationProvider | undefined;
  readonly #draftRoot: string | undefined;
  #server: Server | undefined;
  #url: string | undefined;

  public constructor(
    kernel: KernelClient,
    logger: Logger,
    modelConfigurationProvider?: ProjectModelConfigurationProvider,
    dependencies: NarrativeToolGatewayDependencies = {},
  ) {
    this.#internalWriting = dependencies.internalWriting;
    this.#internalDirector = dependencies.internalDirector;
    this.#internalProductionDesign = dependencies.internalProductionDesign;
    this.#internalCharacterVisual = dependencies.internalCharacterVisual;
    this.#internalImagePrompt = dependencies.internalImagePrompt;
    this.#validateWorkflow = dependencies.validateWorkflow;
    this.#prepareCharacterPrompt = dependencies.prepareCharacterPrompt;
    this.#kernel = kernel;
    this.#logger = logger;
    this.#mediaGenerationExecutor = dependencies.mediaGenerationExecutor;
    this.#draftRoot = dependencies.draftRoot;
    this.#reviewScreenplay = dependencies.reviewScreenplay;
    this.#modelConfigurationProvider = modelConfigurationProvider;
  }

  public async start(): Promise<void> {
    if (this.#server !== undefined) return;
    const server = createServer((request, response) => {
      void this.#handleRequest(request, response).catch(() => {
        if (!response.headersSent) {
          response.writeHead(500, { 'Content-Type': 'application/json' });
        }
        response.end(JSON.stringify({ error: 'TOOL_GATEWAY_FAILED' }));
      });
    });
    let rejectListening: ((reason?: unknown) => void) | undefined;
    const listening = new Promise<void>((resolve, reject) => {
      rejectListening = reject;
      server.once('error', reject);
      server.listen(0, LOOPBACK_HOST, resolve);
    });
    await listening;
    if (rejectListening !== undefined) server.off('error', rejectListening);
    const address = server.address();
    if (address === null || typeof address === 'string') {
      server.close();
      throw new Error('Narrative Tool Gateway did not receive a loopback TCP address.');
    }
    this.#server = server;
    this.#url = `http://${LOOPBACK_HOST}:${String(address.port)}${MCP_PATH}`;
    this.#logger.info('narrative-tool-gateway.started');
  }

  public issue(
    projectId: string | null,
    selection: RuntimeModelSelection = {
      modelId: 'deepseek-v4-flash',
      provider: 'deepseek-official',
      reasoningEffort: 'high',
    },
    creation?: {
      readonly idempotencyKey: string;
      readonly onProjectCreated: (project: RuntimeCreatedProject) => void;
      readonly onProjectUpdated?: (project: RuntimeCreatedProject) => void;
    },
    ownerSessionId?: string,
  ): ProjectToolBinding {
    const draftSessionId = ownerSessionId ?? randomUUID();
    const draftOwner = `${draftSessionId}:${projectId ?? 'unbound'}`;
    const drafts =
      this.#draftStores.get(draftOwner) ??
      new DocumentDraftStore(this.#draftFile(draftSessionId, projectId));
    this.#draftStores.set(draftOwner, drafts);
    const capability: ProjectCapability = {
      characterVisualReviewState: { context: undefined },
      abort: new AbortController(),
      editorialReviews: new Map(),
      sceneTaskDispatches: new Set(),
      sceneCandidateDispatches: new Map(),
      pendingEditorialReviews: new Map(),
      requestControllers: new Map(),
      revoked: false,
      inFlight: new Set(),
      task: undefined,
      loadedToolDomains: new Set(),
      detailedToolDomains: new Set(),
      creationToolsEnabled: Boolean(
        this.#internalWriting ||
        this.#internalDirector ||
        this.#internalImagePrompt ||
        this.#internalProductionDesign ||
        this.#internalCharacterVisual,
      ),
      drafts,
      draftSessionId,
      activeSkill: undefined,
      allowProjectCreation: false,
      allowProjectUpdate: false,
      settingsContext: undefined,
      settingsCommands: new Map(),
      onProjectUpdated: creation?.onProjectUpdated,
      creationKey: creation?.idempotencyKey ?? randomUUID(),
      onProjectCreated: creation?.onProjectCreated,
      notifiedProjectId: undefined,
      allowWrites: true,
      characterSaveFailures: new Map(),
      expiresAt: Date.now() + CAPABILITY_LIFETIME_MILLISECONDS,
      kind: 'project',
      modelSelection: selection,
      projectId,
      screenplayContext: null,
      screenplayQualityCheckRequired: false,
      screenplaySourceBlocked: new Set(),
      screenplayRepairStopped: new Set(),
      screenplayRevisionFailures: 0,
      screenplayDrafts: new Map(),
      seriesCastMissing: null,
      seriesContinuityCheckRequired: false,
      seriesContextRead: false,
      seriesStoryExists: null,
      seriesWorldMissing: null,
      storylineContextRead: false,
      storylineSaveAttempts: 0,
      toolScopeRefreshers: new Set(),
    };
    const binding = this.#issueCapability(capability);
    return {
      ...binding,
      activateSkill: (name) => activateProjectSkill(capability, name),
      setTask: (task) => {
        const validated = runtimeTaskRecordSchema.parse(task);
        if (
          validated.projectId !== capability.projectId ||
          validated.sessionId !== capability.draftSessionId
        )
          throw new Error('Task scope does not belong to this project session.');
        capability.task = validated;
        capability.loadedToolDomains.clear();
        capability.detailedToolDomains.clear();
        capability.screenplaySourceBlocked.clear();
        capability.screenplayRepairStopped.clear();
        if (validated.intent.deliverable !== 'answer')
          capability.loadedToolDomains.add(validated.intent.deliverable);
        capability.allowWrites = validated.intent.mode !== 'answer';
        capability.allowProjectCreation = validated.intent.mode === 'create_project';
        capability.allowProjectUpdate =
          validated.intent.mode === 'edit' && validated.intent.writeDomains.includes('project');
        for (const refresh of capability.toolScopeRefreshers) refresh();
      },
      beginTurn: (access) => {
        capability.task = undefined;
        capability.sceneTaskDispatches.clear();
        capability.sceneCandidateDispatches.clear();
        capability.loadedToolDomains.clear();
        capability.detailedToolDomains.clear();
        capability.screenplaySourceBlocked.clear();
        capability.screenplayRepairStopped.clear();
        capability.activeSkill = null;
        capability.allowWrites = access?.allowWrites ?? true;
        capability.allowProjectCreation = access?.allowProjectCreation ?? false;
        capability.allowProjectUpdate = access?.allowProjectUpdate ?? false;
        capability.settingsContext = undefined;
        capability.characterVisualReviewState.context = undefined;
        capability.settingsCommands.clear();
        capability.characterSaveFailures.clear();
        capability.screenplayContext = null;
        capability.screenplayQualityCheckRequired = false;
        capability.screenplayRevisionFailures = 0;
        capability.screenplayDrafts.clear();
        capability.seriesCastMissing = null;
        capability.seriesContinuityCheckRequired = false;
        capability.seriesContextRead = false;
        capability.seriesStoryExists = null;
        capability.seriesWorldMissing = null;
        capability.storylineContextRead = false;
        capability.storylineSaveAttempts = 0;
        for (const refresh of capability.toolScopeRefreshers) refresh();
      },
    };
  }

  public issueAgent(
    outputTool: AgentRuntimeExecuteRequest['payload']['outputTool'],
  ): ProjectAgentToolBinding {
    const capture: AgentOutputCapability['capture'] = {
      output: undefined,
      submitted: false,
    };
    const binding = this.#issueCapability({
      capture,
      fieldRepair: supportsOutputFieldRepair(outputTool.parameters)
        ? new AgentOutputFieldRepair()
        : undefined,
      expiresAt: Date.now() + CAPABILITY_LIFETIME_MILLISECONDS,
      kind: 'agent-output',
      outputTool,
      semanticOutputSchema: semanticAgentOutputSchema(outputTool.name),
      validateOutput: agentOutputAjv.compile<Readonly<Record<string, unknown>>>(
        outputTool.parameters,
      ),
    });
    return {
      ...binding,
      readAgentOutput: () => capture.output,
    };
  }

  #issueCapability(capability: ToolCapability): ProjectToolBinding {
    if (this.#url === undefined) throw new Error('Narrative Tool Gateway is not running.');
    this.#pruneExpiredCapabilities();
    const token = randomBytes(32).toString('base64url');
    this.#capabilities.set(token, capability);
    let released = false;
    return {
      authorization: `Bearer ${token}`,
      expiresAt: capability.expiresAt,
      release: () => {
        if (released) return;
        released = true;
        if (capability.kind === 'project') {
          capability.revoked = true;
          capability.abort.abort();
        }
        this.#capabilities.delete(token);
      },
      cancel: async () => {
        if (capability.kind !== 'project') return;
        capability.revoked = true;
        capability.abort.abort();
        this.#capabilities.delete(token);
        await Promise.allSettled([...capability.inFlight]);
      },
      url: this.#url,
    };
  }

  public async close(): Promise<void> {
    this.#capabilities.clear();
    await Promise.all([...this.#draftStores.values()].map((store) => store.flush()));
    this.#draftStores.clear();
    const server = this.#server;
    this.#server = undefined;
    this.#url = undefined;
    if (server === undefined) return;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error === undefined) resolve();
        else reject(error);
      });
    });
    this.#logger.info('narrative-tool-gateway.stopped');
  }

  #draftFile(sessionId: string, projectId: string | null): string | undefined {
    return this.#draftRoot
      ? join(
          this.#draftRoot,
          createHash('sha256')
            .update(`${sessionId}\0${projectId ?? 'unbound'}`)
            .digest('hex'),
          'drafts.json',
        )
      : undefined;
  }

  async #handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://${LOOPBACK_HOST}`);
    if (url.pathname !== MCP_PATH) {
      response.writeHead(404).end();
      return;
    }
    const capability = this.#authenticate(request.headers.authorization);
    if (capability === undefined) {
      response.writeHead(401, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'INVALID_CAPABILITY' }));
      return;
    }

    // This gateway uses a stateless transport per HTTP request. MCP cancellation
    // arrives in another POST, so route its request id within the capability.
    let body: unknown;
    if (request.method === 'POST') {
      const chunks: Buffer[] = [];
      let bytes = 0;
      try {
        for await (const chunk of request) {
          const buffer = Buffer.from(chunk);
          bytes += buffer.length;
          if (bytes > 4 * 1024 * 1024) {
            response.writeHead(413).end();
            return;
          }
          chunks.push(buffer);
        }
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        response.writeHead(400).end();
        return;
      }
    }
    const message =
      typeof body === 'object' && body !== null
        ? (body as {
            method?: string;
            id?: string | number;
            params?: { requestId?: string | number };
          })
        : undefined;
    if (capability.kind === 'project' && message?.method === 'notifications/cancelled') {
      const requestId = message.params?.requestId;
      if (requestId !== undefined) capability.requestControllers.get(requestId)?.abort();
      response.writeHead(202).end();
      return;
    }
    const requestAbort = new AbortController();
    const requestId = message?.method === 'tools/call' ? message.id : undefined;
    if (capability.kind === 'project' && requestId !== undefined) {
      if (capability.requestControllers.has(requestId)) {
        response.writeHead(409).end();
        return;
      }
      capability.requestControllers.set(requestId, requestAbort);
    }
    const mcpSession =
      capability.kind === 'project'
        ? this.#createProjectMcpServer(capability, requestAbort.signal)
        : {
            disposeToolScope: () => undefined,
            pendingOperations: new Set<Promise<unknown>>(),
            server: this.#createAgentOutputMcpServer(capability),
          };
    const mcp = mcpSession.server;
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: false });
    const stopKeepalive =
      message?.method === 'tools/call' ? keepMcpToolStreamAlive(response) : () => undefined;
    response.on('close', () => {
      stopKeepalive();
      // A lost SSE connection is not an MCP cancellation. Keep the request id
      // routable until its work settles; a reconnect can reuse the pending review.
      if (capability.kind === 'project' && requestId !== undefined)
        void Promise.allSettled([...mcpSession.pendingOperations]).then(() => {
          capability.requestControllers.delete(requestId);
        });
      mcpSession.disposeToolScope();
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport as Transport);
    await transport.handleRequest(request, response, body);
  }

  #authenticate(authorization: string | undefined): ToolCapability | undefined {
    if (authorization === undefined || !authorization.startsWith('Bearer ')) return undefined;
    const token = authorization.slice('Bearer '.length);
    const capability = this.#capabilities.get(token);
    if (capability === undefined) return undefined;
    if (capability.expiresAt <= Date.now()) {
      this.#capabilities.delete(token);
      return undefined;
    }
    return capability;
  }

  #createProjectMcpServer(
    capability: ProjectCapability,
    requestSignal: AbortSignal,
  ): ProjectMcpServerSession {
    const server = new McpServer(
      { name: 'narrativeos-kernel-tools', version: '2.0.0' },
      { capabilities: { tools: { listChanged: true } } },
    );
    const registeredTools = new Map<string, RegisteredTool>();
    const pendingOperations = new Set<Promise<unknown>>();
    if (capability.task)
      server.registerTool(
        'tool.load',
        {
          description:
            '按需加载完成当前委托所需领域的真实 MCP 工具定义。当前交付领域已加载；需要补齐上游故事、人物或故事线时，先传 domains 加载对应能力，再从返回且已进入调用列表的准确工具选择。只改变工具可见性，不修改作品、不扩大用户授权，已加载工具保持可用。',
          inputSchema: z
            .object({
              detail: z
                .boolean()
                .default(false)
                .describe(
                  '只有明确原文审查、精确字段编辑、删除、重排或特殊修复才设 true，展开该领域的低层工具；常规创作使用业务入口。',
                ),
              domains: z
                .array(runtimeTaskDomainSchema)
                .min(1)
                .max(runtimeTaskDomainSchema.options.length),
            })
            .strict(),
          annotations: { readOnlyHint: true },
        },
        async ({ domains, detail }) =>
          runTool(async () => {
            assertCapabilityActive(capability);
            for (const domain of domains) {
              capability.loadedToolDomains.add(domain);
              if (detail) capability.detailedToolDomains.add(domain);
            }
            for (const refresh of capability.toolScopeRefreshers) refresh();
            return {
              loadedDomains: [...capability.loadedToolDomains],
              authorizedWriteDomains: capability.task?.intent.writeDomains ?? [],
              callableTools: [...registeredTools]
                .filter(([, tool]) => tool.enabled)
                .map(([name]) => ({ name, callableName: narrativeCallableToolName(name) })),
              message: '从实际工具定义选择下一操作；加载领域不会授予本任务以外的修改权限。',
            };
          }),
      );
    server.registerTool(
      'skill.activate',
      {
        description:
          '兼容入口：返回当前任务已加载的准确工具目录。技能是创作方法，此调用不改变任务工具或写入范围；正常任务可直接调用已有工具，无需激活。',
        inputSchema: narrativeSkillActivationArgumentsSchema.shape,
      },
      async ({ name }) => {
        const activatedSkill = activateProjectSkill(capability, name);
        const activatedTools = [
          ...(scopedProjectToolNames(capability) ?? narrativeSkillToolNames(activatedSkill)),
        ];
        const nextRequiredAction = originalSeriesNextRequiredAction(capability);
        const result = {
          activated: activatedSkill,
          callableTools: activatedTools.map((name) => ({
            name,
            callableName: narrativeCallableToolName(name),
          })),
          parameterLookup: {
            callableName: narrativeCallableToolName('tool.describe'),
            instruction:
              'toolName 填上述 name，查询准确 inputSchema；不要沿用历史参数或猜测调用后缀。',
          },
          ...(!capability.allowWrites
            ? {
                accessMode: 'read_only',
                writeUnavailableReason:
                  '本轮未识别到明确写入授权，仅允许读取和检查。重复激活不会改变权限；不要生成保存参数、猜测工具名或尝试其他写入路径。只汇报读取结果和未完成的修改。',
              }
            : {}),
          ...(nextRequiredAction === undefined
            ? {}
            : {
                nextRequiredAction,
                status: originalSeriesNextRequiredStatus(nextRequiredAction),
              }),
          tools: activatedTools,
        };
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result),
            },
          ],
          structuredContent: result,
        };
      },
    );
    // Discovery is always available, but only describes the current authorized scope.
    // Use the SDK's own schema conversion so this cannot drift from tools/list.
    server.registerTool(
      'tool.describe',
      {
        description:
          '查询当前已开放工具的准确调用名、用途和参数。只传领域名称 toolName，例如 characters.add_character；不读取作品、不激活技能、不修改数据。未开放时返回当前目录，不能绕过权限。',
        inputSchema: z.object({ toolName: z.string().trim().min(1).max(160) }).strict(),
        annotations: { readOnlyHint: true },
      },
      async ({ toolName }) => {
        const entry = [...registeredTools].find(
          ([name, tool]) =>
            tool.enabled && (name === toolName || narrativeCallableToolName(name) === toolName),
        );
        if (entry === undefined) {
          const deferred = [...registeredTools].find(
            ([name]) =>
              (name === toolName || narrativeCallableToolName(name) === toolName) &&
              capability.task &&
              taskAllowsTool(capability.task, name),
          );
          return runTool(async () => ({
            available: false,
            activeSkill: capability.activeSkill ?? null,
            message: deferred
              ? '该工具尚未展开。常规创作使用业务入口；精确编辑需要 tool.load 加载领域并设 detail=true，再从调用列表使用完整定义。'
              : '该工具不在当前任务目录中。请使用准确目录，不沿用旧名、猜测别名或扩大当前任务。',
            ...(capability.task
              ? {
                  loadCallableName: narrativeCallableToolName('tool.load'),
                  loadableWriteDomains: capability.task.intent.writeDomains,
                  ...(deferred
                    ? { loadDomain: runtimeToolDomain(deferred[0]), loadDetail: true }
                    : {}),
                }
              : { activationCallableName: narrativeCallableToolName('skill.activate') }),
            callableTools: [...registeredTools]
              .filter(([, tool]) => tool.enabled)
              .map(([name]) => ({ name, callableName: narrativeCallableToolName(name) })),
          }));
        }
        const [name, tool] = entry;
        const schema = normalizeObjectSchema(tool.inputSchema);
        return runTool(async () => ({
          available: true,
          name,
          callableName: narrativeCallableToolName(name),
          description: tool.description ?? '',
          inputSchema:
            schema === undefined
              ? { type: 'object', properties: {} }
              : toJsonSchemaCompat(schema, { strictUnions: true, pipeStrategy: 'input' }),
        }));
      },
    );
    captureProjectToolRegistrations(
      server,
      registeredTools,
      capability,
      pendingOperations,
      async (name) => {
        // Old query tools enforce this themselves. Task tools and persisted drafts
        // must check the current project policy even when no formal read is needed.
        if (capability.task || FLAT_DOCUMENT_TOOLS.some((tool) => tool.name === name))
          await this.#assertProjectAccess(capability);
      },
    );
    server.registerTool(
      'project.create',
      {
        description:
          '用户明确要求新建项目时调用。无需先选择项目或激活创作技能。创建项目包、保存创作简报并将当前对话绑定到新项目；不生成故事正文。请将用户提到的题材、风格、创作要求和禁用情节分别填写到 genre、tone、requirements、exclusions，不能遗漏。所有未提供的规格采用界面默认值。重复调用同一回合只会返回同一个项目；不要自行生成幂等键或项目 ID。',
        inputSchema: flatProjectArgumentsSchema,
      },
      async (arguments_) =>
        runTool(async () => {
          if (!capability.allowProjectCreation)
            throw new ProjectAgentToolError(
              'PROJECT_CREATION_NOT_AUTHORIZED',
              '本轮没有新建项目的明确要求。',
            );
          const input = assembleFlatProjectCreate(arguments_);
          const response = projectCreateResponseSchema.parse(
            await this.#kernel.request(
              createProjectCreateRequest(randomUUID(), {
                name: input.name,
                creationSource: 'blank',
                creativeBrief: input.creativeBrief,
                deliveryClassification: deliveryClassificationSelectionSchema.parse({
                  ...DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
                  ...input.deliveryClassification,
                }),
                idempotencyKey: capability.creationKey,
              }),
            ),
          );
          if (!response.ok)
            throw new ProjectAgentToolError(response.error.code, response.error.message);
          capability.projectId = response.result.projectId;
          await capability.drafts.relocate(
            this.#draftFile(capability.draftSessionId, capability.projectId),
          );
          this.#draftStores.set(
            `${capability.draftSessionId}:${capability.projectId}`,
            capability.drafts,
          );
          this.#draftStores.delete(`${capability.draftSessionId}:unbound`);
          if (capability.notifiedProjectId !== response.result.projectId) {
            const { createdAt, formatVersion, name, projectId, status } = response.result;
            capability.onProjectCreated?.(
              projectSummarySchema.parse({ createdAt, formatVersion, name, projectId, status }),
            );
            capability.notifiedProjectId = response.result.projectId;
          }
          return {
            project: response.result,
            defaultsApplied: Object.keys(DEFAULT_PROJECT_DELIVERY_CLASSIFICATION).filter(
              (key) => !Object.hasOwn(input.deliveryClassification, key),
            ),
            nextAction:
              '项目已创建并绑定当前对话。告知项目名称和实际规格；只有用户还要求创作正文时才加载相应创作技能并继续。',
          };
        }),
    );
    server.registerTool(
      'project.get_settings',
      {
        description:
          '读取当前项目的名称、规格和创作简报。修改基础信息前必须先读取；不需要加载创作技能。',
        inputSchema: z.object({}).strict(),
      },
      async () =>
        runTool(async () => {
          if (capability.projectId === null)
            throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先选择要查看或修改的项目。');
          const response = projectGetSettingsResponseSchema.parse(
            await this.#kernel.request(
              createProjectGetSettingsRequest(randomUUID(), capability.projectId),
            ),
          );
          if (!response.ok)
            throw new ProjectAgentToolError(response.error.code, response.error.message);
          capability.settingsContext = response.result;
          return response.result;
        }),
    );
    server.registerTool(
      'project.update_settings',
      {
        description:
          '按用户明确要求修改当前项目的基础信息。需要了解现状时用 project.get_settings；程序自动读取当前版本并校验冲突。只填写用户要改变的字段；简报字符串传空串可清空，省略字段会保留。所有参数都是顶层字段；单部10分钟填写 structureKind=single、targetDurationSeconds=600。切换系列时填写 structureKind=series、targetEpisodeCount 和 targetEpisodeDurationSeconds。不要传 deliveryClassification、creativeBrief 或 structure 对象。不改写已有故事或剧本。',
        inputSchema: flatProjectArgumentsSchema,
      },
      async (patch) =>
        runTool(async () => {
          if (!capability.allowProjectUpdate)
            throw new ProjectAgentToolError(
              'PROJECT_UPDATE_NOT_AUTHORIZED',
              '本轮没有修改项目资料的明确要求。',
            );
          if (capability.projectId === null)
            throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先选择要修改的项目。');
          let current = capability.settingsContext;
          if (current === undefined || current.project.projectId !== capability.projectId) {
            const response = projectGetSettingsResponseSchema.parse(
              await this.#kernel.request(
                createProjectGetSettingsRequest(randomUUID(), capability.projectId),
              ),
            );
            if (!response.ok)
              throw new ProjectAgentToolError(response.error.code, response.error.message);
            current = response.result;
            capability.settingsContext = current;
          }
          const parsed = assembleFlatProjectUpdate(patch);
          const fingerprint = JSON.stringify({
            patch: parsed,
            revision: current.revision,
            briefRevision: current.project.creativeBrief?.revision ?? 0,
            deliveryVersionId:
              current.project.deliveryClassification.deliveryClassificationVersionId,
          });
          let input = capability.settingsCommands.get(fingerprint);
          if (input === undefined) {
            input = {
              projectId: current.project.projectId,
              expectedRevision: current.revision,
              expectedCreativeBriefRevision: current.project.creativeBrief?.revision ?? 0,
              expectedDeliveryClassificationVersionId:
                current.project.deliveryClassification.deliveryClassificationVersionId,
              idempotencyKey: randomUUID(),
              patch: parsed,
            };
            capability.settingsCommands.set(fingerprint, input);
          }
          const response = projectUpdateSettingsResponseSchema.parse(
            await this.#kernel.request(createProjectUpdateSettingsRequest(randomUUID(), input)),
          );
          if (!response.ok) {
            if (response.error.code === 'CONFLICT') {
              capability.settingsCommands.delete(fingerprint);
              capability.settingsContext = undefined;
              capability.characterVisualReviewState.context = undefined;
            }
            throw new ProjectAgentToolError(response.error.code, response.error.message);
          }
          const { createdAt, formatVersion, name, projectId, status } = response.result.project;
          capability.onProjectUpdated?.({ createdAt, formatVersion, name, projectId, status });
          return response.result;
        }),
    );
    const queries = new ProjectAgentQueryService(this.#kernel, capability.projectId);
    const directing = new ProjectDirectingToolService(this.#kernel, capability.projectId);
    const claimCandidateDispatch = (queryTool: string) => (scriptSceneId: string) => {
      const taskRunId = capability.task?.runId;
      if (taskRunId === undefined) return;
      const key = `${taskRunId}:${scriptSceneId}`;
      if (capability.sceneTaskDispatches.has(key))
        throw new ProjectAgentToolError(
          'SCENE_ALREADY_DISPATCHED',
          `本轮已派发该场任务，不能重新启动或换工具重做。请只读取已有结果：${capability.sceneCandidateDispatches.get(key) ?? 'storyboard.get_scene_task'}。`,
        );
      capability.sceneTaskDispatches.add(key);
      capability.sceneCandidateDispatches.set(key, queryTool);
      for (const refresh of capability.toolScopeRefreshers) refresh();
    };

    const mediaGeneration = new ProjectMediaGenerationToolService(
      this.#kernel,
      capability.projectId,
      this.#mediaGenerationExecutor,
    );
    registerDirectorWorkbenchTools(
      server,
      this.#kernel,
      capability.projectId,
      mediaGeneration,
      () => capability.task?.userMessage,
    );
    registerProjectImageTools(server, this.#kernel, capability.projectId, this.#validateWorkflow);
    const productionPreparation = new ProjectProductionPreparationService(
      this.#kernel,
      capability.projectId,
    );
    const creativeDocuments = new ProjectCreativeDocumentToolService(
      this.#kernel,
      capability.projectId,
      capability.modelSelection,
    );
    const productionDesign = new ProjectProductionDesignToolService(
      this.#kernel,
      capability.projectId,
      capability.modelSelection,
    );
    const mainAgentCharacterVisual = new ProjectMainAgentCharacterVisualToolService(
      this.#kernel,
      capability.projectId,
      capability.modelSelection,
      async () => creativeDocuments.readSeriesContext(),
      capability.characterVisualReviewState,
    );
    const mainAgentStoryline = new ProjectMainAgentStorylineToolService(
      this.#kernel,
      capability.projectId,
      capability.modelSelection,
      creativeDocuments,
    );
    const mainAgentScreenplay = new ProjectMainAgentScreenplayToolService(
      this.#kernel,
      capability.projectId,
      capability.modelSelection,
    );
    const storyKnowledge = new ProjectStoryKnowledgeToolService(this.#kernel, capability.projectId);

    server.registerTool(
      'series.read_context',
      {
        description:
          '读取项目概况、正式内容覆盖与来源状态。默认只返回摘要；只读审查可使用 detail=true。创作任务的正文由 develop 内部读取，本工具即使 detail=true 也返回摘要；只有先显式 tool.load(detail=true) 开启精确底层编辑后才读取全文。无需在 develop 之前或成功后调用。',
        inputSchema: {
          detail: z.boolean().default(false).describe('需要审查原文或精确字段编辑时才传 true。'),
        },
      },
      async ({ detail }) =>
        runTool(async () => {
          assertOriginalSeriesStage(capability, ['read_context']);
          const context = await creativeDocuments.readSeriesContext();
          if (capability.activeSkill === 'original-series-development') {
            capability.seriesContextRead = true;
            capability.seriesCastMissing =
              context.characters === null || context.characterRelationships === null;
            capability.seriesStoryExists = context.story !== null;
            capability.seriesWorldMissing = context.story?.current.content.world === null;
            for (const refresh of capability.toolScopeRefreshers) refresh();
          }
          const orchestrationOnly =
            capability.task &&
            capability.creationToolsEnabled &&
            capability.task.intent.writeDomains.length > 0 &&
            capability.detailedToolDomains.size === 0;
          if (orchestrationOnly && detail)
            return {
              ...createSeriesSummaryForAgent(context),
              contextMode: 'orchestration_summary',
              nextAction:
                '直接调用当前已加载的 develop 工具，只传目标与修改字段；内部读取完整正式资料。此回执是摘要，未返回正文。需要精确底层编辑才显式 tool.load(detail=true)。',
            };
          return capability.task && capability.creationToolsEnabled && !detail
            ? createSeriesSummaryForAgent(context)
            : createSeriesContextForAgent(context);
        }),
    );
    server.registerTool(
      'story.write',
      {
        description:
          '仅当 series.read_context 返回 story: null 时首次创建正式故事。完整 content 必须包含与 storyCore 平级的 content.world，字段为 timeAndPlace、worldPremise、governingRules；不得使用 content.storyCore.worldDesign 或 worldSetting。已有故事的任何修改都不要调用本工具。',
        inputSchema: storyWriteArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          assertOriginalSeriesStage(capability, ['create_story']);
          const result = await creativeDocuments.writeStory(arguments_);
          if (capability.activeSkill === 'original-series-development') {
            capability.seriesStoryExists = true;
            capability.seriesWorldMissing = false;
            capability.seriesContinuityCheckRequired = true;
            for (const refresh of capability.toolScopeRefreshers) refresh();
          }
          const nextRequiredAction = originalSeriesNextRequiredAction(capability);
          return {
            ...result,
            ...(nextRequiredAction === undefined
              ? {}
              : {
                  nextRequiredAction,
                  status: originalSeriesNextRequiredStatus(nextRequiredAction),
                }),
          };
        }),
    );
    server.registerTool(
      'story.patch',
      {
        description:
          '修改现有正式故事。普通修改只提交指定字段或 changes.completeStory.episodeChanges；当用户要求改变总集数、重新分季或整体重做逐集蓝图时，必须用 changes.completeStory.episodes 提交完整的新逐集大纲，并同时提交连续覆盖全部集数的 seasons，不能与 episodeChanges 混用。正式世界设定只能写入 changes.world，字段为 timeAndPlace、worldPremise、governingRules；不得把世界设定塞进 changes.storyCore.premise。当前 world 为 null 时，首次补建必须一次提交这三个字段。必须提交刚读取的文档与版本标识；服务端合并未变内容、重新验证整份故事，并生成新的正式提交事件。',
        inputSchema: storyPatchArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          assertOriginalSeriesStage(capability, [undefined]);
          const result = await creativeDocuments.patchStory(arguments_);
          if (capability.activeSkill === 'original-series-development') {
            capability.seriesContinuityCheckRequired = true;
            for (const refresh of capability.toolScopeRefreshers) refresh();
          }
          const nextRequiredAction = originalSeriesNextRequiredAction(capability);
          return {
            ...result,
            ...(nextRequiredAction === undefined
              ? {}
              : {
                  nextRequiredAction,
                  status: originalSeriesNextRequiredStatus(nextRequiredAction),
                }),
          };
        }),
    );
    server.registerTool(
      'world.save',
      {
        description:
          '为已有故事创建或修改右侧“世界”中的正式世界设定。用户只要求补充、保存或修改世界设定时必须优先调用本工具，不要调用 story.write，也不要把世界内容写进故事前提。直接提交 timeAndPlace、worldPremise、governingRules 三个字段；服务端只更新正式 world 并保留故事其余内容。',
        inputSchema: worldSaveArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          assertOriginalSeriesStage(capability, ['save_world', undefined]);
          const result = await creativeDocuments.saveWorld(arguments_);
          if (capability.activeSkill === 'original-series-development') {
            capability.seriesWorldMissing = false;
            capability.seriesContinuityCheckRequired = true;
            for (const refresh of capability.toolScopeRefreshers) refresh();
          }
          const nextRequiredAction = originalSeriesNextRequiredAction(capability);
          return {
            ...result,
            ...(nextRequiredAction === undefined
              ? {}
              : {
                  nextRequiredAction,
                  status: originalSeriesNextRequiredStatus(nextRequiredAction),
                }),
          };
        }),
    );
    server.registerTool(
      'characters.write',
      {
        description:
          '仅用于 original-series-development 中首次创建人物，或用户明确要求整体替换完整人物包。一次提交完整人物档案、人物状态变化节点与人物关系；已有设计的局部人物修改应激活 character-refinement，使用 characters.update_character 等顶层字段工具；新增人物用 characters.add_character，不得整包重写。长篇的 episodeStates 只记真正变化的集，使用真实 episodeNumber 严格递增；未记录的集由知识图谱沿用最近状态，不要为长篇的每一集重复复制相同状态。内核会分别生成 character_design 和 character_relationships 正式版本，并绑定当前故事版本。首次故事创作必须在 story.write 成功后继续调用本工具，不能只保存故事。expectedCharacterVersionId 与 expectedRelationshipVersionId 必须使用 series.read_context 返回的当前版本；不存在时传字符串 null。',
        inputSchema: charactersWriteArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          assertOriginalSeriesStage(capability, ['save_cast', undefined]);
          const result = await withCharacterSaveBudget(capability, 'characters.write', () =>
            creativeDocuments.writeCharacters(
              arguments_,
              capability.activeSkill === 'character-refinement'
                ? 'character-refinement'
                : 'original-series-development',
            ),
          );
          if (capability.activeSkill === 'original-series-development') {
            capability.seriesCastMissing = false;
            capability.seriesContinuityCheckRequired = true;
            for (const refresh of capability.toolScopeRefreshers) refresh();
          }
          return {
            ...result,
            ...(capability.activeSkill === 'original-series-development'
              ? {
                  nextRequiredAction: 'audit_continuity' as const,
                  status: '人物与关系已保存；下一步必须执行连续性检查，当前任务尚未完成。',
                }
              : {}),
          };
        }),
    );
    server.registerTool(
      'continuity.check',
      {
        description:
          '从最新正式故事、人物、关系、分集故事线和已保存剧本派生确定性检查：分季与集数覆盖、集号顺序、伏笔回收、人物引用、事件状态变化、信息权限、跨集因果边，以及剧本质量门发现的时长、表演、钩子、提前揭示和上游人物不一致。返回正式文档证据；没有证据时不得在聊天中补造人物或剧情。',
        inputSchema: {},
      },
      async () =>
        runTool(async () => {
          assertOriginalSeriesStage(capability, ['audit_continuity', undefined]);
          const [continuity, context] = await Promise.all([
            creativeDocuments.checkStoryContinuity(),
            creativeDocuments.readSeriesContext(),
          ]);
          if (capability.activeSkill === 'original-series-development') {
            capability.seriesContinuityCheckRequired = false;
            for (const refresh of capability.toolScopeRefreshers) refresh();
          }
          const screenplayIssues = context.screenplayQuality.findings.map((finding) => ({
            code: finding.code,
            message: `${finding.message} ${finding.evidence} ${finding.recommendation}`,
            path:
              finding.episodeNumber === null
                ? 'episode_screenplay'
                : `episode_screenplay:${String(finding.episodeNumber).padStart(4, '0')}${finding.sceneKey === null ? '' : `.scene:${finding.sceneKey}`}`,
            severity: finding.severity === 'P2' ? ('warning' as const) : ('error' as const),
          }));
          return {
            ...continuity,
            issues: [...continuity.issues, ...screenplayIssues],
            screenplayQuality: {
              findingCounts: context.screenplayQuality.findingCounts,
              findings: context.screenplayQuality.findings,
              status: context.screenplayQuality.status,
            },
            valid:
              continuity.valid &&
              !context.screenplayQuality.findings.some(
                (finding) => finding.severity === 'P0' || finding.severity === 'P1',
              ),
          };
        }),
    );

    server.registerTool(
      'project.get_overview',
      {
        description:
          '读取当前项目的正式概览、故事核心、内容数量和创作进度。用户询问项目是什么、当前做到哪一步、已有多少内容或下一步做什么时优先调用。',
        inputSchema: {},
      },
      async () => runTool(() => queries.getProjectOverview()),
    );
    for (const tool of FLAT_CHARACTER_TOOLS) {
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: tool.schema },
        async (arguments_: Record<string, unknown>) =>
          runTool(async () => {
            const command = tool.assemble(arguments_);
            const target = String(
              arguments_.characterKey ?? arguments_.relationshipKey ?? 'summary',
            );
            return withCharacterSaveBudget(capability, `${tool.name}:${target}`, () =>
              creativeDocuments.writeCharacters(command, 'character-refinement'),
            );
          }),
      );
    }
    server.registerTool(
      'characters.save_design',
      {
        description:
          '旧版兼容接口，不向 character-refinement 技能开放；该技能应使用顶层字段人物工具。完整替换时使用本接口；新增人物或关系必须用 characters.revise_design 的 addedCharacters 和 addedRelationships，不要重写旧人物。它与右侧“人物”面板读写同一套正式版本文档。把完整人物档案、逐集认知与行动状态和关系图谱一次原子保存。首次调用前检查每个人物都有 storyFunction，所有关系端点存在；debt 的 from 是被欠债的 creditor，to 是欠债的 debtor。episodeStates 保留显式集号，缺失时按数组位置补齐。成功保存不限制次数；同一操作连续失败两次必须停止；不启动子 Agent、后台工作流或待确认候选。这里只完成人物设计，不创建场景对白剧本、导演、镜头或分镜。',
        inputSchema: characterSaveDesignArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool<Record<string, unknown>>(async () => {
          const { changeKey, instruction, ...contentInput } = arguments_;
          return withCharacterSaveBudget(capability, 'characters.save_design', () =>
            creativeDocuments.writeCharacters(
              {
                changeKey,
                changeSummary: instruction,
                content: normalizeCharacterDesignContent(contentInput),
              },
              'character-refinement',
            ),
          );
        }),
    );
    server.registerTool(
      'characters.revise_design',
      {
        description:
          '旧版兼容接口，不向 character-refinement 技能开放；该技能应使用顶层字段人物工具。增量修改或扩展右侧“人物”面板的正式设计。新增人物只传 addedCharacters（新人物完整档案），新增关系只传 addedRelationships；保留现有人物，无需复制旧人物包。功能性人物 role 用 supporting，师傅可用 mentor；所有必填文本应简短、具体且非空，不要为 NPC 编造主角式支线。局部修改只提交人物字段、某集状态或关系字段；修改某集状态只提交 episodeStates，不要放空 updates。关系 changes 按 episodeNumber 更新或插入并保留其他集。没有明确要求修改人物总纲时不得提交 summary。服务端合并当前正式版本、重新校验完整人物包并原子保存。删除或整体重做用 characters.save_design。成功保存不限制次数；同一操作连续失败两次必须停止。',
        inputSchema: characterReviseDesignArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool<Record<string, unknown>>(async () => {
          const { changeKey, instruction, ...changes } = arguments_;
          return withCharacterSaveBudget(capability, 'characters.revise_design', () =>
            creativeDocuments.writeCharacters(
              { changeKey, changeSummary: instruction, changes },
              'character-refinement',
            ),
          );
        }),
    );
    server.registerTool(
      'production_design.get_context',
      {
        description:
          '读取正式地点、道具、单场灯光天气/装造/道具起止状态，以及可恢复的版本记录。设计或修改前读取，复用已有主体和正式场景；实际参考图另行生成。',
        inputSchema: {},
      },
      async () => runTool(() => productionDesign.getContext()),
    );
    server.registerTool(
      'production_design.save_location',
      {
        description:
          '保存一个正式剧本地点的完整文字设计：固定建筑、材质、色彩、区域布局、出入口、视线、灯光原则和不可变化约束。保留其他地点；本场临时天气/布景用 save_scene_state。所有字段显式填写，未证实事实写 unresolvedFacts。',
        inputSchema: productionLocationArgumentsSchema.shape,
      },
      async (input) => runTool(() => productionDesign.write({ ...input, kind: 'location' })),
    );
    server.registerTool(
      'production_design.save_prop',
      {
        description:
          '保存一个可跨场复用的正式道具文字设计：形制、材质、刻痕、尺度参照、用途和默认状态。道具在具体场中的位置、持有者和变化另用 save_scene_state，不在每个镜头重建外观。',
        inputSchema: productionPropArgumentsSchema.shape,
      },
      async (input) => runTool(() => productionDesign.write({ ...input, kind: 'prop' })),
    );
    server.registerTool(
      'production_design.save_scene_state',
      {
        description:
          '保存指定正式场景的临时灯光/天气/布景、人物装造与进入状态、道具进入和离开状态及原文变化依据。先保存该地点和所引用道具设计；characterKey/sceneKey 从正式上下文读取。只改此场，不能把角色未来剧情写成当前外观。',
        inputSchema: productionSceneStateArgumentsSchema.shape,
      },
      async (input) => runTool(() => productionDesign.write({ ...input, kind: 'scene_state' })),
    );
    server.registerTool(
      'production_design.restore_version',
      {
        description:
          '用户要求恢复地点、道具及场景状态设计时，将指定历史版本恢复为新版本。保留全部历史；先从 get_context 确认版本范围与内容摘要。',
        inputSchema: productionDesignRestoreArgumentsSchema.shape,
      },
      async (input) => runTool(() => productionDesign.restore(input)),
    );
    server.registerTool(
      'character_visual.get_context',
      {
        description:
          '读取完整人物视觉设定及提示词，供身份设计或详细审查。单张图片提示词准备／修改直接用 prepare_prompt，无需先调用此工具。',
        inputSchema: {},
      },
      async () =>
        runTool(async () => {
          const context = await mainAgentCharacterVisual.readContext();
          return {
            imageGenerationTargets: context.imageGenerationTargets,
            characterVisual:
              context.characterVisual === null || context.characterVisual === undefined
                ? null
                : {
                    content: context.characterVisual.current.content,
                    version: context.characterVisual.current.versionNumber,
                  },
            characters:
              context.characters?.current.content.characters.map((character) => ({
                appearance: character.appearance,
                characterKey: character.characterKey,
                description: character.description,
                name: character.name,
                role: character.role,
              })) ?? [],
            project: context.project,
            world: context.story?.current.content.world ?? null,
          };
        }),
    );
    server.registerTool(
      'character_visual.prepare_prompt',
      {
        description:
          '为已有正式人物准备或修改一种图片用途的英文提示词并保存。只传人物名称、view 与要求，内部自动读取身份装造、调用当前模型并校验版本；无需先 get_context 或手写提示词。默认只改正向，反向用 side=negative。重复同一要求自动复用，明确再写一版用 regenerate=true。此工具不创建人物身份，不修改身份装造，不生成图片。',
        inputSchema: prepareCharacterPromptSchema.shape,
      },
      (input) =>
        runTool(async () => {
          if (!this.#prepareCharacterPrompt || !capability.projectId || !capability.task)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '人物提示词准备服务尚未就绪。');
          return this.#prepareCharacterPrompt({
            input,
            projectId: capability.projectId,
            parentTaskId: capability.task.runId,
            selection: capability.modelSelection,
            signal: AbortSignal.any([capability.abort.signal, requestSignal]),
          });
        }),
    );
    server.registerTool(
      'character_visual.review_sources',
      {
        description:
          '上游故事或人物事实修正后，已获授权复核并继续制作，且现有人物视觉仍正确时使用。先 get_context 审读，填写具体 reviewSummary 后原样保留全部视觉内容，仅保存所审读来源的版本与内容指纹。程序拒绝已变化的人物外貌、名单或世界，以及审读后版本冲突；这类情况需实际修订设计。不得用本工具跳过审读或宣称图片已验证。',
        inputSchema: characterVisualReviewSourcesArgumentsSchema.shape,
      },
      async (input) => runTool(() => mainAgentCharacterVisual.reviewSources(input)),
    );
    server.registerTool(
      'character_visual.save_design',
      {
        description:
          '为当前全部正式人物建立或重建可直接出图的英文视觉提示词。视觉媒介必须继承项目已锁定的二维动漫、三维动画或真人写实类型；已有视觉文档时不得改换媒介。projectProfile 与 characterDirections 中所有出图字段必须用英文，characterDirections 必须覆盖每位人物的年龄感、体型、肤色、面部、发型、身份标记、服装和妆容。只保留可视化事实，删除名字、剧情摘要、系统说明、重复与抽象愿望。默认覆盖三视图、脸部近景、表情表、姿态表和服装参考。已有人工修改不会被静默覆盖。',
        inputSchema: characterVisualSaveArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => mainAgentCharacterVisual.saveDesign(arguments_)),
    );
    server.registerTool(
      'character_visual.revise_prompt',
      {
        description:
          '修改某个人物某一种图片任务的英文正向或反向提示词。调用前必须先读取当前提示词。被修改的字段必须是重新组织后可直接出图的完整英文，不得混入中文说明、剧情摘要、系统指令、重复词、“8K”或“masterpiece”等元标签。instruction 只是修改摘要，不会自动重写。默认只影响这一张图；必须明确 editScope。',
        inputSchema: characterVisualRevisePromptArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => mainAgentCharacterVisual.revisePrompt(arguments_)),
    );
    server.registerTool(
      'character_visual.restore_version',
      {
        description:
          '仅当用户明确要求恢复人物视觉历史版本时调用。把指定旧版本的完整内容原样恢复为新的当前版本，保留旧版本和之后版本的历史；sourceVersionNumber 使用用户可见的普通版本号。',
        inputSchema: characterVisualRestoreVersionArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => mainAgentCharacterVisual.restoreVersion(arguments_)),
    );
    server.registerTool(
      'narrative.list_storyline',
      {
        description:
          '读取当前项目按集保存的正式故事线版本：事件、直接前因、参与人物、状态变化、信息揭示与隐瞒边界。创建或修改故事线前必须调用；没有正式故事线时返回 null。',
        inputSchema: {},
      },
      async () => runTool(() => mainAgentStoryline.listDesign()),
    );
    server.registerTool(
      'storyline.get_context',
      {
        description:
          '一次读取创建或修改正式故事线所需的上下文。局部修改必须把用户点名的集号放入 focusEpisodeNumbers；返回的 revisionTargets 会把该集真实 eventKey 和每个事件的 current 完整字段单独置顶，必须逐项检查参与者、行动、结果、信息变化、状态变化与集尾钩子，不能只看标题或摘要。storylineDesign 只保留目标集与相邻集，避免在长篇中错读或猜键。首次创建或继续下一批时省略集号。故事线任务只调用这一个读取工具。',
        inputSchema: storylineGetContextArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          if (!capability.task) assertStorylineContextAvailable(capability.storylineContextRead);
          const context = await mainAgentStoryline.readContext();
          const storylineDesign = await mainAgentStoryline.getDesign();
          const view = createStorylineContextView(storylineDesign, arguments_.focusEpisodeNumbers);
          capability.storylineContextRead = true;
          const characterDesign =
            context.characters === null || context.characterRelationships === null
              ? null
              : compactCharacterDesignForStoryline(
                  {
                    ...context.characters.current.content,
                    ...context.characterRelationships.current.content,
                  },
                  arguments_.focusEpisodeNumbers,
                  view.storylineDesign?.content.events ?? [],
                );
          const story =
            context.story === null
              ? null
              : compactStoryForStoryline(
                  context.story.current.content,
                  arguments_.focusEpisodeNumbers,
                );
          return {
            revisionTargets: view.revisionTargets,
            nextRequiredAction:
              arguments_.focusEpisodeNumbers === undefined
                ? '根据正式覆盖范围创建或追加故事线，并实际保存正式版本。'
                : '这是局部修订任务。逐字段核对 revisionTargets.events[].current，建立 storyline.begin_draft，逐字段填写后调用 storyline.commit_draft 成功保存；只读取、分析或口头判断不算完成。',
            characterDesign,
            contractVersion: 2,
            project: context.project,
            story,
            storylineCoverage: view.storylineCoverage,
            storylineDesign: view.storylineDesign,
          };
        }),
    );
    server.registerTool(
      'storyline.save_design',
      {
        description:
          '仅在当前可见主 Agent 已加载 episode-storyline 技能后，用于首次创建、继续追加下一批，或用户明确要求整体重建；已存在分集的局部修改必须使用 storyline.revise_design，绝不能改用本工具规避修订失败。长篇每批只保存接下来连续的 1–8 集，不重新生成已完成分集。episodes 直接提交数组，每集显式填写全剧 episodeNumber；事件不要提交 episodeNumber 或 sequenceInEpisode，数组顺序会自动生成顺序。服务端会合并知识图谱并检查人物参与、状态变化、信息权限和跨批因果链。每集至少两个事件，只有最后一个事件填写 episodeEndHook。每集必须改变人物决定并包含主角主动行动；除全剧第一个事件外，每个事件都要引用更早的直接前因。一轮最多调用两次。这里只完成故事线。',
        inputSchema: storylineSaveDesignArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          capability.storylineSaveAttempts += 1;
          if (capability.storylineSaveAttempts > 2) {
            throw new ProjectAgentToolError(
              'STORYLINE_SAVE_RETRY_LIMIT_REACHED',
              '本轮故事线已尝试保存两次。请停止重试并向用户说明未完成。',
            );
          }
          return mainAgentStoryline.saveDesign(arguments_);
        }),
    );
    server.registerTool(
      'storyline.revise_design',
      {
        description:
          '仅修改已存在正式故事线中的事件字段。eventKey 必须从 storyline.get_context 返回的 revisionTargets 原样复制，不能根据标题或集号自拟；current 是该事件的真实完整现状，必须逐字段对照用户要求，不能用标题相似代替正文核对，也不能把“签名被撕去”等同于“露出陌生签名”。只提交用户要求变化的 updates，不能提交 episodeNumber 或 sequenceInEpisode。当前字段与新要求不冲突时必须逐字保留。stateChanges 只提交要修改的 kind；knowledgeChange 只提交变化的子字段。用户没有明确要求修改故事线总纲时绝不能提交 summary。服务端合并整份版本后重新校验并原子保存。用户要求修改或保存且 current 存在任一不符时，本轮必须成功调用本工具；只读取和口头判断不算完成。修订失败时按错误给出的真实 eventKey 纠正一次，不得改用 storyline.save_design。成功保存不限制次数；同一操作连续失败两次必须停止。',
        inputSchema: storylineReviseDesignArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          capability.storylineSaveAttempts += 1;
          if (capability.storylineSaveAttempts > 2) {
            throw new ProjectAgentToolError(
              'STORYLINE_SAVE_RETRY_LIMIT_REACHED',
              '本轮故事线已尝试保存两次。请停止重试并向用户说明未完成。',
            );
          }
          return mainAgentStoryline.reviseDesign(arguments_);
        }),
    );
    server.registerTool(
      'project.list_sources',
      {
        description:
          '列出当前项目已登记的原始素材和导入文件元数据，不读取文件路径或文件正文。用户询问导入了什么、有哪些小说、剧本或参考素材时调用。',
        inputSchema: projectListSourcesArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => queries.listSources(arguments_)),
    );
    server.registerTool(
      'narrative.list_characters',
      {
        description:
          '读取当前项目的正式人物列表。用户询问当前项目的人物、角色或角色设定时调用；不要根据聊天记录猜测。',
        inputSchema: {},
      },
      async () => runTool(() => queries.listCharacters()),
    );
    server.registerTool(
      'narrative.get_story_knowledge',
      {
        description:
          '读取当前项目 SQLite 唯一真源中的人物、地点、道具、世界规则、人物关系、时间事实、故事事件、证据和 Canon Revision。创建或修改这些正式内容前必须先调用，并把返回的 baseRevisionId 原样交给 apply_story_knowledge_patch；默认读取故事时间末端的当前状态，也可指定 worldOrdinal 回看某一时刻。',
        inputSchema: storyKnowledgeGetArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => storyKnowledge.getSnapshot(arguments_)),
    );
    server.registerTool(
      'narrative.apply_story_knowledge_patch',
      {
        description:
          '根据用户自然语言要求，直接把人物、地点、道具、世界规则、人物关系、事件和时间事实作为一个可追溯的 AI Canon Revision 原子写入。先调用 get_story_knowledge；更新已有内容时复制其稳定 ID，只填写需要变化的字段；新内容使用简短小写 ref，服务端生成全部 UUID。patchKey 对一次用户修改必须唯一，重试同一修改时保持不变。事实不可原地改写：用 endFacts 结束旧事实，再新增事实；event_effect 事实必须提供 causedByEventRef。此操作版本化且可继续修改，不要求用户手工编辑节点。用户要求继续或自动修复已阻塞的一条龙时不要先调用本工具，应让 autonomous story 编排自行选择修复阶段。',
        inputSchema: storyKnowledgePatchArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => storyKnowledge.applyPatch(arguments_)),
    );
    server.registerTool(
      'narrative.search',
      {
        description:
          '在当前项目正式世界模型中搜索人物、地点、组织、道具、概念、世界规则和故事事件。需要寻找对象或事实时先搜索，再按需读取详情。',
        inputSchema: narrativeSearchArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => queries.searchNarrative(arguments_)),
    );
    server.registerTool(
      'narrative.get_entity',
      {
        description:
          '按 narrative.search 返回的稳定 entityId 读取一个正式故事实体的详情及相关事件。不能用名称代替 ID。',
        inputSchema: narrativeGetEntityArgumentsSchema.shape,
      },
      async ({ entityId }) => runTool(() => queries.getEntity(entityId)),
    );
    server.registerTool(
      'plot.get_plan',
      {
        description:
          '读取正式剧情规划。省略 episodeNumber 时返回分集摘要；指定集数时展开该集的场景契约、Treatment 和 Beat。用户询问大纲、分集、场景规划或节奏时调用。',
        inputSchema: plotGetPlanArgumentsSchema.shape,
      },
      async ({ episodeNumber }) => runTool(() => queries.getPlotPlan(episodeNumber)),
    );
    server.registerTool(
      'script.get_episode',
      {
        description:
          '按集数读取创作者已经采用并写入项目的正式分集剧本草稿，返回各场完整节拍、顺序化动作/对白/表演、制作提示与对白互动。用户询问某一集写了什么、有哪些场、完整剧本或是否已有正式剧本时调用；返回 ready/adopted 表示已经采用，不是待确认候选。',
        inputSchema: scriptGetEpisodeArgumentsSchema.shape,
      },
      async ({ episodeNumber }) =>
        runTool(() => {
          if (capability.screenplayContext !== null) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_CONTEXT_ALREADY_LOADED',
              '本轮已经通过 screenplay.get_context 返回完整可编辑底稿；不要重复读取剧本，请直接修改或保存。',
            );
          }
          return queries.getScriptEpisode(episodeNumber);
        }),
    );
    server.registerTool(
      'screenplay.list_scenes',
      {
        description:
          '只读查询正式剧本的场景目录、出场顺序和地点交替。询问有几场、场景是否交替或某场在哪里时优先用本工具，不调用 get_context 或 check_quality。按页读取，有 nextOffset 时继续；不调用模型、不改写剧本。',
        inputSchema: z.object({
          episodeNumber: z.number().int().positive(),
          offset: z.number().int().nonnegative().default(0),
        }).shape,
      },
      ({ episodeNumber, offset }) =>
        runTool(async () => {
          const context = await creativeDocuments.readSeriesContext();
          const document = context.screenplays.find(
            (d) => d.current.content.episodeNumber === episodeNumber,
          );
          if (!document) throw new ProjectAgentToolError('NOT_FOUND', '本集尚未保存正式剧本。');
          const scenes = document.current.content.scenes;
          return {
            episodeNumber,
            version: document.current.versionNumber,
            versionId: document.current.versionId,
            totalScenes: scenes.length,
            scenes: scenes.slice(offset, offset + 10).map((scene, index) => ({
              sceneNumber: offset + index + 1,
              sceneKey: scene.sceneKey,
              heading: scene.heading,
              location: scene.location,
              timeOfDay: scene.timeOfDay,
            })),
            nextOffset: offset + 10 < scenes.length ? offset + 10 : null,
          };
        }),
    );
    server.registerTool(
      'screenplay.get_context',
      {
        description:
          '查询场景顺序、地点或交替时使用 screenplay.list_scenes。仅在用户要求审查原文或使用详细字段编辑时读取；screenplay.develop 会内部读取，无需预先调用。本工具返回某一集完整文学剧本所需上下文：项目时长、只供防矛盾使用的全剧真相与结局、该集大纲、该集人物状态、关系、该集正式故事线事件，以及现有正式分集剧本。正文只能使用 informationBoundary.allowedSources 中当前集已经成立的信息，严禁把后续集的首次揭示、证据、道具或关系变化提前写入。已有剧本通过 currentEpisode.editableContent 返回完整底稿，并通过 currentEpisode.revisionTargets 为每个现有动作、对白和表演直接给出数据库中的精确 elementId、kind 与 currentText；修改前使用 screenplay.begin_draft，它会自动复制底稿并返回准确场景键和元素位置，不要猜测位置或组装元素对象。可随时按需重读。screenplay.begin_draft 在尚未读取目标集时会自动返回同一份 writingContext，读完后再写场景；无需为了创建草稿重复调用本工具。',
        inputSchema: scriptGetEpisodeArgumentsSchema.shape,
      },
      async ({ episodeNumber }) =>
        runTool(async () => {
          return loadScreenplayContext(
            capability,
            creativeDocuments,
            storyKnowledge,
            episodeNumber,
          );
        }),
    );
    server.registerTool(
      'screenplay.revise_episode',
      {
        description:
          '只修改已经存在的某一集正式剧本。必须先调用一次 screenplay.get_context。修改动作、对白或表演时，优先从最近一次 screenplay.check_quality 返回的 currentEpisode.revisionTargets 逐字复制 sceneKey、kind 与 currentText 作为稳定定位；elementId 可省略，不要猜测或截断 UUID。只在 updates 提交变化字段；修改场景字段时使用稳定 sceneKey。同一轮质量检查指出的多场同类问题必须合并成一次修改提交，不要逐场各调用一次。服务端保留其他场景、元素、对白文字、顺序和数量后原子保存新正式版本。增删、重排场景或元素、整集重写时使用 screenplay.save_episode。每次成功保存后工具会返回新的 currentEpisode，但仍必须先调用 screenplay.check_quality，工具层会阻止连续保存未质检版本；已检查版本的有效返修可以继续。连续三次局部修改技术失败后必须停止猜测，改用完整保存提交当前正式正文与修复，或准确报告问题；每次正式版本使用不同且稳定的 changeKey。',
        inputSchema: screenplayReviseEpisodeArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          assertScreenplaySaveAvailable(capability.screenplayQualityCheckRequired);
          assertScreenplayRevisionRetryAvailable(capability.screenplayRevisionFailures);
          const context = capability.screenplayContext;
          if (context === null) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_CONTEXT_REQUIRED',
              '请先调用一次 screenplay.get_context 读取本轮正式剧本底稿。',
            );
          }
          if (context.episodeNumber !== arguments_.episodeNumber) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_EPISODE_MISMATCH',
              `本轮读取的是第 ${String(context.episodeNumber)} 集，不能修改第 ${String(arguments_.episodeNumber)} 集。`,
            );
          }
          if (context.editableContent === null) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_EPISODE_REQUIRED',
              '当前集还没有正式剧本，请使用 screenplay.save_episode 创建完整剧本。',
            );
          }
          if (context.expectedCurrentVersionId === null) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_VERSION_REQUIRED',
              '当前剧本版本标识缺失，请重新读取本轮上下文。',
            );
          }
          let result: Awaited<ReturnType<typeof mainAgentScreenplay.reviseEpisode>>;
          try {
            result = await mainAgentScreenplay.reviseEpisode(
              context.editableContent,
              context.revisionTargets,
              arguments_,
              context.expectedCurrentVersionId,
            );
          } catch (error) {
            capability.screenplayRevisionFailures += 1;
            throw error;
          }
          capability.screenplayRevisionFailures = 0;
          capability.screenplayQualityCheckRequired = result.changed;
          const currentEpisode = await refreshScreenplayCapability(
            capability,
            creativeDocuments,
            arguments_.episodeNumber,
          );
          return {
            ...result,
            currentEpisode,
          };
        }),
    );
    server.registerTool(
      'screenplay.save_episode',
      {
        description:
          '仅在当前可见主 Agent 已加载 screenplay-writing 技能并调用一次 screenplay.get_context 后使用。用于首次创建、增删或重排场景/元素、整体重写；普通局部修改使用 screenplay.revise_episode。保留正式故事线因果事实，按观众观看顺序提交某一集完整可读、可表演的文学剧本。场数由目标时长和戏剧功能决定，不设固定四场或六场上限。每场提供唯一 sceneKey 和 storylineEventKeys，并具备进入状态、目标、阻力、行动与反作用、转折、可观察结果和退出状态；支持一个事件跨多场或一场承载多个连续事件。每场包含可见动作、自然可表演对白、结构化内外景、地点和时段，并使用正式 characterKey 标记对白和表演人物。保留正式上游锁定的故事事实与结局；逐场填写独立的 objective、obstacle、turn、outcome，并使 summary、entryText、exitText 与本场实际元素一致，不能提前复制事件最终结果。只允许使用 informationBoundary 和 Canon Revision 中当前集可用的信息，严禁提前写入后续集首次揭示的事实、证据、道具或关系变化。文学剧本不得混入景别、运镜、分镜或生成提示词。保存后立即形成版本化正式创作文档并返回 currentEpisode，随后必须先调用 screenplay.check_quality 审查实际保存版本，工具层会阻止连续保存未质检版本；不创建后台任务、子 Agent、待确认候选，也不创建下一集或其他集。有效返修可以继续，每次版本使用不同且稳定的 changeKey。',
        inputSchema: screenplaySaveEpisodeArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          assertScreenplaySaveAvailable(capability.screenplayQualityCheckRequired);
          const context = capability.screenplayContext;
          if (context === null) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_CONTEXT_REQUIRED',
              '请先调用一次 screenplay.get_context 读取本轮正式剧本上下文。',
            );
          }
          if (context.episodeNumber !== arguments_.episodeNumber) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_EPISODE_MISMATCH',
              `本轮读取的是第 ${String(context.episodeNumber)} 集，不能保存第 ${String(arguments_.episodeNumber)} 集。`,
            );
          }
          const result = await mainAgentScreenplay.saveEpisode(
            arguments_,
            context.expectedCurrentVersionId,
          );
          capability.screenplayQualityCheckRequired = result.changed;
          const currentEpisode = await refreshScreenplayCapability(
            capability,
            creativeDocuments,
            arguments_.episodeNumber,
          );
          return {
            ...result,
            currentEpisode,
          };
        }),
    );
    const inspectScreenplayQuality = async (signal: AbortSignal) => {
      // SDK extra.signal also aborts on transport close. Only an explicit
      // cancellation or stopping the user task should cancel shared work.
      signal.throwIfAborted();
      const episodeNumber = capability.screenplayContext?.episodeNumber;
      if (episodeNumber === undefined) {
        throw new ProjectAgentToolError(
          'SCREENPLAY_CONTEXT_REQUIRED',
          '请先读取本集上下文并保存正式剧本，再执行质量检查。',
        );
      }
      const context = await creativeDocuments.readSeriesContext();
      const reviewedSources = writingSourceFingerprint(context);
      const allEvents = context.storylines
        .flatMap((document) => document.current.content.events)
        .toSorted(
          (left, right) =>
            left.episodeNumber - right.episodeNumber ||
            left.sequenceInEpisode - right.sequenceInEpisode,
        );
      const episodeWorldOrdinal = Math.max(
        0,
        allEvents.filter((event) => event.episodeNumber <= episodeNumber).length - 1,
      );
      const knowledge = await storyKnowledge.getSnapshot({
        worldOrdinal: episodeWorldOrdinal,
      });
      const current = context.screenplays.find(
        (document) => document.current.content.episodeNumber === episodeNumber,
      );
      if (current === undefined) {
        throw new ProjectAgentToolError(
          'SCREENPLAY_EPISODE_REQUIRED',
          `第 ${String(episodeNumber)} 集还没有正式剧本，无法检查。`,
        );
      }
      const editable = createEditableCreativeScreenplayEpisode(current);
      capability.screenplayContext = {
        editableContent: editable.editableContent,
        episodeNumber,
        expectedCurrentVersionId: editable.versionId ?? null,
        revisionTargets: editable.revisionTargets,
      };
      const episodeFindings = context.screenplayQuality.findings.filter(
        (finding) => finding.episodeNumber === episodeNumber,
      );
      const episodeReport = context.screenplayQuality.episodeReports.find(
        (report) => report.episodeNumber === episodeNumber,
      );
      const sourceReviewRequired = episodeFindings.some((finding) =>
        ['SCREENPLAY_DEPENDENCY_STALE', 'SCREENPLAY_UPSTREAM_DEPENDENCY_STALE'].includes(
          finding.code,
        ),
      );
      const blockedByScope =
        episodeFindings.some(
          (finding) => finding.code === 'SCREENPLAY_UPSTREAM_DEPENDENCY_STALE',
        ) &&
        capability.task !== undefined &&
        capability.task !== null &&
        !['story', 'characters', 'storyline'].some((domain) =>
          capability.task!.intent.writeDomains.includes(domain as RuntimeTaskDomain),
        );
      const repairRequired =
        episodeFindings.some((finding) => finding.severity !== 'P2') ||
        episodeReport?.status !== 'ready';
      if (blockedByScope) capability.screenplaySourceBlocked.add(episodeNumber);
      else capability.screenplaySourceBlocked.delete(episodeNumber);
      let editorial: ScreenplayEditorialReview | undefined;
      if (!repairRequired && this.#reviewScreenplay) {
        // Review the actual saved version in a fresh model context. Re-reading
        // the same version reuses its review; every edit requires a new one.
        const reviewKey = JSON.stringify([
          context.project,
          current.current.versionId,
          context.story?.current.versionId,
          context.characters?.current.versionId,
          context.characterRelationships?.current.versionId,
          context.storylines.map((document) => document.current.versionId),
          capability.modelSelection,
          capability.task?.userMessage,
        ]);
        editorial = capability.editorialReviews.get(reviewKey);
        if (!editorial) {
          let pending = capability.pendingEditorialReviews.get(reviewKey);
          if (!pending) {
            pending = this.#reviewScreenplay({
              context,
              request: capability.task?.userMessage ?? '审读当前正式剧本，保持上游设定与作品形态。',
              episodeNumber,
              selection: capability.modelSelection,
              signal,
            })
              .then((review) => {
                signal.throwIfAborted();
                capability.editorialReviews.set(reviewKey, review);
                return review;
              })
              .finally(() => {
                capability.pendingEditorialReviews.delete(reviewKey);
              });
            capability.pendingEditorialReviews.set(reviewKey, pending);
          }
          editorial = await pending;
        }
      }
      signal.throwIfAborted();
      if (writingSourceFingerprint(await creativeDocuments.readSeriesContext()) !== reviewedSources)
        throw new ProjectAgentToolError(
          'CONFLICT',
          '审读期间正式来源已变化，当前结果不能用于验收或自动返修。',
        );
      capability.screenplayQualityCheckRequired = false;
      const editorialScores = editorial
        ? [
            editorial.dramaticDrive,
            editorial.characterVoice,
            editorial.causality,
            editorial.endingPayoff,
            editorial.pacing,
            editorial.specificity,
          ]
        : [];
      const timingReviewPending =
        !repairRequired &&
        editorial?.durationSupport === 'uncertain' &&
        editorial.criticalProblems.length === 0 &&
        editorial.canonConflicts.length === 0 &&
        editorialScores.every((score) => score >= 3) &&
        editorialScores.reduce((sum, score) => sum + score, 0) >= 24;
      return {
        ...(editorial ? { editorial } : {}),
        episodeNumber,
        reviewedVersionId: current.current.versionId,
        reviewedVersion: current.current.versionNumber,
        episodeAccepted:
          !repairRequired &&
          editorial?.accepted === true &&
          editorial.durationSupport === 'supported',
        acceptanceScope: 'literary_draft',
        performedDurationVerified: false,
        timingReviewPending,
        repairRequired: repairRequired || (editorial?.accepted === false && !timingReviewPending),
        structuralAccepted: !repairRequired,
        sourceReviewRequired,
        blockedByScope,
        episodeReport,
        episodeFindings,
        currentEpisode: summarizeEditableScreenplayEpisode(editable),
        repairTargets: summarizeEditableScreenplayEpisode(editable).scenes,
        nextRequiredAction: blockedByScope
          ? '本次正文已保存并完成可执行的检查，但上游来源待复核且超出本轮写入范围。报告实际修改与待复核缺项，不宣称质量通过；不要继续读取或改写上游，不重复生成、保存或审读同一版本。'
          : sourceReviewRequired
            ? '先核对来源链：按故事→人物及关系→故事线→剧本修复已报告的过期环节。正文一致时保留草稿全文并保存有依据的来源复核版本，不要为清除来源问题重写正文；之后重新检查。实际内容矛盾仍须在授权范围内修正。'
            : repairRequired || editorial?.accepted === false
              ? timingReviewPending
                ? '已保存初稿，但目标时长的内容依据尚不确定。明确报告需试读或分镜计时；不要为得到通过反复重跑审读、添加停顿或声明秒数。'
                : '根据问题证据合并返修实际正文；begin_draft 复制当前正式版本并返回准确原文，read_draft 可读取草稿全文。不要为了时长标签反复扩写。'
              : editorial?.accepted === true && editorial.durationSupport === 'supported'
                ? '交付已保存的文学初稿，说明内容容量经过审读，但实际全片时长尚未通过试读或分镜计时验证，不承诺精确成片秒数。'
                : '已保存初稿，但缺少独立的剧情容量审读，不能宣布质量或目标时长达标。准确说明尚待审读，不反复保存相同内容。',
        globalFindings: context.screenplayQuality.findings.filter(
          (finding) => finding.episodeNumber === null,
        ),
        canon: compactStoryKnowledgeForScreenplay(knowledge.snapshot),
        coverage: context.screenplayQuality.coverage,
        status: context.screenplayQuality.status,
        // Ledger evidence repeats entire scenes for each state change.
        // Keep the transitions; exact repair evidence is already in findings
        // and the full saved text is available from the resumable draft.
        ledgers: context.screenplayQuality.ledgers
          .filter((ledger) => ledger.episodeNumber === episodeNumber)
          .map(({ sceneKey, kind, before, after }) => ({ sceneKey, kind, before, after })),
      };
    };
    const checkScreenplayQuality = () =>
      boundedReview(
        inspectScreenplayQuality,
        AbortSignal.any([capability.abort.signal, requestSignal]),
      );
    server.registerTool(
      'screenplay.check_quality',
      {
        description:
          '这是耗时的完整模型审查；查询场景数量、顺序或交替请用 screenplay.list_scenes，不要为普通内容查询启动审查。审查刚刚保存的正式剧本版本，而不是保存前草稿。返回当前集的对白粗估范围、未计时部分、剧情容量审读、问题证据和 repairTargets 场景索引。需要返修时 begin_draft 会复制这份正式正文并返回准确原文；read_draft 可按需读取全文，质检不重复回传整篇剧本。当前集 P0/P1 必须修复并重检；P2 线索交由独立审稿核实，确认实质问题才返修。episodeReport.status=ready 只代表结构检查通过，仍需独立审稿接受。全剧未写完是全局覆盖问题，不阻止单集验收。只有 episodeAccepted=true 才能报告文学初稿通过，不能据此宣称全片分钟数已验证。timingReviewPending=true 时交付已有稿并说明待试读或分镜计时，不反复扩写或重跑审读。',
        inputSchema: {},
      },
      async () => runTool(checkScreenplayQuality),
    );
    const creationTask = (input: { regenerate: boolean }): InternalCreationTask => {
      if (
        (!this.#internalWriting &&
          !this.#internalDirector &&
          !this.#internalImagePrompt &&
          !this.#internalProductionDesign &&
          !this.#internalCharacterVisual) ||
        !capability.task ||
        !capability.projectId
      )
        throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部创作服务尚未就绪。');
      return {
        projectId: capability.projectId,
        parentTaskId: capability.task.runId,
        selection: capability.modelSelection,
        instruction: capability.task.userMessage,
        originalRequest: capability.task.userMessage,
        regenerate: input.regenerate,
        signal: AbortSignal.any([capability.abort.signal, requestSignal]),
      };
    };
    server.registerTool(
      'character_visual.develop',
      {
        description:
          '内部建立整套人物视觉或局部修改一个人物的身份、装造。用户原话由宿主注入，不传 instruction 或正文。已有设计传准确人物和 fields，明确完整复核才用 rewriteWhole；首次整套设计省略人物和字段，媒介继承项目。内部读取正式事实、创作审读、编译各图片用途并保存；无需预读全文或逐字段拼装。其他人物和手工提示词保留，受影响手工提示词标待复核。只写文字设计，不生成或确认图片。仅调整单张构图光线用 prepare_prompt。',
        inputSchema: developCharacterVisualSchema,
      },
      (input) =>
        runTool(async () => {
          if (!this.#internalCharacterVisual)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部人物视觉服务尚未就绪。');
          return this.#internalCharacterVisual.develop(creationTask(input), input);
        }),
    );
    server.registerTool(
      'production_design.develop',
      {
        description:
          '内部创建或修改一个地点、道具或单场制作状态。只传 kind、准确名称或集场号；已有设计局部修改指定 fields，局部人物/道具状态指定 subject；完整复核一个对象使用 rewriteWhole。用户要求由宿主注入，不传 instruction 或正文参数；内部一次读取正式资料、受控创作、事实审读及保存，不必预读全文或拼装字段。其他对象、字段及主体由代码保留。只写正式文字设计，不生成媒体。',
        inputSchema: developProductionDesignSchema,
      },
      (input) =>
        runTool(async () => {
          if (!this.#internalProductionDesign)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部制作设计服务尚未就绪。');
          return this.#internalProductionDesign.develop(creationTask(input), input);
        }),
    );
    server.registerTool(
      'media_generation.prepare_image_prompt',
      {
        description:
          '内部准备并保存场景、道具或指定首尾帧的英文图片提示词。只传目标、集场镜头范围或道具名称，可选现有图片预设名称；用户要求由系统注入。内部读取正式设计、版本和工作流能力，无需主 Agent 预读全文或编写提示词。缺少正式资料时返回具体缺项。只保存可追溯的文字准备记录，未绑定参考图、未生成图片；不能凭准备记录直接宣称已生成或已采用。',
        inputSchema: prepareImagePromptSchema,
      },
      (input) =>
        runTool(async () => {
          if (!this.#internalImagePrompt)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部图片提示词服务尚未就绪。');
          return this.#internalImagePrompt.prepare(creationTask(input), input);
        }),
    );
    server.registerTool(
      'director.prepare_shot_prompt',
      {
        description:
          '为一个正式镜头内部编写并保存英文视频提示词。只传集、场、镜头编号和要求，可选视频预设名称；内部读取本镜动作、首尾帧元数据和现有工作流能力，绑定版本，无需预读工作台或手写提示词。缺少正式帧或规格时先返回缺项，不循环生成。只保存文字，不确认、不生成视频。',
        inputSchema: prepareDirectorPromptSchema,
      },
      (input) =>
        runTool(async () => {
          if (!this.#internalDirector)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部导演提示词服务尚未就绪。');
          return this.#internalDirector.prepare(creationTask(input), input);
        }),
    );
    server.registerTool(
      'story.develop',
      {
        description:
          '按用户要求创建或优化正式故事。只传要求；指定 episodeNumber 时只改该集大纲，保留其他集与全局设定。内部读取正式资料、受控创作、校验和保存，无需先读全文或逐字段建草稿。',
        inputSchema: developStorySchema,
      },
      (input) => runTool(async () => this.#internalWriting!.story(creationTask(input), input)),
    );
    server.registerTool(
      'characters.develop',
      {
        description:
          '内部读取正式故事，为人物与关系建立或优化完整设计。只传要求；指定 character 名称时必须用 fields 明确用户要求修改的字段，内部输出只能包含这些字段，关系及其他人物保留。首次整套设计不填 character。无需先读人物包或逐字段写入，不生成图片。',
        inputSchema: developCharactersSchema,
      },
      (input) => runTool(async () => this.#internalWriting!.characters(creationTask(input), input)),
    );
    server.registerTool(
      'storyline.develop_episode',
      {
        description:
          '为指定集创建或优化正式故事线。内部一次读取本集故事、人物关系、前集衔接和当前事件，编写状态与知情变化并校验保存。首次只传集号与要求；已有故事线局部修改使用 events（事件标题或键）和 fields，内部强制保留其他事件与字段。明确整集重写才用 rewriteWhole=true。不必预读全文或逐条填写事件。',
        inputSchema: developStorylineSchema,
      },
      (input) => runTool(async () => this.#internalWriting!.storyline(creationTask(input), input)),
    );
    server.registerTool(
      'screenplay.develop',
      {
        description:
          '按集创作剧本或优化已有剧本；指定 sceneNumber 时仅改已有这一场。内部取齐正式故事、人物知情范围、故事线、原文和前后场衔接，创作、保存并检查正式版本；有可靠证据且范围允许时内部最多返修一次，再审读实际保存版本。自动返修停止时不要重启同一任务。只传集号、可选场次、要求，无需 get_context、建草稿或手写正文。首次按集生成；不生成图片视频。',
        inputSchema: developScreenplaySchema,
      },
      (input) =>
        runTool(async () => {
          const task = creationTask(input);
          if (capability.screenplaySourceBlocked.has(input.episodeNumber))
            throw new ProjectAgentToolError(
              'SOURCE_REVIEW_OUTSIDE_SCOPE',
              '本场已保存，上游来源待复核且超出本轮范围。不要再次生成；请报告已完成内容和待复核缺项。',
            );
          if (capability.screenplayRepairStopped.has(input.episodeNumber))
            throw new ProjectAgentToolError(
              'REPAIR_LIMIT_REACHED',
              '本集内部返修已停止，不能在同一任务重新生成；请报告已保存内容与具体待解决问题。',
            );
          assertScreenplaySaveAvailable(capability.screenplayQualityCheckRequired);
          const writingContext = await loadScreenplayContext(
            capability,
            creativeDocuments,
            storyKnowledge,
            input.episodeNumber,
          );
          const sceneKey =
            input.sceneNumber === undefined
              ? undefined
              : capability.screenplayContext?.editableContent?.scenes[input.sceneNumber - 1]
                  ?.sceneKey;
          if (input.sceneNumber !== undefined && !sceneKey)
            throw new ProjectAgentToolError('NOT_FOUND', '指定场次不存在，未调用模型。');
          const result = await runInternalScreenplayWorkflow({
            ...(sceneKey ? { sceneKey } : {}),
            create: async () => {
              const saved = await this.#internalWriting!.screenplay(task, input, writingContext);
              capability.screenplayQualityCheckRequired = saved.changed !== false;
              return saved;
            },
            review: async () => {
              try {
                await refreshScreenplayCapability(
                  capability,
                  creativeDocuments,
                  input.episodeNumber,
                );
                return compactInternalScreenplayQuality(await checkScreenplayQuality());
              } catch (error) {
                capability.screenplayQualityCheckRequired = true;
                throw error;
              }
            },
            repair: async (feedback) => {
              const fresh = await loadScreenplayContext(
                capability,
                creativeDocuments,
                storyKnowledge,
                input.episodeNumber,
              );
              const saved = await this.#internalWriting!.screenplay(task, input, fresh, feedback);
              capability.screenplayQualityCheckRequired = saved.changed !== false;
              return saved;
            },
          });
          if (result.automaticRepairStopped === true)
            capability.screenplayRepairStopped.add(input.episodeNumber);
          return result;
        }),
    );
    server.registerTool(
      'script.get_scene',
      {
        description:
          '按 scriptSceneId 或 sceneContractId 读取一场已采用正式剧本的节拍、顺序化动作/对白/表演、制作提示和对白互动。sceneId 必须来自剧情或剧本工具。',
        inputSchema: scriptGetSceneArgumentsSchema.shape,
      },
      async ({ sceneId }) =>
        runTool(() => {
          if (capability.screenplayContext !== null) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_CONTEXT_ALREADY_LOADED',
              '本轮 screenplay.get_context 已返回全部场景的完整可编辑元素；不要逐场重复读取。',
            );
          }
          return queries.getScriptScene(sceneId);
        }),
    );
    server.registerTool(
      'storyboard.get_status',
      {
        description:
          '读取当前项目正式分镜的整体进度、历史版本数量、阻塞和下一步，以及当前正式镜头计划与项目/单集目标时长的差额、未制作场次和剧本版本变化。用户询问分镜做到哪了、还缺什么或是否能进入生成时调用。任务完成不等于目标时长或作品质量通过；必须结合timing说明差额，不能靠同比例拉长镜头凑数。计划秒数不是实测片长。',
        inputSchema: {},
      },
      async () => runTool(() => queries.getStoryboardStatus()),
    );
    server.registerTool(
      'production.prepare_directing_prerequisites',
      {
        description:
          '用户已要求进入导演制作阶段时调用，读取并检查正式剧本、人物和制作来源，返回可设计的集数、场数与来源版本。复用当前正式内容，不重新创作剧本；旧版项目会准备所需制作发布资料。不生成图片或视频。confirmed 必须为 true；已有用户授权不需反复确认。',
        inputSchema: productionPrepareDirectingArgumentsSchema.shape,
      },
      async () => runTool(() => productionPreparation.prepare()),
    );
    server.registerTool(
      'directing.get_scene',
      {
        description:
          '读取某一场当前的导演设计候选状态。使用普通集数和场次，不需要任何内部 ID。用户询问这一场准备怎么拍、候选是否完成或有哪些待确认导演想法时调用。',
        inputSchema: directingSceneArgumentsSchema.extend({
          waitForCompletion: z
            .boolean()
            .optional()
            .describe('true：宿主等待本次候选任务结束；不读取整场制作任务。'),
        }).shape,
      },
      async ({ episodeNumber, sceneNumber, waitForCompletion }) =>
        runTool(() =>
          directing.getScene(
            { episodeNumber, sceneNumber },
            waitForCompletion
              ? AbortSignal.any([capability.abort.signal, requestSignal])
              : undefined,
          ),
        ),
    );
    server.registerTool(
      'directing.start_scene_design',
      {
        description:
          '仅当用户明确要求设计、调整或重做某一场的导演表达，并且希望先看候选、逐步确认时调用。按普通集数和场次启动受限导演子 Agent，宿主等待本次候选任务结束并返回真实问题，不需要模型轮询；每次用户请求只启动一次，不能用整场任务查询/取消工具代替候选任务。结果只进入右侧待确认，不会自动写入正式方案。若用户授权 AI 自动完成、自动采用或不要手工操作，改用 storyboard.autonomously_remake_scene。',
        inputSchema: directingStartSceneArgumentsSchema.extend({
          instruction: directingStartSceneArgumentsSchema.shape.instruction
            .optional()
            .describe(
              '省略：宿主直接传入本次用户原话。仅旧会话没有任务记录时使用，不要改写或扩写用户要求。',
            ),
          directingScope: z
            .enum(['auto', 'full', 'staging_descriptions', 'staging_spatial'])
            .describe(
              '只改走位文字且空间起终点完全不变用 staging_descriptions；修复锚点归属、门内门外区分或路线起终点时必须用 staging_spatial，局部不是只改文字。新建或完整重建用 full，其他用 auto。局部范围不允许降为文字修饰或扩大重建。',
            ),
        }).shape,
      },
      async ({ episodeNumber, instruction, sceneNumber, directingScope }) =>
        runTool(async () =>
          directing.startScene(
            { episodeNumber, sceneNumber },
            productionCreatorInstruction(
              capability.task,
              capability.task ? '' : (instruction ?? ''),
            ),
            await this.#resolveStoryAgentProvider(capability),
            directingScope,
            AbortSignal.any([capability.abort.signal, requestSignal]),
            claimCandidateDispatch('directing.get_scene'),
          ),
        ),
    );
    server.registerTool(
      'directing.review_scene_candidate',
      {
        description:
          '仅当用户明确表示采用或放弃某一场当前待确认的导演方案时调用。使用普通集数和场次定位候选，并由 Kernel 复核；不能因为生成完成而自动采用。',
        inputSchema: directingReviewSceneArgumentsSchema.shape,
      },
      async ({ decision, episodeNumber, sceneNumber }) =>
        runTool(() => directing.reviewScene({ episodeNumber, sceneNumber }, decision)),
    );
    server.registerTool(
      'storyboard.get_scene',
      {
        description:
          '按普通集数和场次读取正式分镜。创作任务默认只返回数量、时长、连续性与发布状态摘要，业务工具内部读取完整作品，不要在自动制作前重复预读。只读审查或 tool.load(detail=true) 展开制作细节后返回镜头、表演、声音、关键画面等详情。episodeNumber 可省略，此时 sceneNumber 为全剧正式场景顺序；指定时为该集内场次。',
        inputSchema: storyboardGetSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, sceneNumber }) =>
        runTool(() =>
          queries.getStoryboardScene(
            { episodeNumber, sceneNumber },
            capability.creationToolsEnabled &&
              capability.task !== undefined &&
              capability.task.intent.writeDomains.length > 0 &&
              !capability.detailedToolDomains.has('production'),
          ),
        ),
    );
    server.registerTool(
      'storyboard.get_shot_candidate',
      {
        description:
          '读取某一场当前正在生成或等待确认的分镜候选。使用普通集数和场次；用户询问刚才的镜头方案、候选完成没有或想先看看分镜时调用。',
        inputSchema: directingSceneArgumentsSchema.extend({
          waitForCompletion: z
            .boolean()
            .optional()
            .describe('true：宿主等待本次候选任务结束；不读取整场制作任务。'),
        }).shape,
      },
      async ({ episodeNumber, sceneNumber, waitForCompletion }) =>
        runTool(() =>
          directing.getSceneShots(
            { episodeNumber, sceneNumber },
            waitForCompletion
              ? AbortSignal.any([capability.abort.signal, requestSignal])
              : undefined,
          ),
        ),
    );
    server.registerTool(
      'storyboard.start_scene_shots',
      {
        description:
          '生成或修改一场戏的文字分镜／镜头方案候选：把正式剧本和已采用导演方案转成镜头顺序、景别、机位、动作与对白覆盖、每镜起止状态及连续性。用户从剧本开始做文字分镜时使用此工具，无需已有正式镜头表。只传集数、场次；内部读取正式资料，宿主等待结果。不生成图片或视频，不自动采用。仅在已有正式镜头表上安排画板密度或关键画面才用 start_scene_board。每次用户请求只启动一次；授权自动采用并完成下游时用 autonomously_remake_scene。',
        inputSchema: sceneCandidateStartArgumentsSchema.shape,
      },
      async ({ episodeNumber, instruction, sceneNumber }) =>
        runTool(async () =>
          directing.startSceneShots(
            { episodeNumber, sceneNumber },
            productionCreatorInstruction(
              capability.task,
              capability.task ? '' : (instruction ?? ''),
            ),
            await this.#resolveStoryAgentProvider(capability),
            AbortSignal.any([capability.abort.signal, requestSignal]),
            claimCandidateDispatch('storyboard.get_shot_candidate'),
          ),
        ),
    );
    server.registerTool(
      'storyboard.autonomously_remake_scene',
      {
        description:
          '用户已授权自动完成、设计或重做某一场的文字制作，并允许自动采用时调用，一次请求只调用一次。首次完成、取消后继续或失败恢复用 restartFrom=continue，程序核对版本并从缺失或过期阶段接续，保留有效成果。用户明确修改导演表达用 directing，修改镜头数量、内容、表演、摄影或声音用 shots，只修改文字关键画面用 storyboard_panels。明确指定阶段时，过期上游会返回缺项并停止，不能改用 continue 或更早阶段绕过原始保留范围；自动补齐下游、采用通过校验的文字方案、检查连续性并保存文字时间轴。不会生成图片或视频。宿主等待任务终态，不消耗模型步骤轮询；用户仍可输入并排队。运行中的同一任务用 get_scene_task 的 waitForCompletion=true 继续等待，不重新启动。返回 completed 后读取正式结果。超过等待时限返回真实后台进度，不代表失败。',
        inputSchema: storyboardAutonomousRemakeSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, instruction, restartFrom, sceneNumber, directingScope }) =>
        runTool(async () => {
          const taskRunId = capability.task?.runId;
          return directing.autonomouslyRemakeScene(
            { episodeNumber, sceneNumber },
            productionCreatorInstruction(
              capability.task,
              capability.task ? '' : (instruction ?? ''),
            ),
            await this.#resolveStoryAgentProvider(capability),
            restartFrom === 'continue' ? null : restartFrom,
            AbortSignal.any([capability.abort.signal, requestSignal]),
            directingScope,
            (scriptSceneId) => {
              if (taskRunId === undefined) return true;
              const key = `${taskRunId}:${scriptSceneId}`;
              const candidateQuery = capability.sceneCandidateDispatches.get(key);
              if (candidateQuery)
                throw new ProjectAgentToolError(
                  'SCENE_ALREADY_DISPATCHED',
                  `本轮已派发候选任务，不能改用整场制作重新生成。只用 ${candidateQuery} 读取本次候选结果，不要查询或取消历史整场任务。`,
                );
              if (capability.sceneTaskDispatches.has(key)) return false;
              capability.sceneTaskDispatches.add(key);
              for (const refresh of capability.toolScopeRefreshers) refresh();
              return true;
            },
          );
        }),
    );
    server.registerTool(
      'storyboard.get_scene_task',
      {
        description:
          '读取指定集、场的自动文字制作任务真实进度、当前阶段及失败原因。仅查询进度时 waitForCompletion=false；已授权完成任务但前次宿主等待到时限时，用 true 继续等待同一后台任务，不能重新启动。等待由宿主执行，不需要模型轮询。只有 completed 才表示文字流程完成，图片视频另行生成。',
        inputSchema: directingSceneArgumentsSchema.extend({
          waitForCompletion: z
            .boolean()
            .optional()
            .describe('true：继续等待当前耐久任务到终态或等待时限；省略或 false：立即读取进度。'),
        }).shape,
      },
      async ({ waitForCompletion, ...locator }) =>
        runTool(() =>
          directing.getSceneTask(
            locator,
            waitForCompletion
              ? AbortSignal.any([capability.abort.signal, requestSignal])
              : undefined,
          ),
        ),
    );
    server.registerTool(
      'storyboard.cancel_scene_task',
      {
        description:
          '用户明确要求停止指定场的自动文字制作时调用。停止后续执行，保留已保存的导演、镜头和文字分镜版本。',
        inputSchema: directingSceneArgumentsSchema.shape,
      },
      async (locator) => runTool(() => directing.cancelSceneTask(locator)),
    );
    server.registerTool(
      'storyboard.review_scene_shot_candidate',
      {
        description:
          '仅当用户明确表示采用或放弃某一场当前待确认的分镜方案时调用。使用普通集数和场次定位，由 Kernel 复核并一次性更新全部正式镜头。',
        inputSchema: directingReviewSceneArgumentsSchema.shape,
      },
      async ({ decision, episodeNumber, sceneNumber }) =>
        runTool(() => directing.reviewSceneShots({ episodeNumber, sceneNumber }, decision)),
    );
    server.registerTool(
      'storyboard.get_panel_candidate',
      {
        description:
          '读取某一场正在生成或等待确认的关键画面方案。用户询问刚才那版分镜草图、关键画面是否完成或想先看看画板时调用；使用普通集数和场次。',
        inputSchema: directingSceneArgumentsSchema.extend({
          waitForCompletion: z
            .boolean()
            .optional()
            .describe('true：宿主等待本次候选任务结束；不读取整场制作任务。'),
        }).shape,
      },
      async ({ episodeNumber, sceneNumber, waitForCompletion }) =>
        runTool(() =>
          directing.getSceneBoard(
            { episodeNumber, sceneNumber },
            waitForCompletion
              ? AbortSignal.any([capability.abort.signal, requestSignal])
              : undefined,
          ),
        ),
    );
    server.registerTool(
      'storyboard.start_scene_board',
      {
        description:
          '在已采用且有效的正式镜头表上，安排每镜的文字关键画面、画板密度和时间点，生成画板候选。前提是已有正式镜头顺序；本工具保持镜头顺序、景别、机位及动作设计，不负责新建镜头方案。用户要从剧本生成完整文字分镜、设计镜头或起止状态时用 start_scene_shots。“先看候选、不自动采用”是这两个工具共有的保存方式，不能据此选择画板。只传集数、场次；内部读取资料并等待结果，不生成图片或视频，不自动采用。每次用户请求只启动一次；授权自动采用并完成下游时用 autonomously_remake_scene。',
        inputSchema: sceneCandidateStartArgumentsSchema.shape,
      },
      async ({ episodeNumber, instruction, sceneNumber }) =>
        runTool(async () =>
          directing.startSceneBoard(
            { episodeNumber, sceneNumber },
            productionCreatorInstruction(
              capability.task,
              capability.task ? '' : (instruction ?? ''),
            ),
            await this.#resolveStoryAgentProvider(capability),
            AbortSignal.any([capability.abort.signal, requestSignal]),
            claimCandidateDispatch('storyboard.get_panel_candidate'),
          ),
        ),
    );
    server.registerTool(
      'storyboard.review_scene_board_candidate',
      {
        description:
          '仅当用户明确表示采用或放弃某一场当前待确认的分镜板或关键画面方案时调用。使用普通集数和场次定位，由 Kernel 复核并一次性更新正式 Panel 与 Timing。',
        inputSchema: directingReviewSceneArgumentsSchema.shape,
      },
      async ({ decision, episodeNumber, sceneNumber }) =>
        runTool(() => directing.reviewSceneBoard({ episodeNumber, sceneNumber }, decision)),
    );
    server.registerTool(
      'storyboard.check_scene_continuity',
      {
        description:
          '当用户要求检查某一场已采用的正式分镜板是否有人物装造、动作、视线、道具、光线、画面方向或声音跳变时调用。只检查 Kernel 中已采用的正式内容，不检查聊天或待确认候选。',
        inputSchema: directingStartSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, instruction, sceneNumber }) =>
        runTool(() => directing.checkSceneContinuity({ episodeNumber, sceneNumber }, instruction)),
    );
    server.registerTool(
      'generation.get_scene_readiness',
      {
        description:
          '读取某一场最近一次生成准备结果。用户追问这场戏目前能否出图或出视频、还缺什么、已经准备了多少关键画面和镜头视频时调用；使用普通集数和场次。',
        inputSchema: directingSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, sceneNumber }) =>
        runTool(() => directing.getSceneMediaGeneration({ episodeNumber, sceneNumber })),
    );
    server.registerTool(
      'generation.prepare_scene',
      {
        description:
          '当用户希望把某一场已采用的正式分镜整理成可交给图片或视频生成服务的规格，或者首次询问这场是否已经具备生成条件时调用。它会检查最新正式镜头、分镜板和连续性，只准备规格，不会调用外部生成服务。',
        inputSchema: directingStartSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, instruction, sceneNumber }) =>
        runTool(() =>
          directing.prepareSceneMediaGeneration({ episodeNumber, sceneNumber }, instruction),
        ),
    );
    server.registerTool(
      'generation.read_scene_specifications',
      {
        description:
          '按页读取某场已保存的真实文字生成规格，包括导演与动作意图、完整图片／视频／声音提示、人物地点道具设计、参考槽、计划帧数和缺项。总结提示词或解释参考如何进入镜头前读取；只读，不启动生成。默认读取镜头视频规格，分页避免重复传全场大型上下文。',
        inputSchema: directingSceneArgumentsSchema.extend({
          page: z.number().int().min(1).max(10000).default(1),
          pageSize: z.number().int().min(1).max(3).default(1),
          kind: z.enum(['all', 'panel_image', 'shot_video']).default('shot_video'),
        }).shape,
      },
      async ({ episodeNumber, sceneNumber, page, pageSize, kind }) =>
        runTool(() =>
          directing.readSceneGenerationSpecifications(
            { episodeNumber, sceneNumber },
            page,
            pageSize,
            kind,
          ),
        ),
    );
    server.registerTool(
      'media_generation.get_workspace',
      {
        description:
          '读取当前项目的 ComfyUI 连接、预设、提示词模板和任务状态摘要。开始生成前先读取；追踪任务传 jobId 和 waitSeconds（最多 45 秒），避免反复查询。只有核对某次生成的完整提示词、来源和参考绑定证据时，同时传 jobId 与 includeDetails=true；摘要不等于已核对绑定或图像质量。',
        inputSchema: mediaGenerationGetWorkspaceArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.getAgentWorkspace(input)),
    );
    server.registerTool(
      'media_generation.create_job',
      {
        description:
          '仅当用户明确要求实际生成图片或视频时调用。必须使用工作区中已发布且适配当前对象的 presetVersionId，并提交经过该工作流能力检查、可直接执行的完整英文提示词。人物图先读取 character_visual.get_context 的 imageGenerationTargets，使用其中的 targetId 和 role，不得自行起名；context 中保留 promptId、visualVersionId 和 lookId。人物派生图默认 reference 模式，必须选择检查过的同人物当前视觉／装造版本 characterReferenceCandidateId；省略时仅使用已采用的唯一主三视图。当前优先使用已有模型图生图，系统自动绑定 source_image 或 character_reference 端口，无需先下载新模型；图生图默认 denoise 0.30，保留明确指定的有效参数。只有无图片人物的首次三视图可用 characterGenerationMode: initial_design；禁止派生图退回纯文生图。工作流不支持 negative_prompt 时 negativePrompt 必须为空。参考图或编辑必须按 get_workspace 返回的 inputSlots 为每个图片端口提供 referenceImages，使用同项目素材 artifactId 和真实 sha256；不得复用模板文件名。成功后会由桌面执行器真实提交到 ComfyUI，不是只保存数据。requestKey 在同一用户意图内保持稳定，重试已有失败任务应改用 media_generation.retry_job。',
        inputSchema: mediaGenerationCreateJobArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.createJob(input)),
    );
    server.registerTool(
      'media_generation.cancel_job',
      {
        description:
          '仅当用户明确要求停止某个生成任务时调用；它会同时保存取消状态并请求 ComfyUI 停止当前外部任务。',
        inputSchema: mediaGenerationJobActionArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.cancelJob(input)),
    );
    server.registerTool(
      'media_generation.retry_job',
      {
        description:
          '重试失败、连接待恢复或状态未知的同一个生成任务。它会在原任务下建立新的真实尝试并保留历史，不要通过重复创建任务来冒充重试。',
        inputSchema: mediaGenerationJobActionArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.retryJob(input)),
    );
    server.registerTool(
      'media_generation.adopt_candidate',
      {
        description:
          '仅当用户明确选择某个真实候选，或在发起生成时已明确授权自动采用时调用。把候选登记为版本化正式素材并绑定回人物、场景、道具或分镜；不得仅因任务完成就自行采用。',
        inputSchema: mediaGenerationAdoptCandidateArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.adoptCandidate(input)),
    );
    for (const tool of FLAT_DOCUMENT_TOOLS) {
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: tool.schema },
        async (raw) =>
          runTool(() =>
            capability.drafts.transaction(async () => {
              assertCapabilityActive(capability);
              const input = tool.schema.parse(raw) as Record<string, unknown>;
              const store = capability.drafts;
              if (tool.action === 'read') {
                if (input.draftId === undefined)
                  return {
                    drafts: [...store.drafts.values()]
                      .filter((draft) => draft.domain === tool.domain)
                      .map(draftReceipt),
                  };
                const draft = store.get(input.draftId, tool.domain);
                return { ...draftReceipt(draft), ...draftPositions(draft), content: draft.content };
              }
              if (!capability.allowWrites)
                throw new ProjectAgentToolError('WRITE_NOT_AUTHORIZED', '本轮仅允许读取。');
              if (tool.action === 'begin') {
                if (tool.domain === 'story' || tool.domain === 'cast') {
                  assertOriginalSeriesStage(
                    capability,
                    tool.domain === 'story'
                      ? ['create_story', 'save_world', undefined]
                      : ['save_cast', undefined],
                  );
                }
                if (tool.domain === 'storyline' && !capability.storylineContextRead)
                  throw new ProjectAgentToolError('CONTEXT_REQUIRED', '请先读取本轮故事线上下文。');
                if (tool.domain === 'screenplay') {
                  const writingContext =
                    capability.screenplayContext?.episodeNumber === input.episodeNumber
                      ? undefined
                      : await loadScreenplayContext(
                          capability,
                          creativeDocuments,
                          storyKnowledge,
                          input.episodeNumber as number,
                        );
                  const context = capability.screenplayContext!;
                  const pendingId = capability.screenplayDrafts.get(context.episodeNumber);
                  const pending = pendingId ? store.drafts.get(pendingId) : undefined;
                  if (pending && !pending.result) {
                    store.get(pending.id, tool.domain);
                    return {
                      ...(writingContext ? { writingContext } : {}),
                      ...draftReceipt(pending),
                      ...draftPositions(pending),
                      resumedExistingDraft: true,
                      message:
                        '继续本轮尚未提交的草稿，已写内容完整保留。确实需要从正式底稿重新开始时，先明确丢弃这份草稿。',
                    };
                  }
                  const source = await creativeDocuments.readSeriesContext();
                  const structure = source.project.structure;
                  const draft = store.begin(
                    tool.domain,
                    context.editableContent ?? { episodeNumber: input.episodeNumber, scenes: [] },
                    {
                      expectedCurrentVersionId: context.expectedCurrentVersionId,
                      characters:
                        source.characters?.current.content.characters.map(
                          ({ characterKey, name }) => ({ characterKey, name }),
                        ) ?? [],
                      targetDurationSeconds:
                        structure.kind === 'single'
                          ? structure.targetDurationSeconds
                          : structure.targetEpisodeDurationSeconds,
                      requiredEventKeys:
                        source.storylines
                          .find(
                            (item) => item.current.content.episodeNumber === input.episodeNumber,
                          )
                          ?.current.content.events.map((event) => event.eventKey) ?? [],
                    },
                    input,
                  );
                  capability.screenplayDrafts.set(context.episodeNumber, draft.id);
                  return {
                    ...(writingContext ? { writingContext } : {}),
                    ...draftReceipt(draft),
                    ...draftPositions(draft),
                  };
                }
                const context = await creativeDocuments.readSeriesContext();
                if (tool.domain === 'story')
                  return draftReceipt(
                    store.begin(
                      tool.domain,
                      context.story?.current.content ?? {},
                      {
                        documentId: context.story?.documentId ?? null,
                        versionId: context.story?.current.versionId ?? null,
                      },
                      input,
                    ),
                  );
                if (tool.domain === 'cast')
                  return draftReceipt(
                    store.begin(
                      tool.domain,
                      {
                        ...(context.characters?.current.content ?? {}),
                        relationships:
                          context.characterRelationships?.current.content.relationships ?? [],
                      },
                      {
                        characterVersionId: context.characters?.current.versionId ?? null,
                        relationshipVersionId:
                          context.characterRelationships?.current.versionId ?? null,
                      },
                      input,
                    ),
                  );
                const episodeNumbers = input.episodeNumbers as number[];
                if (new Set(episodeNumbers).size !== episodeNumbers.length)
                  throw new ProjectAgentToolError('VALIDATION_ERROR', '集号不能重复。');
                const selected = context.storylines.filter((document) =>
                  episodeNumbers.includes(document.current.content.episodeNumber),
                );
                if (selected.length !== 0 && selected.length !== episodeNumbers.length)
                  throw new ProjectAgentToolError(
                    'VALIDATION_ERROR',
                    '修改已有集和追加新集请分别建立草稿。',
                  );
                const content = {
                  summary: context.storylines[0]?.current.content.summary,
                  events: selected.flatMap((document) => document.current.content.events),
                };
                return draftReceipt(
                  store.begin(
                    tool.domain,
                    content,
                    {
                      episodeNumbers,
                      expectedEpisodes: episodeNumbers.map((episodeNumber) => ({
                        episodeNumber,
                        versionId:
                          selected.find(
                            (document) => document.current.content.episodeNumber === episodeNumber,
                          )?.current.versionId ?? null,
                      })),
                    },
                    input,
                  ),
                );
              }
              if (tool.action === 'edit') return editDocumentDraft(store, tool, input);
              const draft = store.get(input.draftId, tool.domain);
              if (tool.action === 'discard') {
                if (draft.busy)
                  throw new ProjectAgentToolError('DRAFT_BUSY', '草稿正在提交，不能丢弃。');
                store.drafts.delete(draft.id);
                return { discarded: true, formalSaved: false };
              }
              if (draft.result) return { ...draft.result, ...draftReceipt(draft) };
              if (draft.busy)
                throw new ProjectAgentToolError('DRAFT_BUSY', '草稿正在提交，请等待结果。');
              draft.busy = true;
              try {
                const content = validateDocumentDraft(draft);
                let result: Record<string, unknown>;
                const metadata = {
                  changeKey: draft.changeKey,
                  changeSummary: draft.instruction.slice(0, 1000),
                };
                if (tool.domain === 'story') {
                  const base = draft.base as {
                    documentId: string | null;
                    versionId: string | null;
                  };
                  assertOriginalSeriesStage(
                    capability,
                    base.documentId ? ['save_world', undefined] : ['create_story'],
                  );
                  const storyContent = storyDocumentContentSchema.parse(content);
                  if (base.documentId) {
                    const changes = {
                      ...storyContent,
                      ...(storyContent.world === null ? { world: undefined } : {}),
                    };
                    result = await creativeDocuments.patchStory(
                      storyPatchArgumentsSchema.parse({
                        ...metadata,
                        documentId: base.documentId,
                        expectedCurrentVersionId: base.versionId,
                        changes,
                      }),
                    );
                  } else {
                    result = await creativeDocuments.writeStory(
                      storyWriteArgumentsSchema.parse({
                        ...metadata,
                        expectedCurrentVersionId: null,
                        content: storyContent,
                      }),
                    );
                  }
                  capability.seriesStoryExists = true;
                  capability.seriesWorldMissing = storyContent.world === null;
                  capability.seriesContinuityCheckRequired = true;
                } else if (tool.domain === 'cast') {
                  assertOriginalSeriesStage(capability, ['save_cast', undefined]);
                  const base = draft.base as {
                    characterVersionId: string | null;
                    relationshipVersionId: string | null;
                  };
                  result = await creativeDocuments.writeCharacters(
                    charactersWriteArgumentsSchema.parse({
                      ...metadata,
                      content,
                      expectedCharacterVersionId: base.characterVersionId,
                      expectedRelationshipVersionId: base.relationshipVersionId,
                    }),
                    'original-series-development',
                  );
                  capability.seriesCastMissing = false;
                  capability.seriesContinuityCheckRequired = true;
                } else if (tool.domain === 'storyline') {
                  const base = draft.base as {
                    expectedEpisodes: { episodeNumber: number; versionId: string | null }[];
                    episodeNumbers: number[];
                  };
                  const current = await creativeDocuments.readSeriesContext();
                  const edited = mainAgentStorylineDesignContentSchema.parse(content);
                  if (
                    edited.events.some(
                      (event) => !base.episodeNumbers.includes(event.episodeNumber),
                    )
                  )
                    throw new ProjectAgentToolError(
                      'VALIDATION_ERROR',
                      '草稿事件必须属于开始时指定的目标集。',
                    );
                  const events = [
                    ...current.storylines
                      .filter(
                        (document) =>
                          !base.episodeNumbers.includes(document.current.content.episodeNumber),
                      )
                      .flatMap((document) => document.current.content.events),
                    ...edited.events,
                  ].toSorted(
                    (left, right) =>
                      left.episodeNumber - right.episodeNumber ||
                      left.sequenceInEpisode - right.sequenceInEpisode,
                  );
                  const response = creativeDocumentWriteStorylineResponseSchema.parse(
                    await this.#kernel.request(
                      createCreativeDocumentWriteStorylineRequest(randomUUID(), {
                        changeSummary: metadata.changeSummary,
                        content: { events, summary: edited.summary },
                        episodeNumbers: base.episodeNumbers,
                        expectedEpisodes: base.expectedEpisodes,
                        idempotencyKey: draft.id,
                        modelId: capability.modelSelection.modelId,
                        mode: base.expectedEpisodes.some((episode) => episode.versionId !== null)
                          ? 'revise'
                          : 'append',
                        projectId: capability.projectId!,
                        providerId: capability.modelSelection.provider,
                        skillName: 'episode-storyline',
                        skillVersion: '2',
                      }),
                    ),
                  );
                  if (!response.ok)
                    throw new ProjectAgentToolError(response.error.code, response.error.message);
                  result = {
                    completionLevel: 'formal_storyline',
                    affectedEpisodeNumbers: response.result.affectedEpisodeNumbers,
                    savedEvents: edited.events,
                    versions: response.result.episodes.map(({ document }) => ({
                      episodeNumber: document.current.content.episodeNumber,
                      versionId: document.current.versionId,
                    })),
                    nextRequiredAction: '核对刚保存的故事线。',
                  };
                } else {
                  assertScreenplaySaveAvailable(capability.screenplayQualityCheckRequired);
                  const base = draft.base as { expectedCurrentVersionId: string | null };
                  const screenplay = mainAgentScreenplayEpisodeDraftSchema.parse(content);
                  if (screenplay.episodeNumber !== capability.screenplayContext?.episodeNumber)
                    throw new ProjectAgentToolError(
                      'SCREENPLAY_EPISODE_MISMATCH',
                      '请先读取该草稿对应集的本轮上下文。',
                    );
                  result = await mainAgentScreenplay.saveEpisode(
                    { ...screenplay, changeKey: draft.changeKey, instruction: draft.instruction },
                    base.expectedCurrentVersionId,
                  );
                  capability.screenplayQualityCheckRequired = result.changed !== false;
                  // The formal write already succeeded. A follow-up read must not turn it into
                  // a failed save or force the model to submit the same content again.
                  let currentEpisode:
                    Awaited<ReturnType<typeof refreshScreenplayCapability>> | undefined;
                  let refreshWarning: string | undefined;
                  try {
                    currentEpisode = await refreshScreenplayCapability(
                      capability,
                      creativeDocuments,
                      screenplay.episodeNumber,
                    );
                  } catch {
                    refreshWarning =
                      '正式版本已保存，但刷新正文失败；请调用 screenplay.check_quality 重新读取并审查。';
                  }
                  result = {
                    ...result,
                    ...(currentEpisode
                      ? { currentEpisode: summarizeEditableScreenplayEpisode(currentEpisode) }
                      : {}),
                    ...(refreshWarning ? { refreshWarning } : {}),
                  };
                }
                for (const refresh of capability.toolScopeRefreshers) refresh();
                const nextRequiredAction = originalSeriesNextRequiredAction(capability);
                draft.result = {
                  ...result,
                  ...(nextRequiredAction
                    ? {
                        nextRequiredAction,
                        status: originalSeriesNextRequiredStatus(nextRequiredAction),
                      }
                    : {}),
                };
                return { ...draft.result, ...draftReceipt(draft) };
              } finally {
                draft.busy = false;
              }
            }),
          ),
      );
    }
    assertSkillToolsRegistered(registeredTools);
    const refreshToolScope = () => applyProjectToolScope(capability, registeredTools);
    capability.toolScopeRefreshers.add(refreshToolScope);
    refreshToolScope();
    return {
      disposeToolScope: () => capability.toolScopeRefreshers.delete(refreshToolScope),
      pendingOperations,
      server,
    };
  }

  async #assertProjectAccess(capability: ProjectCapability): Promise<void> {
    if (!capability.projectId) return;
    const response = projectOpenResponseSchema.parse(
      await this.#kernel.request(createProjectOpenRequest(randomUUID(), capability.projectId)),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    if (response.result.deliveryClassification.privacy !== 'local-only') return;
    const settings = await this.#modelConfigurationProvider?.get();
    const profile = settings?.profiles.find(
      (item) => item.id === capability.modelSelection.provider,
    );
    if (profile && isLoopbackProvider(profile.baseUrl)) return;
    throw new ProjectAgentToolError(
      'PROJECT_DATA_CLOUD_RESTRICTED',
      '当前项目是仅本地模式，不能把项目内容或工作草稿发送给云端模型。',
    );
  }

  async #resolveStoryAgentProvider(capability: ProjectCapability): Promise<StoryAgentProvider> {
    const settings = await this.#modelConfigurationProvider?.get();
    const profile = settings?.profiles.find(
      (candidate) => candidate.id === capability.modelSelection.provider,
    );
    const loopback = profile !== undefined && isLoopbackProvider(profile.baseUrl);
    const provider =
      loopback && profile.authentication.kind === 'none'
        ? {
            baseUrl: profile.baseUrl,
            modelId: capability.modelSelection.modelId,
            providerId: 'loopback_openai' as const,
          }
        : profile?.authentication.kind === 'api-key'
          ? {
              baseUrl: profile.baseUrl,
              credentialRef: profile.authentication.credentialRef,
              dataOutboundApproved: true as const,
              modelId: capability.modelSelection.modelId,
              providerId: profile.id,
            }
          : profile === undefined
            ? {
                baseUrl: DEEPSEEK_API_BASE_URL,
                credentialRef: DEEPSEEK_CREDENTIAL_REF,
                dataOutboundApproved: true as const,
                modelId: capability.modelSelection.modelId,
                providerId: 'deepseek' as const,
              }
            : undefined;
    if (provider === undefined) {
      throw new ProjectAgentToolError(
        'MODEL_CONFIGURATION_INVALID',
        '远端结构化子 Agent 需要配置 API Key Profile。',
      );
    }
    return { ...provider, reasoningEffort: capability.modelSelection.reasoningEffort };
  }

  #createAgentOutputMcpServer(capability: AgentOutputCapability): McpProtocolServer {
    const server = new McpProtocolServer(
      { name: 'narrativeos-agent-output', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: [
        {
          description: capability.outputTool.description,
          inputSchema: capability.outputTool.parameters,
          name: capability.outputTool.name,
          title: capability.outputTool.label,
        },
        ...(capability.fieldRepair
          ? [
              {
                description:
                  'Only after output validation offers a repair: correct every listed invalid or missing field using its candidateId. The host preserves all other fields and validates the complete result. Do not use for the first submission.',
                inputSchema: outputFieldRepairParameters(),
                name: OUTPUT_FIELD_REPAIR_TOOL,
                title: '局部修正字段',
              },
            ]
          : []),
      ],
    }));
    server.setRequestHandler(CallToolRequestSchema, (request) => {
      if (
        request.params.name !== capability.outputTool.name &&
        !(capability.fieldRepair && request.params.name === OUTPUT_FIELD_REPAIR_TOOL)
      ) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ code: 'TOOL_NOT_ALLOWED' }) }],
          isError: true,
        };
      }
      if (capability.capture.submitted) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ code: 'OUTPUT_ALREADY_SUBMITTED' }) }],
          isError: true,
        };
      }
      let output = normalizeAgentOutputArguments(
        request.params.arguments ?? {},
        capability.outputTool.name,
      );
      try {
        if (request.params.name === OUTPUT_FIELD_REPAIR_TOOL) {
          output = capability.fieldRepair!.apply({ _outputRepair: request.params.arguments ?? {} });
        } else {
          capability.fieldRepair?.clear();
        }
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: error instanceof Error ? error.message : 'OUTPUT_REPAIR_INVALID',
            },
          ],
          isError: true,
        };
      }
      const nullCarriers = normalizeAgentOutputNullCarriers(
        output,
        capability.outputTool.parameters,
      );
      const normalized = normalizeAgentOutputNumericEnums(
        nullCarriers.output,
        capability.outputTool.parameters,
      );
      output = normalized.output;
      const normalizationReceipt = {
        ...(nullCarriers.paths.length
          ? {
              nullCarrierNormalizations: nullCarriers.paths.slice(0, 32),
              nullCarrierNormalizationCount: nullCarriers.paths.length,
            }
          : {}),
        ...(normalized.normalizations.length
          ? {
              numericEnumNormalizations: normalized.normalizations.slice(0, 32),
              numericEnumNormalizationCount: normalized.normalizations.length,
            }
          : {}),
      };
      if (!capability.validateOutput(output)) {
        const issues = ajvOutputIssues(
          selectAgentOutputErrors(
            capability.validateOutput.errors ?? [],
            capability.outputTool.parameters,
            output,
          ),
          output,
          capability.outputTool.parameters,
        );
        const repair = capability.fieldRepair?.offer(output, issues);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                ...agentOutputValidationFailure(issues),
                ...normalizationReceipt,
                ...(repair ? { repair, message: repair.instruction } : {}),
              }),
            },
          ],
          isError: true,
        };
      }
      const semanticResult = capability.semanticOutputSchema?.safeParse(output);
      if (semanticResult !== undefined && !semanticResult.success) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                agentOutputValidationFailure(
                  semanticResult.error.issues.slice(0, 16).map((issue) => ({
                    keyword: issue.code,
                    message: issue.message,
                    path: issue.path.length === 0 ? '$' : `$.${issue.path.map(String).join('.')}`,
                  })),
                ),
              ),
            },
          ],
          isError: true,
        };
      }
      capability.capture.submitted = true;
      capability.fieldRepair?.clear();
      // Validation must never invent, delete or reassign creative decisions.
      capability.capture.output = structuredClone(output);
      return {
        content: [
          { type: 'text', text: JSON.stringify({ accepted: true, ...normalizationReceipt }) },
        ],
        structuredContent: capability.capture.output,
      };
    });
    return server;
  }

  #pruneExpiredCapabilities(): void {
    const now = Date.now();
    for (const [token, capability] of this.#capabilities) {
      if (capability.expiresAt <= now) this.#capabilities.delete(token);
    }
  }
}

interface AgentOutputValidationIssue {
  readonly keyword: string;
  readonly message: string;
  readonly path: string;
}

function ajvOutputIssues(
  errors: readonly ErrorObject[] | null | undefined,
  output: unknown,
  schema: unknown,
): readonly AgentOutputValidationIssue[] {
  return (errors ?? []).map((error) => {
    const property =
      error.keyword === 'additionalProperties'
        ? error.params.additionalProperty
        : error.keyword === 'required'
          ? error.params.missingProperty
          : undefined;
    const suffix =
      typeof property === 'string'
        ? `/${property.replaceAll('~', '~0').replaceAll('/', '~1')}`
        : '';
    const message =
      error.keyword === 'additionalProperties'
        ? `Remove undeclared field ${JSON.stringify(property)} at this path. Use only the loaded tool schema.`
        : error.keyword === 'const'
          ? `Must equal ${JSON.stringify(error.params.allowedValue)} in this schema alternative.`
          : error.keyword === 'enum'
            ? describeAgentOutputEnumError(error, output)
            : error.keyword === 'contains'
              ? describeAgentOutputContainsError(error, schema)
              : error.keyword === 'type' && error.params.type === 'array'
                ? 'Must be a native JSON array, using [] or [...], without enclosing quotes. Do not wrap the array in an object such as {"entries":[...]}. A string containing JSON (such as "[]") is not an array.'
                : error.keyword === 'type' && error.params.type === 'object'
                  ? 'Must be a native JSON object, using {...}, without enclosing quotes. A string containing JSON is not an object; use only the explicitly declared fields.'
                  : (error.message ?? 'does not match the required schema');
    return {
      keyword: error.keyword,
      message: message.slice(0, 800),
      path: `$${error.instancePath}${suffix}`.slice(0, 800),
    };
  });
}

function agentOutputValidationFailure(issues: readonly AgentOutputValidationIssue[]): {
  readonly code: 'OUTPUT_SCHEMA_INVALID';
  readonly issues: readonly {
    readonly keyword: string;
    readonly message: string;
    readonly path: string;
  }[];
  readonly message: string;
  readonly retryable: true;
  readonly totalIssueCount: number;
  readonly omittedIssueCount: number;
} {
  const displayed = issues.slice(0, 64);
  return {
    code: 'OUTPUT_SCHEMA_INVALID',
    issues: displayed,
    totalIssueCount: issues.length,
    omittedIssueCount: issues.length - displayed.length,
    message:
      'The candidate is incomplete or invalid. Paths identify exact fields, including missing and undeclared fields. For oneOf/anyOf alternatives, follow the branch matching the discriminator in the loaded schema. Correct all listed issues, then call the same output tool with one complete snapshot. No output has been adopted.',
    retryable: true,
  };
}

function semanticAgentOutputSchema(name: string): z.ZodType | undefined {
  if (name === 'submit_task_intent') return runtimeTaskPlanningSchema;
  if (name === 'submit_world_building_proposal') return worldBuildingProposalSchema;
  if (name === 'submit_storyline_proposal') return storylineProposalSchema;
  if (name === 'submit_scene_directing_candidate') return sceneDirectingSemanticOutputSchema;
  return undefined;
}

function normalizeAgentOutputArguments(
  output: Readonly<Record<string, unknown>>,
  toolName: string,
): Readonly<Record<string, unknown>> {
  const keys = Object.keys(output);
  if (keys.length !== 1 || keys[0] !== toolName) return output;
  const nested = output[toolName];
  return typeof nested === 'object' && nested !== null && !Array.isArray(nested)
    ? (nested as Readonly<Record<string, unknown>>)
    : output;
}

export function assertStorylineContextAvailable(contextRead: boolean): void {
  if (!contextRead) return;
  throw new ProjectAgentToolError(
    'STORYLINE_CONTEXT_ALREADY_LOADED',
    '本轮已经读取过故事线上下文。目标事件已在返回结果最前面，不得重复读取；请直接按 revisionTargets 修订并保存。',
  );
}

export function compactStoryForStoryline(
  story: StoryCreativeDocument['current']['content'],
  focusEpisodeNumbers: readonly number[] | undefined,
) {
  if (focusEpisodeNumbers === undefined) return story;
  const visibleEpisodeNumbers = adjacentEpisodeNumbers(focusEpisodeNumbers);
  return {
    ...story,
    completeStory: {
      ...story.completeStory,
      episodes: story.completeStory.episodes.filter((episode) =>
        visibleEpisodeNumbers.has(episode.episodeNumber),
      ),
      seasons: story.completeStory.seasons?.filter((season) =>
        [...visibleEpisodeNumbers].some(
          (episodeNumber) =>
            episodeNumber >= season.startEpisodeNumber && episodeNumber <= season.endEpisodeNumber,
        ),
      ),
    },
  };
}

export function compactCharacterDesignForStoryline(
  design: MainAgentCharacterDesignContent,
  focusEpisodeNumbers: readonly number[] | undefined,
  visibleEvents: MainAgentStorylineDesignContent['events'],
) {
  if (focusEpisodeNumbers === undefined) return design;
  const visibleEpisodeNumbers = adjacentEpisodeNumbers(focusEpisodeNumbers);
  const firstVisibleEpisode = Math.min(...visibleEpisodeNumbers);
  const lastVisibleEpisode = Math.max(...visibleEpisodeNumbers);
  const relevantCharacterKeys = new Set(
    visibleEvents.flatMap((event) => [
      ...event.participants.map((participant) => participant.characterKey),
      ...event.knowledgeChange.characterUpdates.map((update) => update.characterKey),
      ...event.knowledgeChange.withheld.flatMap((item) => item.fromCharacterKeys),
    ]),
  );
  for (const character of design.characters) {
    if (character.role === 'protagonist') relevantCharacterKeys.add(character.characterKey);
  }

  const characters = design.characters
    .filter((character) => relevantCharacterKeys.has(character.characterKey))
    .map((character) => ({
      ...character,
      episodeStates: compactEpisodeHistory(
        character.episodeStates,
        firstVisibleEpisode,
        lastVisibleEpisode,
      ),
    }));
  const includedKeys = new Set(characters.map((character) => character.characterKey));
  return {
    ...design,
    characters,
    relationships: design.relationships
      .filter(
        (relationship) =>
          includedKeys.has(relationship.fromCharacterKey) &&
          includedKeys.has(relationship.toCharacterKey),
      )
      .map((relationship) => ({
        ...relationship,
        changes: compactEpisodeHistory(
          relationship.changes,
          firstVisibleEpisode,
          lastVisibleEpisode,
        ),
      })),
  };
}

function adjacentEpisodeNumbers(focusEpisodeNumbers: readonly number[]): Set<number> {
  return new Set(
    focusEpisodeNumbers.flatMap((episodeNumber) =>
      [episodeNumber - 1, episodeNumber, episodeNumber + 1].filter((value) => value > 0),
    ),
  );
}

function compactEpisodeHistory<T extends { readonly episodeNumber: number }>(
  entries: readonly T[],
  firstVisibleEpisode: number,
  lastVisibleEpisode: number,
): T[] {
  const ordered = entries.toSorted((left, right) => left.episodeNumber - right.episodeNumber);
  const baseline = ordered.filter((entry) => entry.episodeNumber < firstVisibleEpisode).at(-1);
  const visible = ordered.filter(
    (entry) =>
      entry.episodeNumber >= firstVisibleEpisode && entry.episodeNumber <= lastVisibleEpisode,
  );
  return baseline === undefined ? visible : [baseline, ...visible];
}

export function assertScreenplaySaveAvailable(qualityCheckRequired: boolean): void {
  if (qualityCheckRequired) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_QUALITY_CHECK_REQUIRED',
      '上一个正式版本保存后尚未质检。请先调用 screenplay.check_quality 获取实际保存版本、最新 elementId 和问题清单，再继续返修。',
    );
  }
}

export function assertScreenplayRevisionRetryAvailable(failureCount: number): void {
  if (failureCount >= MAX_SCREENPLAY_REVISION_FAILURES) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_REVISION_TECHNICAL_RETRY_LIMIT_REACHED',
      '局部修改已连续三次技术失败。请从 screenplay.read_draft 核对原文，使用 screenplay.write_scene 修正整场，再通过 screenplay.commit_draft 提交；无法修复时准确说明问题。',
    );
  }
}

async function loadScreenplayContext(
  capability: ProjectCapability,
  creativeDocuments: ProjectCreativeDocumentToolService,
  storyKnowledge: ProjectStoryKnowledgeToolService,
  episodeNumber: number,
) {
  // Switching episodes must not orphan a saved version awaiting its review.
  if (capability.screenplayContext?.episodeNumber !== episodeNumber)
    assertScreenplaySaveAvailable(capability.screenplayQualityCheckRequired);
  const context = await creativeDocuments.readSeriesContext();
  if (
    context.story === null ||
    context.characters === null ||
    context.characterRelationships === null
  ) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_PREREQUISITES_REQUIRED',
      '请先完成正式故事、人物档案和人物关系。',
    );
  }
  const storyline = context.storylines.find(
    (document) => document.current.content.episodeNumber === episodeNumber,
  );
  if (storyline === undefined) {
    throw new ProjectAgentToolError('STORYLINE_DESIGN_REQUIRED', '请先完成正式故事线。');
  }
  const storylineEvents = storyline.current.content.events.toSorted(
    (left, right) => left.sequenceInEpisode - right.sequenceInEpisode,
  );
  const episode = context.story.current.content.completeStory.episodes.find(
    (candidate) => candidate.episodeNumber === episodeNumber,
  );
  if (episode === undefined) {
    throw new ProjectAgentToolError(
      'EPISODE_NOT_FOUND',
      `正式故事中没有第 ${String(episodeNumber)} 集。`,
    );
  }
  const existing = context.screenplays.find(
    (document) => document.current.content.episodeNumber === episodeNumber,
  );
  const currentEpisode =
    existing === undefined ? null : createEditableCreativeScreenplayEpisode(existing);
  const characterDesign = mainAgentCharacterDesignContentSchema.parse({
    ...context.characters.current.content,
    ...context.characterRelationships.current.content,
  });
  const allEvents = context.storylines
    .flatMap((document) => document.current.content.events)
    .toSorted(
      (left, right) =>
        left.episodeNumber - right.episodeNumber ||
        left.sequenceInEpisode - right.sequenceInEpisode,
    );
  const episodeWorldOrdinal = Math.max(
    0,
    allEvents.filter((event) => event.episodeNumber <= episodeNumber).length - 1,
  );
  const knowledge = await storyKnowledge.getSnapshot({
    worldOrdinal: episodeWorldOrdinal,
  });
  const result = {
    // Keep governing facts ahead of long existing scripts, so pruning
    // cannot silently remove the constraints needed for a revision.
    continuityReference: {
      world: context.story.current.content.world,
      storyTruth: context.story.current.content.completeStory.causalSpine.storyTruth,
      ending:
        context.project.structure.kind === 'single' ||
        episodeNumber === context.project.structure.targetEpisodeCount
          ? context.story.current.content.completeStory.ending
          : null,
      policy:
        '保留正式规则的适用对象、频率、持续时间、条件与代价，不能用临时新能力、新关系或新规则解决冲突。对白中的谎言可被后文揭穿；事实是否改变以实际动作和结果为准。普通生活细节与场内行动可自由创作。',
    },
    sourceFingerprint: writingSourceFingerprint(context),
    currentEpisode,
    contractVersion: 1,
    episodeGate: {
      dialogueCandidateEventKeys: storylineEvents
        .filter((event) => event.participants.length >= 2)
        .map((event) => event.eventKey),
      hardRequirements: [
        '每个正式故事线事件都必须被至少一个场景实现。scenes 数组是观众观看顺序，storylineEventKeys 是事实来源引用，不是必须递增的时间轴；允许 A → B → A → B 交替推进。',
        '一个事件可以跨多个场景，一个场景也可以承载多个事件；按行动和叙事节奏分场，不要机械一一对应或强行交替。同一地点再次出现应保留独立 sceneKey，不按地点归并；切回时接续该线已有动作、道具和人物状态，不重复已完成结果。交替不能让人物提前知道信息或省略前置行动。',
        '每场 elements 至少有一个 kind 为 action 的可见动作。',
        '整集 elements 至少有一个 kind 明确为 dialogue 的可表演对白；旁白说明、动作或 performance 不计为对白。',
        '提交前实际统计 dialogue 元素；若为 0，先补写自然、符合人物信息权限的对白再保存。',
        'sceneKey 在本集内保持唯一稳定；storylineEventKeys 使用正式事件键数组。',
        context.project.structure.kind === 'single' ||
        episodeNumber === context.project.structure.targetEpisodeCount
          ? '本集是单部作品或系列终集，必须在正文中实现正式结局、最终选择及代价，不能留待下一集。'
          : '不得提前使用后续集才首次揭示的事实、证据、道具、地点、能力或关系变化；本集仍须完成当前事件和具体后果。',
        '逐项检查动作、对白、表演和制作提示中的信息来源；只能写当前集大纲、当前集故事线事件、上一集结尾、当前人物集状态或现有本集剧本已经明确的信息。',
        '文学剧本只写可见动作、对白、表演和声音，不写景别、运镜、分镜或生成提示词。',
        '本份草稿只承载当前集；完成后若用户委托多集或全剧，继续处理委托范围内的后续集。导演、镜头或分镜属于另行委托。',
      ],
      minimumDialogueElements: 1,
      requiredEventKeys: storylineEvents.map((event) => event.eventKey),
      sceneEventMapping: 'many_to_many',
    },
    episode,
    canon: compactStoryKnowledgeForScreenplay(knowledge.snapshot),
    informationBoundary: {
      allowedSources: [
        'episode',
        'storyline.events',
        'storyline.previousEpisodeEnd',
        'characterDesign.characters[].episodeState',
        'characterDesign.relationships[].episodeChange',
        'canon.activeFacts',
        'canon.events',
        'canon.relationships',
        'story.world',
        'currentEpisode',
      ],
      continuityReferenceOnly: ['story.storyTruth', 'story.ending'],
      policy:
        '正式世界规则与本集已成立的事实可以用于创作。只揭示本集已经成立或本集事件正在揭示的信息，不提前泄露后续集；单部作品和系列终集应实际兑现正式结局。长期设定用于保持人物一致，不能自行增加或改写核心事实。',
    },
    characterDesign: compactCharacterContext(characterDesign, episodeNumber),
    project: context.project,
    quality: {
      durationAssessment:
        context.screenplayQuality.episodeReports.find(
          (report) => report.episodeNumber === episodeNumber,
        )?.durationAssessment ?? null,
      findings: context.screenplayQuality.findings.filter(
        (finding) => finding.episodeNumber === episodeNumber,
      ),
      status:
        context.screenplayQuality.episodeReports.find(
          (report) => report.episodeNumber === episodeNumber,
        )?.status ?? 'not_started',
    },
    qualityProtocol: {
      acceptance:
        '保存后必须检查实际正式版本；当前集 P0/P1 清零，P2 线索结合正文核实，确认存在实质问题才返修。独立审稿接受且 episodeAccepted=true 后才能宣布完成。',
      durationPolicy:
        '对白范围仅供低成本篇幅参考；动作字数、停顿标签和作者声明秒数不计作时长依据。独立审读必须用实际正文判断目标时长所需的剧情容量；不确定时报告缺少依据，不用增加文字追逐估时阈值。文学容量通过仍不代表成片已计时。',
      episodeQuestions: [
        '谁要什么，失败的即时后果是什么？',
        '开场是否尽快建立符合本作品形态的可见异常、冲突、欲望或选择？',
        '本集实际完成了什么状态变化？',
        '新证据为什么在今天、此刻出现？',
        '谁知道、谁不知道、谁误解？',
        '决定由谁授权、谁执行、谁留记录？',
        '道具从哪里来，集末到哪里去？',
        '多人场面的主声、次声和夺权点是什么？',
        '是否只是复述大纲、重复动作或作者讲道理？',
        '系列中间集留下什么具体后果，或单部/终集是否通过实际选择和代价完成结局？',
      ],
      ledgers: [
        'time_transport',
        'character_state',
        'prop_document',
        'information_permission',
        'resource',
        'authority',
        'promise',
      ],
      repairLoop: '首次保存后检查；按正文证据合并返修并重检，直到结构和独立审稿达到交付条件。',
    },
    story: {
      ending: context.story.current.content.completeStory.ending,
      logline: context.story.current.content.logline,
      storyTruth: context.story.current.content.completeStory.causalSpine.storyTruth,
      themeDirection: context.story.current.content.themeDirection,
      title: context.story.current.content.title,
      world: context.story.current.content.world,
    },
    storyline: {
      events: storylineEvents,
      previousEpisodeEnd:
        allEvents
          .filter((event) => event.episodeNumber < episodeNumber)
          .sort(
            (left, right) =>
              right.episodeNumber - left.episodeNumber ||
              right.sequenceInEpisode - left.sequenceInEpisode,
          )[0] ?? null,
      summary: storyline.current.content.summary,
    },
  };
  capability.screenplayContext = {
    editableContent: currentEpisode?.editableContent ?? null,
    episodeNumber,
    expectedCurrentVersionId: currentEpisode?.versionId ?? null,
    revisionTargets: currentEpisode?.revisionTargets ?? [],
  };
  return result;
}

async function refreshScreenplayCapability(
  capability: ProjectCapability,
  creativeDocuments: ProjectCreativeDocumentToolService,
  episodeNumber: number,
): Promise<ReturnType<typeof createEditableCreativeScreenplayEpisode>> {
  const series = await creativeDocuments.readSeriesContext();
  const current = series.screenplays.find(
    (document) => document.current.content.episodeNumber === episodeNumber,
  );
  if (current === undefined) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_SAVE_NOT_VISIBLE',
      `第 ${String(episodeNumber)} 集保存成功后未能读取正式版本。`,
    );
  }
  const editable = createEditableCreativeScreenplayEpisode(current);
  capability.screenplayContext = {
    editableContent: editable.editableContent,
    episodeNumber,
    expectedCurrentVersionId: editable.versionId ?? null,
    revisionTargets: editable.revisionTargets,
  };
  return editable;
}

export function compactStoryKnowledgeForScreenplay(snapshot: StoryKnowledgeSnapshot) {
  const nodeName = new Map(snapshot.nodes.map((node) => [node.nodeId, node.displayName]));
  const displayNode = (nodeId: string | null): string | null =>
    nodeId === null ? null : (nodeName.get(nodeId) ?? '未命名正式实体');
  const factValue = (fact: StoryKnowledgeSnapshot['facts'][number]): string | number | boolean => {
    if (fact.value.kind === 'node_ref') return displayNode(fact.value.nodeId) ?? '未命名正式实体';
    return fact.value.value;
  };
  const selectedEvents = snapshot.events
    .toSorted(
      (left, right) =>
        right.worldRange.startOrdinal - left.worldRange.startOrdinal ||
        right.eventId.localeCompare(left.eventId),
    )
    .slice(0, MAX_SCREENPLAY_KNOWLEDGE_EVENTS)
    .toSorted(
      (left, right) =>
        left.worldRange.startOrdinal - right.worldRange.startOrdinal ||
        left.eventId.localeCompare(right.eventId),
    );
  const relevantNodeIds = new Set(
    selectedEvents.flatMap((event) => [
      ...(event.locationNodeId === null ? [] : [event.locationNodeId]),
      ...event.participants.map((participant) => participant.nodeId),
    ]),
  );
  const acceptedFacts = snapshot.facts.filter((fact) => fact.reviewStatus === 'accepted');
  const selectedFacts = acceptedFacts
    .toSorted((left, right) => {
      const rightRelevance = knowledgeFactRelevance(right, relevantNodeIds);
      const leftRelevance = knowledgeFactRelevance(left, relevantNodeIds);
      return (
        rightRelevance - leftRelevance ||
        right.worldRange.startOrdinal - left.worldRange.startOrdinal ||
        left.factId.localeCompare(right.factId)
      );
    })
    .slice(0, MAX_SCREENPLAY_KNOWLEDGE_FACTS);
  for (const fact of selectedFacts) {
    relevantNodeIds.add(fact.subjectNodeId);
    if (fact.value.kind === 'node_ref') relevantNodeIds.add(fact.value.nodeId);
  }
  const selectedRelationships = snapshot.relationships
    .toSorted((left, right) => {
      const rightRelevance = knowledgeRelationshipRelevance(right, relevantNodeIds);
      const leftRelevance = knowledgeRelationshipRelevance(left, relevantNodeIds);
      return (
        rightRelevance - leftRelevance || left.relationshipId.localeCompare(right.relationshipId)
      );
    })
    .slice(0, MAX_SCREENPLAY_KNOWLEDGE_RELATIONSHIPS);
  for (const relationship of selectedRelationships) {
    for (const participant of relationship.participants) relevantNodeIds.add(participant.nodeId);
  }
  const selectedNodes = snapshot.nodes
    .toSorted((left, right) => {
      const relevance =
        Number(relevantNodeIds.has(right.nodeId)) - Number(relevantNodeIds.has(left.nodeId));
      return relevance || left.nodeId.localeCompare(right.nodeId);
    })
    .slice(0, MAX_SCREENPLAY_KNOWLEDGE_NODES);
  const omitted = {
    events: Math.max(0, snapshot.events.length - selectedEvents.length),
    facts: Math.max(0, acceptedFacts.length - selectedFacts.length),
    nodes: Math.max(0, snapshot.nodes.length - selectedNodes.length),
    relationships: Math.max(0, snapshot.relationships.length - selectedRelationships.length),
  };
  const activeFacts = selectedFacts.map((fact) => ({
    assertionKind: fact.assertionKind,
    predicate: fact.predicateKey,
    subject: displayNode(fact.subjectNodeId) ?? '未命名正式实体',
    value: factValue(fact),
    worldRange: {
      endOrdinal: fact.effectiveEndOrdinal,
      startOrdinal: fact.worldRange.startOrdinal,
    },
  }));
  return {
    activeFacts,
    counts: {
      acceptedFacts: snapshot.facts.filter((fact) => fact.reviewStatus === 'accepted').length,
      events: snapshot.events.length,
      nodes: snapshot.nodes.length,
      relationships: snapshot.relationships.length,
    },
    events: selectedEvents.map((event) => ({
      eventType: event.eventTypeKey,
      location: displayNode(event.locationNodeId),
      participants: event.participants.map((participant) => ({
        name: displayNode(participant.nodeId) ?? '未命名正式实体',
        role: participant.roleKey,
      })),
      summary: event.summary,
      title: event.title,
      worldRange: event.worldRange,
    })),
    nodes: selectedNodes.map((node) => ({
      description: node.description,
      name: node.displayName,
      type: node.nodeTypeKey,
    })),
    relationships: selectedRelationships.map((relationship) => ({
      description: relationship.description,
      name: relationship.displayName,
      participants: relationship.participants.map((participant) => ({
        name: displayNode(participant.nodeId) ?? '未命名正式实体',
        role: participant.roleKey,
      })),
      type: relationship.relationshipTypeKey,
    })),
    revision: {
      revisionId: snapshot.revision.revisionId,
      sequence: snapshot.revision.sequence,
      status: snapshot.revision.status,
    },
    selection: {
      omitted,
      policy: 'current-world-recency-and-entity-relevance',
    },
    truncated: Object.values(omitted).some((count) => count > 0),
    worldOrdinal: snapshot.worldOrdinal,
  };
}

function knowledgeFactRelevance(
  fact: StoryKnowledgeSnapshot['facts'][number],
  relevantNodeIds: ReadonlySet<string>,
): number {
  const subjectScore = relevantNodeIds.has(fact.subjectNodeId) ? 4 : 0;
  const valueScore =
    fact.value.kind === 'node_ref' && relevantNodeIds.has(fact.value.nodeId) ? 2 : 0;
  const authorityScore = ['adaptation_decision', 'author_decision', 'rule_derived'].includes(
    fact.assertionKind,
  )
    ? 1
    : 0;
  return subjectScore + valueScore + authorityScore;
}

function knowledgeRelationshipRelevance(
  relationship: StoryKnowledgeSnapshot['relationships'][number],
  relevantNodeIds: ReadonlySet<string>,
): number {
  return relationship.participants.filter((participant) => relevantNodeIds.has(participant.nodeId))
    .length;
}

export function createSeriesContextForAgent(context: SeriesCreativeDocumentContext) {
  const revisionTarget = (
    document:
      | SeriesCreativeDocumentContext['story']
      | SeriesCreativeDocumentContext['characters']
      | SeriesCreativeDocumentContext['characterRelationships']
      | NonNullable<SeriesCreativeDocumentContext['characterVisual']>
      | null
      | undefined,
  ) =>
    document === null || document === undefined
      ? null
      : { documentId: document.documentId, versionId: document.current.versionId };
  return {
    // This envelope must remain first. It is deliberately small enough to survive
    // DSH's head/middle/tail pruning even when an 80+ episode document follows.
    revisionTargets: {
      characterRelationships: revisionTarget(context.characterRelationships),
      characterVisual: revisionTarget(context.characterVisual),
      characters: revisionTarget(context.characters),
      story: revisionTarget(context.story),
    },
    sourceReview: createSourceReviewSummary(
      [
        context.story,
        context.characters,
        context.characterRelationships,
        ...context.storylines,
        ...context.screenplays,
        context.characterVisual,
      ].filter((document) => document != null),
    ),
    contentCounts: {
      characters: context.characters?.current.content.characters.length ?? 0,
      episodes: context.story?.current.content.completeStory.episodes.length ?? 0,
      relationships: context.characterRelationships?.current.content.relationships.length ?? 0,
      screenplays: context.screenplays.length,
      storylines: context.storylines.length,
    },
    ...seriesContextNextRequirement(context),
    contractVersion: 2,
    project: context.project,
    story: context.story,
    characters: context.characters,
    characterRelationships: context.characterRelationships,
    characterVisual: context.characterVisual ?? null,
    storylines: context.storylines,
    screenplays: context.screenplays,
    screenplayVersions: context.screenplayVersions,
    screenplayQuality: context.screenplayQuality,
  };
}

export function createSeriesSummaryForAgent(context: SeriesCreativeDocumentContext) {
  const envelope = createSeriesContextForAgent(context);
  return {
    view: 'summary',
    project: context.project,
    revisionTargets: envelope.revisionTargets,
    contentCounts: envelope.contentCounts,
    sourceReview: envelope.sourceReview,
    ...seriesContextNextRequirement(context),
    story:
      context.story === null
        ? null
        : {
            title: context.story.current.content.title,
            logline: context.story.current.content.logline,
            version: context.story.current.versionNumber,
            worldEstablished: context.story.current.content.world !== null,
          },
    characters:
      context.characters?.current.content.characters
        .slice(0, 30)
        .map((c) => ({ name: c.name, role: c.role })) ?? [],
    characterListLimit: 30,
    screenplayEpisodes: context.screenplays.map((d) => d.current.content.episodeNumber),
    storylineEpisodes: context.storylines.map((d) => d.current.content.episodeNumber),
    nextStep:
      '创作或修改直接调用对应 develop 工具，内部会读取完整正式资料。摘要不是原文审查证据；确需原文时使用 detail=true 或目标集上下文。',
  };
}

type OriginalSeriesNextRequiredAction =
  'audit_continuity' | 'create_story' | 'read_context' | 'save_cast' | 'save_world';

function seriesContextNextRequirement(context: SeriesCreativeDocumentContext) {
  const nextRequiredAction: OriginalSeriesNextRequiredAction | undefined =
    context.story === null
      ? 'create_story'
      : context.story.current.content.world === null
        ? 'save_world'
        : context.characters === null || context.characterRelationships === null
          ? 'save_cast'
          : undefined;
  return nextRequiredAction === undefined
    ? {}
    : {
        nextRequiredAction,
        status: originalSeriesNextRequiredStatus(nextRequiredAction),
      };
}

function originalSeriesNextRequiredAction(
  capability: ProjectCapability,
): OriginalSeriesNextRequiredAction | undefined {
  if (capability.task) return undefined;
  if (capability.activeSkill !== 'original-series-development') return undefined;
  if (!capability.seriesContextRead) return 'read_context';
  if (capability.seriesStoryExists === false) return 'create_story';
  if (capability.seriesWorldMissing === true) return 'save_world';
  if (capability.seriesCastMissing === true) return 'save_cast';
  if (capability.seriesContinuityCheckRequired) return 'audit_continuity';
  return undefined;
}

function originalSeriesNextRequiredStatus(action: OriginalSeriesNextRequiredAction): string {
  switch (action) {
    case 'read_context':
      return '必须读取本轮最新正式数据；每个新用户回合都需要重新读取一次。';
    case 'create_story':
      return '当前没有正式故事；下一步必须保存完整故事，不得跳到人物或剧本。';
    case 'save_world':
      return '正式故事的世界设定为空；下一步必须先保存世界设定。';
    case 'save_cast':
      return '正式人物或关系文档缺失；下一步必须保存完整人物包与关系图，不要重新激活技能或重复读取。';
    case 'audit_continuity':
      return '正式修改已经保存；下一步必须检查最新正式版本的连续性，不要切换或重复激活技能。';
  }
}

function scopedProjectToolNames(capability: ProjectCapability): Set<string> | undefined {
  if (capability.task) {
    // Skills never change authority. Start with the deliverable's complete
    // definitions, then explicitly load other authorized domains when needed.
    const modern = NARRATIVE_SKILL_NAMES.flatMap((name) => [...narrativeSkillToolNames(name)]);
    const writes = new Set<string>([
      ...NARRATIVE_WRITE_TOOL_NAMES,
      ...NARRATIVE_DRAFT_MUTATION_TOOL_NAMES,
    ]);
    return new Set(
      modern.filter((name) => {
        if (!taskAllowsTool(capability.task!, name)) return false;
        const domain = runtimeToolDomain(name);
        if (capability.creationToolsEnabled) {
          if (name === 'series.read_context')
            return (
              capability.task!.intent.writeDomains.length === 0 ||
              capability.detailedToolDomains.size > 0
            );
          if (name === 'continuity.check' || name === 'screenplay.list_scenes') return true;
          if (domain === undefined || !capability.loadedToolDomains.has(domain)) return false;
          if (
            domain === 'production' &&
            name.startsWith('production_design.') &&
            capability.task!.intent.writeDomains.length > 0 &&
            !capability.detailedToolDomains.has(domain)
          )
            return ['production_design.develop', 'production_design.restore_version'].includes(
              name,
            );
          if (
            domain === 'character_visual' &&
            capability.task!.intent.deliverable === 'character_visual' &&
            capability.task!.intent.writeDomains.length > 0 &&
            !capability.detailedToolDomains.has(domain)
          )
            return [
              'character_visual.develop',
              'character_visual.prepare_prompt',
              'character_visual.restore_version',
            ].includes(name);
          const entrypoints = INTERNAL_CREATION_TOOL_ENTRYPOINTS[domain];
          if (
            entrypoints &&
            capability.task!.intent.writeDomains.length > 0 &&
            !capability.detailedToolDomains.has(domain)
          ) {
            if (domain === 'production') {
              // Creation entrypoints load formal data themselves. Only expose
              // the exact task reader after dispatch; explicit detail loading
              // and read-only work retain all inspection capabilities.
              if (name === 'storyboard.get_scene') return false;
              const prefix = `${capability.task!.runId}:`;
              if (name === 'storyboard.get_scene_task')
                return [...capability.sceneTaskDispatches].some(
                  (key) => key.startsWith(prefix) && !capability.sceneCandidateDispatches.has(key),
                );
              if (SCENE_CANDIDATE_READ_TOOLS.has(name))
                return [...capability.sceneCandidateDispatches].some(
                  ([key, reader]) => key.startsWith(prefix) && reader === name,
                );
            }
            return entrypoints.includes(name);
          }
        }
        return (
          !writes.has(name) || (domain !== undefined && capability.loadedToolDomains.has(domain))
        );
      }),
    );
  }
  if (capability.activeSkill === undefined) return undefined;
  if (capability.activeSkill === null)
    return new Set<string>(capability.allowProjectCreation ? ['project.create'] : []);
  const allowedTools = new Set<string>(narrativeSkillToolNames(capability.activeSkill));
  if (!capability.allowWrites) {
    for (const toolName of [...NARRATIVE_WRITE_TOOL_NAMES, ...NARRATIVE_DRAFT_MUTATION_TOOL_NAMES])
      allowedTools.delete(toolName);
  }
  if (capability.task) {
    for (const toolName of [...allowedTools]) {
      if (!taskAllowsTool(capability.task, toolName)) allowedTools.delete(toolName);
    }
  }
  if (capability.allowProjectCreation) allowedTools.add('project.create');
  return allowedTools;
}

function assertOriginalSeriesStage(
  capability: ProjectCapability,
  allowedStages: readonly (OriginalSeriesNextRequiredAction | undefined)[],
): void {
  if (capability.task) return;
  if (capability.activeSkill !== 'original-series-development') return;
  const requiredStage = originalSeriesNextRequiredAction(capability);
  if (allowedStages.includes(requiredStage)) return;
  const status =
    requiredStage === undefined
      ? '当前操作不属于本轮原创故事任务。'
      : originalSeriesNextRequiredStatus(requiredStage);
  throw new ProjectAgentToolError(
    'ORIGINAL_SERIES_STAGE_MISMATCH',
    `${status} 请使用当前工具列表中与 nextRequiredAction 语义对应的工具，不要猜测调用名。`,
  );
}

export function compactCharacterContext(
  design: MainAgentCharacterDesignContent,
  episodeNumber: number,
) {
  return {
    characters: design.characters.map((character) => ({
      bottomLine: character.bottomLine,
      centralConflict: character.centralConflict,
      characterKey: character.characterKey,
      desire: character.desire,
      fear: character.fear,
      internalNeed: character.internalNeed,
      limitations: character.limitations,
      appearance: character.appearance,
      episodeState:
        character.episodeStates.find((state) => state.episodeNumber === episodeNumber) ?? null,
      externalGoal: character.externalGoal,
      name: character.name,
      prohibitedBehaviors: character.prohibitedBehaviors,
      role: character.role,
      speechStyle: character.speechStyle,
      storyFunction: character.storyFunction,
    })),
    relationships: design.relationships.map((relationship) => ({
      coreTension: relationship.coreTension,
      episodeChange:
        relationship.changes.find((change) => change.episodeNumber === episodeNumber) ?? null,
      fromCharacterKey: relationship.fromCharacterKey,
      label: relationship.label,
      relationshipKey: relationship.relationshipKey,
      toCharacterKey: relationship.toCharacterKey,
      type: relationship.type,
    })),
  };
}

function isLoopbackProvider(baseUrl: string): boolean {
  const url = new URL(baseUrl);
  return url.protocol === 'http:' && ['127.0.0.1', '::1', 'localhost'].includes(url.hostname);
}

function captureProjectToolRegistrations(
  server: McpServer,
  registeredTools: Map<string, RegisteredTool>,
  capability: ProjectCapability,
  pendingOperations: Set<Promise<unknown>>,
  before: (name: string) => Promise<void>,
): void {
  const originalRegisterTool = server.registerTool.bind(server);
  server.registerTool = ((...arguments_: unknown[]) => {
    const name = arguments_[0];
    if (typeof name !== 'string') {
      throw new Error('NarrativeOS project tool name must be a string.');
    }
    const handler = arguments_[2];
    if (typeof handler === 'function')
      arguments_[2] = async (...handlerArguments: unknown[]) => {
        if (capability.revoked)
          return runTool(async () => {
            assertCapabilityActive(capability);
            return {};
          });
        if (capability.task && !taskAllowsTool(capability.task, name))
          return runTool(async () => {
            throw new ProjectAgentToolError(
              'TASK_SCOPE_MISMATCH',
              '当前用户任务没有委托修改这类内容。加载技能不会扩大任务范围；请完成当前目标。',
            );
          });
        const operation = Promise.resolve()
          .then(async () => {
            await before(name);
            assertCapabilityActive(capability);
            return Reflect.apply(handler, undefined, handlerArguments);
          })
          .catch((error: unknown) =>
            runTool(async () => {
              throw error;
            }),
          );
        capability.inFlight.add(operation);
        pendingOperations.add(operation);
        try {
          return await operation;
        } finally {
          capability.inFlight.delete(operation);
          pendingOperations.delete(operation);
        }
      };
    const registeredTool = Reflect.apply(
      originalRegisterTool,
      server,
      arguments_,
    ) as RegisteredTool;
    registeredTools.set(name, registeredTool);
    return registeredTool;
  }) as typeof server.registerTool;
}

function assertCapabilityActive(capability: ProjectCapability): void {
  if (capability.revoked)
    throw new ProjectAgentToolError('TASK_CANCELLED', '当前任务已停止，不再接受新的项目操作。');
}

function taskAllowsTool(task: RuntimeTaskRecord, name: string): boolean {
  if (name === 'media_generation.adopt_candidate' && task.intent.adoptMediaCandidates !== true)
    return false;
  const writes = new Set<string>([
    ...NARRATIVE_WRITE_TOOL_NAMES,
    ...NARRATIVE_DRAFT_MUTATION_TOOL_NAMES,
  ]);
  if (!writes.has(name)) return true;
  const domain = runtimeToolDomain(name);
  return domain !== undefined && task.intent.writeDomains.includes(domain);
}

function assertSkillToolsRegistered(registeredTools: ReadonlyMap<string, RegisteredTool>): void {
  for (const skillName of NARRATIVE_SKILL_NAMES) {
    for (const toolName of narrativeSkillToolNames(skillName)) {
      if (!registeredTools.has(toolName)) {
        throw new Error(`NarrativeOS skill ${skillName} references unknown tool ${toolName}.`);
      }
    }
  }
}

function applyProjectToolScope(
  capability: ProjectCapability,
  registeredTools: ReadonlyMap<string, RegisteredTool>,
): void {
  const allowedTools = scopedProjectToolNames(capability);
  for (const [toolName, registeredTool] of registeredTools) {
    const shouldEnable =
      toolName === 'project.get_settings'
        ? true
        : toolName === 'project.update_settings'
          ? capability.allowProjectUpdate
          : toolName === 'project.create'
            ? capability.allowProjectCreation
            : allowedTools === undefined || allowedTools.has(toolName);
    if (registeredTool.enabled === shouldEnable) continue;
    if (shouldEnable) registeredTool.enable();
    else registeredTool.disable();
  }
}

function activateProjectSkill(
  capability: ProjectCapability,
  name: NarrativeSkillName,
): NarrativeSkillName {
  if (capability.task) return name;
  if (capability.activeSkill !== undefined && capability.activeSkill !== null) {
    for (const refresh of capability.toolScopeRefreshers) refresh();
    return capability.activeSkill;
  }
  capability.activeSkill = name;
  if (name === 'original-series-development') {
    capability.seriesCastMissing = null;
    capability.seriesContinuityCheckRequired = false;
    capability.seriesContextRead = false;
    capability.seriesStoryExists = null;
    capability.seriesWorldMissing = null;
  }
  for (const refresh of capability.toolScopeRefreshers) refresh();
  return name;
}

async function withCharacterSaveBudget<T>(
  capability: ProjectCapability,
  target: string,
  operation: () => Promise<T>,
): Promise<T> {
  // Modern tasks detect repeated identical failures in the runtime. Different
  // corrected fields must not spend a global two-attempt character quota.
  if (capability.task) return operation();
  if ((capability.characterSaveFailures.get(target) ?? 0) >= 2)
    throw new ProjectAgentToolError(
      'CHARACTER_SAVE_RETRY_LIMIT_REACHED',
      '同一人物操作已连续失败两次，请停止该操作并说明原因。成功保存和其他人物操作不占用此额度。',
    );
  try {
    const result = await operation();
    capability.characterSaveFailures.delete(target);
    return result;
  } catch (error) {
    capability.characterSaveFailures.set(
      target,
      (capability.characterSaveFailures.get(target) ?? 0) + 1,
    );
    throw error;
  }
}

async function runTool<T extends Record<string, unknown>>(operation: () => Promise<T>) {
  try {
    const result = await operation();
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      structuredContent: result,
    };
  } catch (error) {
    const failure = toToolFailure(error);
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(failure) }],
      isError: true,
    };
  }
}

function toToolFailure(error: unknown): {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
} {
  if (error instanceof z.ZodError) {
    return {
      code: 'INVALID_TOOL_ARGUMENTS',
      message: formatToolValidationIssues(error.issues),
      retryable: true,
    };
  }
  if (error instanceof ProjectAgentToolError) {
    return {
      code: error.code,
      message: error.message,
      retryable:
        error.code === 'VALIDATION_ERROR' ||
        error.code === 'VALIDATION_FAILED' ||
        error.code === 'CONFLICT' ||
        error.code === 'VERSION_CONFLICT' ||
        error.code.endsWith('CONTEXT_REQUIRED'),
    };
  }
  return {
    code: 'TOOL_GATEWAY_FAILED',
    message: '读取项目数据失败，请稍后重试。',
    retryable: true,
  };
}

function compactInternalScreenplayQuality(quality: Record<string, unknown>) {
  const {
    reviewedVersionId,
    reviewedVersion,
    episodeAccepted,
    acceptanceScope,
    performedDurationVerified,
    timingReviewPending,
    repairRequired,
    structuralAccepted,
    sourceReviewRequired,
    blockedByScope,
    episodeFindings,
    editorial,
    nextRequiredAction,
    repairTargets,
  } = quality;
  return {
    reviewedVersionId,
    reviewedVersion,
    episodeAccepted,
    acceptanceScope,
    performedDurationVerified,
    timingReviewPending,
    repairRequired,
    structuralAccepted,
    sourceReviewRequired,
    blockedByScope,
    episodeFindings,
    editorial,
    nextRequiredAction,
    repairTargets,
  };
}

const SCENE_CANDIDATE_READ_TOOLS = new Set([
  'directing.get_scene',
  'storyboard.get_shot_candidate',
  'storyboard.get_panel_candidate',
]);

const INTERNAL_CREATION_TOOL_ENTRYPOINTS: Partial<Record<RuntimeTaskDomain, readonly string[]>> = {
  story: ['story.develop'],
  characters: ['characters.develop'],
  storyline: ['storyline.develop_episode'],
  screenplay: ['screenplay.list_scenes', 'screenplay.develop', 'screenplay.check_quality'],
  production: [
    'storyboard.autonomously_remake_scene',
    'storyboard.get_scene_task',
    'storyboard.cancel_scene_task',
    'storyboard.get_scene',
    'directing.start_scene_design',
    'directing.get_scene',
    'directing.review_scene_candidate',
    'storyboard.start_scene_shots',
    'storyboard.get_shot_candidate',
    'storyboard.review_scene_shot_candidate',
    'storyboard.start_scene_board',
    'storyboard.get_panel_candidate',
    'storyboard.review_scene_board_candidate',
    'director.prepare_shot_prompt',
    'director.confirm_shot',
    'media_generation.prepare_image_prompt',
  ],
};
