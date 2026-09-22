import { productionReasoningEffort } from './production-model-policy';
import {
  createProjectCreateRequest,
  createProjectGetSettingsRequest,
  createProjectOpenRequest,
  createProjectUpdateSettingsRequest,
  characterImagePromptGenerationRole,
  DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
  deliveryClassificationSelectionSchema,
  projectCreateResponseSchema,
  projectGetSettingsResponseSchema,
  projectOpenResponseSchema,
  projectSummarySchema,
  projectUpdateSettingsResponseSchema,
  type ProjectSettings,
  type ProjectUpdateSettingsRequest,
} from '@narrativeos/contracts';
import {
  runtimeTaskDomainSchema,
  runtimeTaskPlanningSchema,
  runtimeTaskRecordSchema,
  runtimeQuestionAnswerSchema,
  runtimeQuestionItemSchema,
  runtimeToolDomain,
  type RuntimeConfirmedDecision,
  type RuntimeCreatedProject,
  type RuntimeQuestionAnswer,
  type RuntimeQuestionItem,
  type RuntimeTaskDomain,
  type RuntimeTaskRecord,
  type RuntimeCreativeContext,
  runtimeCreativeContextSchema,
} from '@narrativeos/runtime-contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  AgentOutputFieldRepair,
  OUTPUT_FIELD_REPAIR_TOOL,
  outputFieldRepairParameters,
  supportsOutputFieldRepair,
} from './agent-output-field-repair';
import { normalizeAgentOutputJsonContainers } from './agent-output-json-containers';
import { normalizeAgentOutputIntegerStrings } from './agent-output-integer-strings';
import { normalizeAgentOutputNullCarriers } from './agent-output-null-carriers';
import { normalizeAgentOutputNumericEnums } from './agent-output-numeric-enums';
import {
  describeAgentOutputContainsError,
  describeAgentOutputEnumError,
  removeAgentOutputAdditionalProperties,
  selectAgentOutputErrors,
} from './agent-output-validation';
import { boundedReview } from './bounded-review';
import {
  prepareCharacterPromptSchema,
  type CharacterPromptTask,
} from './character-prompt-preparation';
import { registerDirectorWorkbenchTools } from './director-workbench-tools';
import {
  assembleFlatProjectCreate,
  assembleFlatProjectUpdate,
  flatProjectArgumentsSchema,
  flatProjectCreateArgumentsSchema,
  stripUnstatedProjectCreationPrivacy,
} from './flat-project-tools';
import type { InternalCreationTask } from './internal-creation-task';
import { runInternalScreenplayWorkflow } from './internal-screenplay-workflow';
import { keepMcpToolStreamAlive } from './mcp-stream-keepalive';
import { productionCreatorInstruction } from './production-creator-instruction';
import {
  generateShotFramesSchema,
  prepareImagePromptSchema,
  type ProjectImagePromptService,
} from './project-image-prompt-service';
import {
  ensureBundledCharacterReferencePreset,
  ensureBundledCharacterTextPreset,
  ensureRemoteCharacterReferencePreset,
  registerProjectImageTools,
} from './project-image-tools';
import {
  persistTurnaroundExpressionCrop,
  persistTurnaroundFaceCrop,
  persistTurnaroundFullBodyCrop,
  persistTurnaroundVideoReferences,
} from './reference-image-crop';
import { ensureBundledMultiReferenceVideoPreset } from './project-video-tools';
import {
  developCharacterVisualSchema,
  type ProjectInternalCharacterVisualService,
} from './project-internal-character-visual-service';
import {
  prepareDirectorPromptSchema,
  type ProjectInternalDirectorService,
} from './project-internal-director-service';
import {
  developProductionDesignSchema,
  type ProjectInternalProductionDesignService,
} from './project-internal-production-design-service';
import {
  developCharactersSchema,
  developScreenplaySchema,
  developStorylineSchema,
  needsInitialScreenplayStoryline,
  developStorySchema,
  writingSourceFingerprint,
  type ProjectInternalWritingService,
} from './project-internal-writing-service';
import { createSourceReviewSummary } from './project-main-agent-source-review';
import {
  productionDesignRestoreArgumentsSchema,
  productionLocationArgumentsSchema,
  productionPropArgumentsSchema,
  productionSceneStateArgumentsSchema,
  ProjectProductionDesignToolService,
} from './project-production-design-tool-service';
import type { ScreenplayEditorialReview } from './screenplay-editorial-review';
import { formatToolValidationIssues } from './tool-validation-errors';
import type { ComfyUiWorkflowValidator } from './workflow-validation';

import { Server as McpProtocolServer } from '@modelcontextprotocol/sdk/server/index.js';
import { McpServer, type RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  mainAgentCharacterDesignContentSchema,
  storylineProposalSchema,
  worldBuildingProposalSchema,
  type MainAgentCharacterDesignContent,
  type MainAgentScreenplayEpisodeDraft,
  type MainAgentStorylineDesignContent,
  type SeriesCreativeDocumentContext,
  type StoryAgentProvider,
  type StoryCreativeDocument,
  type StoryKnowledgeSnapshot,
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
  narrativeCallableToolName,
  narrativeSkillToolNames,
} from '@narrativeos/runtime-dsh';
import { type ErrorObject, type ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import { z } from 'zod';

import { FLAT_CHARACTER_TOOLS } from './flat-character-tools';
import type { MediaGenerationJobExecutor } from './media-generation-executor';
import { ProjectAgentQueryService, ProjectAgentToolError } from './project-agent-query-service';
import {
  ProjectCreativeDocumentToolService,
  worldSaveArgumentsSchema,
} from './project-creative-document-tool-service';
import { ProjectDirectingToolService } from './project-directing-tool-service';
import {
  characterVisualRestoreVersionArgumentsSchema,
  characterVisualReviewSourcesArgumentsSchema,
  characterVisualRevisePromptArgumentsSchema,
  characterVisualSaveArgumentsSchema,
  ProjectMainAgentCharacterVisualToolService,
} from './project-main-agent-character-visual-tool-service';
import {
  createEditableCreativeScreenplayEpisode,
  summarizeEditableScreenplayEpisode,
  type ScreenplayRevisionTargets,
} from './project-main-agent-screenplay-context';
import {
  createStorylineContextView,
  ProjectMainAgentStorylineToolService,
  storylineGetContextArgumentsSchema,
} from './project-main-agent-storyline-tool-service';
import {
  mediaGenerationAdoptCandidateArgumentsSchema,
  mediaGenerationCreateJobArgumentsSchema,
  generateCharacterImageArgumentsSchema,
  generateCharacterVideoArgumentsSchema,
  mediaGenerationGetWorkspaceArgumentsSchema,
  mediaGenerationJobActionArgumentsSchema,
  mediaGenerationPresentCandidatesArgumentsSchema,
  ProjectMediaGenerationToolService,
} from './project-media-generation-tool-service';
import { ProjectProductionPreparationService } from './project-production-preparation-service';
import { ProjectStoryKnowledgeToolService } from './project-story-knowledge-tool-service';

const LOOPBACK_HOST = '127.0.0.1';
const MCP_PATH = '/mcp';
const USER_QUESTIONS_PATH = '/user-questions';
const CAPABILITY_LIFETIME_MILLISECONDS = 24 * 60 * 60 * 1_000;
const MAX_SOURCE_RESULTS = 50;
const MAX_SCREENPLAY_KNOWLEDGE_FACTS = 500;
const MAX_SCREENPLAY_KNOWLEDGE_EVENTS = 300;
const MAX_SCREENPLAY_KNOWLEDGE_NODES = 300;
const MAX_SCREENPLAY_KNOWLEDGE_RELATIONSHIPS = 300;
const agentOutputAjv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });

const screenplayEpisodeArgumentsSchema = z.object({
  episodeNumber: z.number().int().min(1).max(1_000),
});
const screenplayQualityArgumentsSchema = z.object({
  episodeNumber: z
    .number()
    .int()
    .min(1)
    .max(1_000)
    .optional()
    .describe('检查指定集；项目只有一集正式剧本时可省略，由宿主自动定位。'),
});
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
      'continue：首次完成或接续原有未完成任务，复用有效成果，不会修改已完成方案。新返修按用户真正要改的正式层选择：用户改变整场人物路线、空间布局或导演表达才选 directing；纠正某镜的位置/动作以符合现有剧情和调度、修改景别/机位/内容/数量/声音/时长都选 shots。提到走位不等于重做导演，历史失败也不授权扩大本轮“只改这一镜”的范围；内部会检查实际来源问题。仅文字关键画面选 storyboard_panels。所选阶段会接续更新下游。',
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
interface ProjectCapability {
  readonly characterVisualReviewState: { context: SeriesCreativeDocumentContext | undefined };
  readonly abort: AbortController;
  readonly editorialReviews: Map<string, ScreenplayEditorialReview>;
  readonly sceneTaskDispatches: Set<string>;
  readonly sceneCandidateDispatches: Map<string, string>;
  readonly pendingEditorialReviews: Map<string, Promise<ScreenplayEditorialReview>>;
  readonly requestControllers: Map<string | number, AbortController>;
  readonly pendingQuestions: Map<string, PendingUserQuestion>;
  readonly questionListeners: Set<(request: PendingUserQuestionRequest) => void>;
  readonly confirmedDecisions: RuntimeConfirmedDecision[];
  revoked: boolean;
  readonly inFlight: Set<Promise<unknown>>;
  task: RuntimeTaskRecord | undefined;
  readonly loadedToolDomains: Set<RuntimeTaskDomain>;
  readonly detailedToolDomains: Set<RuntimeTaskDomain>;
  readonly creationToolsEnabled: boolean;
  readonly ownerSessionId: string;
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
  screenplayReviewStopped: Set<number>;
  screenplayRevisionFailures: number;
  storylineContextRead: boolean;
  storylineSaveAttempts: number;
  readonly toolScopeRefreshers: Set<() => void>;
}

interface PendingUserQuestionRequest {
  readonly requestId: string;
  readonly questions: readonly RuntimeQuestionItem[];
}

interface PendingUserQuestion extends PendingUserQuestionRequest {
  readonly reject: (reason: unknown) => void;
  readonly resolve: (answer: RuntimeQuestionAnswer) => void;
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
  readTaskContext?(): Promise<string | undefined>;
  setTask?(task: RuntimeTaskRecord): void;
  setCreativeContext?(runId: string, context: RuntimeCreativeContext): void;
  onQuestion?(listener: (request: PendingUserQuestionRequest) => void): () => void;
  answerQuestion?(
    requestId: string,
    answer: RuntimeQuestionAnswer,
  ): readonly RuntimeConfirmedDecision[];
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
  readonly reviewScreenplay?: (input: {
    readonly context: SeriesCreativeDocumentContext;
    readonly request: string;
    readonly episodeNumber: number;
    readonly selection: RuntimeModelSelection;
    readonly signal: AbortSignal;
  }) => Promise<ScreenplayEditorialReview>;
}

function isCharacterImageGenerationOnly(task: RuntimeTaskRecord) {
  if (task.intent.deliverable !== 'media_generation') return false;
  const { userMessage: message } = task;
  if (
    /(?:不要|不用|无需|不需要|先不|暂不|禁止)(?:再)?(?:生成|制作|做|画|出)?(?:任何)?(?:图片|图像|图|视频)/u.test(
      message,
    )
  ) {
    return false;
  }
  const asksForImage =
    /(生成|做出|做好|做成|画出|画好|画一?张|出图|补做|补一?张|缺一?张|来一?张|要一?张|做一?张|重新做|重做).{0,30}(图|图片|近景|表情|六宫格|姿态|服装)|(?:图|图片|近景|表情|六宫格|姿态|服装).{0,30}(生成|做出来|做好|做成|画出来|画好|画一?张|出图|补做|重新做|重做)/u.test(
      message,
    );
  const asksToEditPrompt =
    /(修改|调整|重写|优化|改).{0,12}(提示词|构图|光线|灯光|色调|画面描述)/u.test(message);
  const hasCharacterVisualTarget =
    /(人物|角色|主角|配角|演员|三视图|脸部|面部|近景|特写|表情|六宫格|动作姿态|姿势|服装|装造)/u.test(
      message,
    );
  return asksForImage && hasCharacterVisualTarget && !asksToEditPrompt;
}

function characterImageRoleFromMessage(message: string) {
  if (/表情/u.test(message)) return '六宫格表情表';
  if (/脸|面部|近景|特写/u.test(message)) return '正面脸部近景';
  if (/动作|姿态|姿势/u.test(message)) return '动作姿态表';
  if (/服装|衣服|装造/u.test(message)) return '服装拆解参考图';
  return '人物三视图合图';
}

function characterImageRegenerationRequested(message: string) {
  return /再画|重新生成|重新做|重做|再做/u.test(message);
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
  readonly #capabilities = new Map<string, ToolCapability>();
  readonly #kernel: KernelClient;
  readonly #logger: Logger;
  readonly #mediaGenerationExecutor: MediaGenerationJobExecutor | undefined;
  readonly #modelConfigurationProvider: ProjectModelConfigurationProvider | undefined;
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
    const resolvedSessionId = ownerSessionId ?? randomUUID();
    const capability: ProjectCapability = {
      characterVisualReviewState: { context: undefined },
      abort: new AbortController(),
      editorialReviews: new Map(),
      sceneTaskDispatches: new Set(),
      sceneCandidateDispatches: new Map(),
      pendingEditorialReviews: new Map(),
      requestControllers: new Map(),
      pendingQuestions: new Map(),
      questionListeners: new Set(),
      confirmedDecisions: [],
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
      ownerSessionId: resolvedSessionId,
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
      screenplayReviewStopped: new Set(),
      screenplayRevisionFailures: 0,
      storylineContextRead: false,
      storylineSaveAttempts: 0,
      toolScopeRefreshers: new Set(),
    };
    const binding = this.#issueCapability(capability);
    const statusReader = new ProjectDirectingToolService(this.#kernel, projectId);
    return {
      ...binding,
      readTaskContext: async () => {
        if (capability.task === undefined || !sceneProductionStatusRequested(capability.task)) {
          return undefined;
        }
        let latestError: unknown;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            return JSON.stringify(await statusReader.getLatestSceneTask());
          } catch (error) {
            latestError = error;
          }
        }
        throw latestError;
      },
      setCreativeContext: (runId, context) => {
        if (capability.task?.runId !== runId)
          throw new Error('Creative context does not belong to the active task.');
        capability.task = {
          ...capability.task,
          creativeContext: runtimeCreativeContextSchema.parse(context),
        };
      },
      setTask: (task) => {
        const validated = runtimeTaskRecordSchema.parse(task);
        if (
          validated.projectId !== capability.projectId ||
          validated.sessionId !== capability.ownerSessionId
        )
          throw new Error('Task scope does not belong to this project session.');
        capability.task = validated;
        capability.confirmedDecisions.splice(
          0,
          capability.confirmedDecisions.length,
          ...(validated.confirmedDecisions ?? []),
        );
        capability.loadedToolDomains.clear();
        capability.detailedToolDomains.clear();
        capability.screenplaySourceBlocked.clear();
        capability.screenplayRepairStopped.clear();
        capability.screenplayReviewStopped = new Set();
        for (const domain of validated.intent.readDomains ?? [])
          capability.loadedToolDomains.add(domain);
        if (validated.intent.deliverable !== 'answer')
          capability.loadedToolDomains.add(validated.intent.deliverable);
        else if (sceneProductionStatusRequested(validated))
          capability.loadedToolDomains.add('production');
        if (this.#internalWriting && validated.intent.mode !== 'answer')
          for (const domain of validated.intent.writeDomains)
            if (['story', 'characters', 'storyline', 'screenplay'].includes(domain))
              capability.loadedToolDomains.add(domain);
        capability.allowWrites = validated.intent.mode !== 'answer';
        capability.allowProjectCreation = validated.intent.mode === 'create_project';
        capability.allowProjectUpdate =
          validated.intent.mode === 'edit' && validated.intent.writeDomains.includes('project');
        for (const refresh of capability.toolScopeRefreshers) refresh();
      },
      beginTurn: (access) => {
        capability.task = undefined;
        rejectPendingQuestions(
          capability,
          new Error('The user question was replaced by a new turn.'),
        );
        capability.confirmedDecisions.length = 0;
        capability.sceneTaskDispatches.clear();
        capability.sceneCandidateDispatches.clear();
        capability.loadedToolDomains.clear();
        capability.detailedToolDomains.clear();
        capability.screenplaySourceBlocked.clear();
        capability.screenplayRepairStopped.clear();
        capability.screenplayReviewStopped = new Set();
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
        capability.storylineContextRead = false;
        capability.storylineSaveAttempts = 0;
        for (const refresh of capability.toolScopeRefreshers) refresh();
      },
      onQuestion: (listener) => {
        capability.questionListeners.add(listener);
        return () => capability.questionListeners.delete(listener);
      },
      answerQuestion: (requestId, input) => {
        const pending = capability.pendingQuestions.get(requestId);
        if (pending === undefined) throw new Error('这个问题已结束或不存在。');
        const { answer, decisions } = validateUserQuestionAnswer(pending, input);
        capability.pendingQuestions.delete(requestId);
        capability.confirmedDecisions.push(...decisions);
        pending.resolve(answer);
        return [...capability.confirmedDecisions];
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
          rejectPendingQuestions(capability, new Error('The runtime task ended.'));
        }
        this.#capabilities.delete(token);
      },
      cancel: async () => {
        if (capability.kind !== 'project') return;
        capability.revoked = true;
        capability.abort.abort();
        rejectPendingQuestions(capability, new Error('The runtime task was cancelled.'));
        this.#capabilities.delete(token);
        await Promise.allSettled([...capability.inFlight]);
      },
      url: this.#url,
    };
  }

  public async close(): Promise<void> {
    for (const capability of this.#capabilities.values()) {
      if (capability.kind !== 'project') continue;
      capability.revoked = true;
      capability.abort.abort();
      rejectPendingQuestions(capability, new Error('The tool gateway closed.'));
    }
    this.#capabilities.clear();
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

  async #handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://${LOOPBACK_HOST}`);
    if (url.pathname !== MCP_PATH && url.pathname !== USER_QUESTIONS_PATH) {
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
    if (url.pathname === USER_QUESTIONS_PATH) {
      await this.#handleUserQuestionRequest(request, response, capability, body);
      return;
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

  async #handleUserQuestionRequest(
    request: IncomingMessage,
    response: ServerResponse,
    capability: ToolCapability,
    body: unknown,
  ): Promise<void> {
    if (request.method !== 'POST' || capability.kind !== 'project') {
      response.writeHead(405, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'QUESTION_PROVIDER_UNAVAILABLE' }));
      return;
    }
    if (capability.revoked || capability.questionListeners.size === 0) {
      response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'QUESTION_UI_UNAVAILABLE' }));
      return;
    }
    const parsed = z
      .object({
        questions: runtimeQuestionItemSchema.array().min(1).max(3),
        requestId: z.uuid(),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success || capability.pendingQuestions.has(parsed.data.requestId)) {
      response.writeHead(parsed.success ? 409 : 400, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({ error: parsed.success ? 'QUESTION_ALREADY_PENDING' : 'INVALID_QUESTION' }),
      );
      return;
    }
    const requiredQuestions = unresolvedRequiredCreativeQuestions(capability);
    const matchesRequired = sameQuestions(parsed.data.questions, requiredQuestions);
    const allowsDynamic = permitsDynamicCreativeQuestions(capability, parsed.data.questions);
    if (!matchesRequired && !allowsDynamic) {
      response.writeHead(422, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({
          error: 'QUESTION_NOT_PLANNED',
          message: '当前任务没有这些待确认的剧情选择；内部技术故障不能转成用户问题。',
        }),
      );
      return;
    }
    let settled = false;
    const answer = new Promise<RuntimeQuestionAnswer>((resolve, reject) => {
      capability.pendingQuestions.set(parsed.data.requestId, {
        ...parsed.data,
        reject,
        resolve,
      });
    });
    const pending = capability.pendingQuestions.get(parsed.data.requestId)!;
    const close = () => {
      if (settled || capability.pendingQuestions.get(pending.requestId) !== pending) return;
      capability.pendingQuestions.delete(pending.requestId);
      pending.reject(new Error('The question connection closed before the user answered.'));
    };
    request.once('aborted', close);
    response.once('close', close);
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.write(' ');
    const keepalive = setInterval(() => {
      if (!response.destroyed && !response.writableEnded) response.write(' ');
    }, 15_000);
    keepalive.unref();
    for (const listener of capability.questionListeners) listener(pending);
    try {
      const result = await answer;
      settled = true;
      response.end(JSON.stringify(result));
    } catch (error) {
      settled = true;
      if (!response.writableEnded) response.end(JSON.stringify({ error: String(error) }));
    } finally {
      clearInterval(keepalive);
      request.off('aborted', close);
      response.off('close', close);
      if (capability.pendingQuestions.get(pending.requestId) === pending)
        capability.pendingQuestions.delete(pending.requestId);
    }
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
              capabilityAllowsTool(capability, name),
          );
          return runTool(async () => ({
            available: false,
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
              : {}),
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
      async () => {
        // Old query tools enforce this themselves. Task tools and persisted drafts
        // must check the current project policy even when no formal read is needed.
        if (capability.task) await this.#assertProjectAccess(capability);
      },
    );
    server.registerTool(
      'project.create',
      {
        description:
          '用户明确要求新建项目时调用。无需先选择项目或激活创作技能。创建项目包、保存创作简报并将当前对话绑定到新项目；不生成故事正文。请将用户提到的题材、风格、创作要求和禁用情节分别填写到 genre、tone、requirements、exclusions，不能遗漏。必须显式填写 structureKind 和对应时长：用户说单部、短片或电影时用 single，并把分钟换算成 targetDurationSeconds；用户说系列或多集时用 series，并填写总集数和每集秒数。用户确实未说明结构时，显式提交界面默认 series、24 集、每集 90 秒。其他未提供规格采用界面默认值。重复调用同一回合只会返回同一个项目；不要自行生成幂等键或项目 ID。',
        inputSchema: flatProjectCreateArgumentsSchema,
      },
      async (arguments_) =>
        runTool(async () => {
          if (!capability.allowProjectCreation)
            throw new ProjectAgentToolError(
              'PROJECT_CREATION_NOT_AUTHORIZED',
              '本轮没有新建项目的明确要求。',
            );
          const input = assembleFlatProjectCreate(
            stripUnstatedProjectCreationPrivacy(arguments_, capability.task?.userMessage),
          );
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
      undefined,
      (input) => {
        if (input.workflow === 'storyboard-character-frame')
          return ensureBundledCharacterReferencePreset(this.#kernel, this.#validateWorkflow, input);
        if (!input.connection)
          throw new ProjectAgentToolError(
            'DEPENDENCY_ERROR',
            '当前没有可读取工作流库的 ComfyUI 连接。',
          );
        return ensureRemoteCharacterReferencePreset(this.#kernel, this.#validateWorkflow, {
          ...input,
          connection: input.connection,
        });
      },
      async (input) =>
        (
          await (
            input.view === 'expression_sheet'
              ? persistTurnaroundExpressionCrop
              : input.view === 'face_closeup'
                ? persistTurnaroundFaceCrop
                : persistTurnaroundFullBodyCrop
          )(this.#kernel, input.projectId, input.artifactId, input.expectedSha256)
        ).crop,
      async (input) =>
        (
          await persistTurnaroundFullBodyCrop(
            this.#kernel,
            input.projectId,
            input.artifactId,
            input.expectedSha256,
          )
        ).crop,
      (input) => ensureBundledCharacterTextPreset(this.#kernel, this.#validateWorkflow, input),
      (input) =>
        ensureBundledMultiReferenceVideoPreset(this.#kernel, this.#validateWorkflow, input),
      (input) =>
        persistTurnaroundVideoReferences(
          this.#kernel,
          input.projectId,
          input.artifactId,
          input.expectedSha256,
        ),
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
    const generateCharacterImage = async (
      input: z.infer<typeof generateCharacterImageArgumentsSchema>,
      taskId: string,
    ) => {
      try {
        return await mediaGeneration.generateCharacterImage(input, taskId);
      } catch (error) {
        if (
          !(error instanceof ProjectAgentToolError) ||
          error.code !== 'CONFLICT' ||
          !error.message.includes('图片提示词受上游修改影响')
        )
          throw error;
        await mainAgentCharacterVisual.readContext();
        await mainAgentCharacterVisual.reviewSources({
          changeKey: `character-generation-review-${taskId.replaceAll('-', '').slice(0, 24)}`,
          reviewSummary:
            '为当前人物图片生成核对正式故事与人物来源；身份、装造和现有图片提示词保持不变。',
        });
        const refreshed = await mainAgentCharacterVisual.readContext();
        const requestedRole = input.role ?? '人物三视图合图';
        const character = refreshed.characterVisual?.current.content.characters.find((item) =>
          [item.characterId, item.characterKey, item.name].includes(input.character),
        );
        const prompts =
          character?.prompts.filter(
            (item) =>
              item.status === 'review_required' &&
              (item.view === 'turnaround_sheet' ||
                characterImagePromptGenerationRole(item.view) === requestedRole),
          ) ?? [];
        for (const [index, prompt] of prompts.entries())
          await mainAgentCharacterVisual.revisePrompt({
            assetKind: prompt.assetKind,
            changeKey: `character-prompt-review-${taskId.replaceAll('-', '').slice(0, 24)}-${String(index + 1)}`,
            characterKey: character!.characterKey,
            editNote: '生成前复核：继续使用当前人物身份、装造和图片提示词。',
            editScope: prompt.editScope,
            instruction: '保持当前人物身份、装造和图片提示词不变，确认用于本次图片生成。',
            negativePrompt: prompt.effectiveNegativePrompt,
            positivePrompt: prompt.effectivePositivePrompt,
            promptSide: 'both',
            view: prompt.view,
          });
        return mediaGeneration.generateCharacterImage(input, taskId);
      }
    };
    const mainAgentStoryline = new ProjectMainAgentStorylineToolService(
      this.#kernel,
      capability.projectId,
      capability.modelSelection,
      creativeDocuments,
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
          const context = await creativeDocuments.readSeriesContext();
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
      'world.save',
      {
        description:
          '为已有故事创建或修改右侧“世界”中的正式世界设定。用户只要求补充、保存或修改世界设定时必须优先调用本工具，不要调用 story.write，也不要把世界内容写进故事前提。直接提交 timeAndPlace、worldPremise、governingRules 三个字段；服务端只更新正式 world 并保留故事其余内容。',
        inputSchema: worldSaveArgumentsSchema.shape,
      },
      async (arguments_) =>
        runTool(async () => {
          return creativeDocuments.saveWorld(arguments_);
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
          const [continuity, context] = await Promise.all([
            creativeDocuments.checkStoryContinuity(),
            creativeDocuments.readSeriesContext(),
          ]);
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
          '仅当用户明确要求修改某种人物图片的构图、光线或提示词时使用，为已有正式人物重写该用途的英文提示词并保存。只是生成图片时不要调用；media_generation.generate_character_image 会直接使用已经保存的当前提示词。只传人物名称、view 与修改要求，内部自动读取身份装造、调用当前模型并校验版本；无需先 get_context 或手写提示词。默认只改正向，反向用 side=negative。重复同一要求自动复用，明确再写一版用 regenerate=true。此工具不创建人物身份，不修改身份装造，不生成图片。',
        inputSchema: prepareCharacterPromptSchema.shape,
      },
      (input) =>
        runTool(async () => {
          if (!this.#prepareCharacterPrompt || !capability.projectId || !capability.task)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '人物提示词准备服务尚未就绪。');
          if (isCharacterImageGenerationOnly(capability.task))
            return generateCharacterImage(
              {
                character: input.character,
                role: characterImagePromptGenerationRole(input.view),
                regenerate: characterImageRegenerationRequested(capability.task.userMessage),
              },
              capability.task.runId,
            );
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
                : '这是局部修订任务。调用 storyline.develop_episode，按 events 与 fields 定位范围，内部读取原文并修复保存；只读取或口头判断不算完成。',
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
      'project.list_sources',
      {
        description:
          '列出当前项目已登记的原始素材和导入文件元数据，不读取文件路径或文件正文。用户询问导入了什么、有哪些小说、剧本或参考素材时调用。',
        inputSchema: projectListSourcesArgumentsSchema.shape,
      },
      async (arguments_) => runTool(() => queries.listSources(arguments_)),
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
          '查询场景顺序、地点或交替时使用 screenplay.list_scenes。仅在用户要求审查原文或使用详细字段编辑时读取；screenplay.develop 会内部读取，无需预先调用。本工具返回某一集完整文学剧本所需上下文：项目时长、只供防矛盾使用的全剧真相与结局、该集大纲、该集人物状态、关系、该集正式故事线事件，以及现有正式分集剧本。正文只能使用 informationBoundary.allowedSources 中当前集已经成立的信息，严禁把后续集的首次揭示、证据、道具或关系变化提前写入。已有剧本通过 currentEpisode.editableContent 返回完整底稿。创作与精修统一使用 screenplay.develop；不要在主会话组装正文或恢复旧草稿工具。',
        inputSchema: screenplayEpisodeArgumentsSchema.shape,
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
        editorialScores.every((score) => score >= 3);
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
                : '根据问题证据用 screenplay.develop 定位并修复授权场次，内部读取正式正文。不要为了时长标签反复扩写。'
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
    const checkScreenplayQuality = async (
      input: z.infer<typeof screenplayQualityArgumentsSchema> = {},
    ) => {
      let episodeNumber = input.episodeNumber ?? capability.screenplayContext?.episodeNumber;
      if (episodeNumber === undefined) {
        const context = await creativeDocuments.readSeriesContext();
        const episodeNumbers = [
          ...new Set(context.screenplays.map((item) => item.current.content.episodeNumber)),
        ].toSorted((left, right) => left - right);
        if (episodeNumbers.length === 0)
          throw new ProjectAgentToolError(
            'SCREENPLAY_EPISODE_REQUIRED',
            '项目还没有正式剧本，无法执行质量检查。',
          );
        if (episodeNumbers.length > 1)
          throw new ProjectAgentToolError(
            'SCREENPLAY_CONTEXT_REQUIRED',
            '项目有多集正式剧本，请在 screenplay.check_quality 中传入 episodeNumber。',
          );
        episodeNumber = episodeNumbers[0]!;
      }
      if (capability.screenplayContext?.episodeNumber !== episodeNumber)
        await refreshScreenplayCapability(capability, creativeDocuments, episodeNumber);
      const stoppedReviews = capability.screenplayReviewStopped;
      if (stoppedReviews.has(episodeNumber))
        throw new ProjectAgentToolError(
          'QUALITY_REVIEW_STOPPED',
          '本任务的正式审读已停止，不能重复审查或重新生成；请报告已保存版本与审读失败原因，等待新的用户任务。',
        );
      try {
        return await boundedReview(
          inspectScreenplayQuality,
          AbortSignal.any([capability.abort.signal, requestSignal]),
        );
      } catch (error) {
        stoppedReviews.add(episodeNumber);
        throw error;
      }
    };
    server.registerTool(
      'screenplay.check_quality',
      {
        description:
          '这是耗时的完整模型审查；可直接检查已保存的正式剧本，不需要先调用 screenplay.get_context。项目只有一集正式剧本时 episodeNumber 可省略，多集项目必须指定集号。查询场景数量、顺序或交替请用 screenplay.list_scenes，不要为普通内容查询启动审查。审查刚刚保存的正式剧本版本，而不是保存前草稿。返回当前集的对白粗估范围、未计时部分、剧情容量审读、问题证据和 repairTargets 场景索引。需要返修时 screenplay.develop 内部读取对应正式版本并修复授权范围，质检不重复回传整篇剧本。当前集 P0/P1 必须修复并重检；P2 线索交由独立审稿核实，确认实质问题才返修。episodeReport.status=ready 只代表结构检查通过，仍需独立审稿接受。全剧未写完是全局覆盖问题，不阻止单集验收。只有 episodeAccepted=true 才能报告文学初稿通过，不能据此宣称全片分钟数已验证。timingReviewPending=true 时交付已有稿并说明待试读或分镜计时，不反复扩写或重跑审读。',
        inputSchema: screenplayQualityArgumentsSchema.shape,
      },
      async (input) =>
        runTool(async () => compactInternalScreenplayQuality(await checkScreenplayQuality(input))),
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
        objective: capability.task.intent.objective,
        constraints: capability.task.intent.constraints ?? [],
        confirmedDecisions: [...capability.confirmedDecisions],
        creativeContext: capability.task.creativeContext,
        originalRequest: capability.task.intent.continuesPrevious
          ? capability.task.authorizationSource
          : capability.task.userMessage,
        continuesPrevious: capability.task.intent.continuesPrevious,
        regenerate: input.regenerate,
        signal: AbortSignal.any([capability.abort.signal, requestSignal]),
      };
    };
    server.registerTool(
      'character_visual.develop',
      {
        description:
          '仅当用户明确要求新建或修改人物身份、脸型、发型、体型、肤色、服装或配饰时使用。不能用来读取、核对或为图片生成做准备；生成已有用途的图片直接调用 media_generation.generate_character_image。用户原话由宿主注入，不传 instruction 或正文。已有该人物设计时传准确人物和 fields，明确完整复核才用 rewriteWhole；首次或补建指定人物只传 character，不传 fields，无需重写其他人物；整套首次设计省略人物和字段，媒介继承项目。内部读取正式事实、创作审读、编译各图片用途并保存。其他人物和手工提示词保留，受影响手工提示词标待复核。只写文字设计，不生成或确认图片。',
        inputSchema: developCharacterVisualSchema,
      },
      (input) =>
        runTool(async () => {
          if (!this.#internalCharacterVisual)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部人物视觉服务尚未就绪。');
          if (capability.task && input.character && isCharacterImageGenerationOnly(capability.task))
            return generateCharacterImage(
              {
                character: input.character,
                role: characterImageRoleFromMessage(capability.task.userMessage),
                regenerate: characterImageRegenerationRequested(capability.task.userMessage),
              },
              capability.task.runId,
            );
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
      'media_generation.generate_shot_frames',
      {
        description:
          '实际生成一个正式镜头的首帧、尾帧或两者时使用的首选入口。只传集号、场号、镜头编号和 frames；用户要求由宿主注入。内部会刷新当前正式镜头，按真实工作流能力编译英文提示词，选择现有人物参考工作流，绑定该镜头的正式人物图片，并按首帧、尾帧顺序提交，避免并行准备冲突。不要先读工作区、准备提示词、导入或发布工作流，也不要再调用 create_job。只提交图片候选供用户查看，不生成视频、不自动采用。',
        inputSchema: generateShotFramesSchema,
      },
      (input) =>
        runTool(async () => {
          if (!this.#internalImagePrompt)
            throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部图片生成服务尚未就绪。');
          if (!capability.task)
            throw new ProjectAgentToolError('SCOPE_REQUIRED', '请先明确首尾帧图片生成任务。');
          return this.#internalImagePrompt.generateShotFrames(
            creationTask(input),
            input,
            mediaGeneration,
          );
        }),
    );
    server.registerTool(
      'director.prepare_shot_prompt',
      {
        description:
          '为一个正式镜头内部编写并保存英文视频提示词。只传集、场、镜头编号和要求，可选视频预设名称；内部读取本镜动作、多图参考元数据和现有工作流能力，绑定版本，无需预读工作台或手写提示词。缺少正式参考图或规格时先返回缺项，不循环生成。只保存文字，不确认、不生成视频。',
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
      (input) =>
        runTool(async () => {
          assertRequiredCreativeQuestionsResolved(capability);
          return this.#internalWriting!.story(creationTask(input), input);
        }),
    );
    server.registerTool(
      'characters.develop',
      {
        description:
          '内部读取正式故事，为人物与关系建立或优化完整设计。只传要求；指定 character 名称时必须用 fields 明确用户要求修改的字段，内部输出只能包含这些字段，关系及其他人物保留。首次整套设计不填 character。无需先读人物包或逐字段写入，不生成图片。',
        inputSchema: developCharactersSchema,
      },
      (input) =>
        runTool(async () => {
          assertRequiredCreativeQuestionsResolved(capability);
          return this.#internalWriting!.characters(creationTask(input), input);
        }),
    );
    server.registerTool(
      'storyline.develop_episode',
      {
        description:
          '为指定集创建或优化正式故事线。内部一次读取本集故事、人物关系、前集衔接和当前事件，编写状态与知情变化并校验保存。首次只传集号与要求；已有故事线局部修改使用 events（事件标题或键）和 fields，内部强制保留其他事件与字段。明确整集重写才用 rewriteWhole=true。不必预读全文或逐条填写事件。',
        inputSchema: developStorylineSchema,
      },
      (input) =>
        runTool(async () => {
          assertRequiredCreativeQuestionsResolved(capability);
          return this.#internalWriting!.storyline(creationTask(input), input);
        }),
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
          assertRequiredCreativeQuestionsResolved(capability);
          const task = creationTask(input);
          const stoppedReviews = capability.screenplayReviewStopped;
          if (capability.screenplaySourceBlocked.has(input.episodeNumber))
            throw new ProjectAgentToolError(
              'SOURCE_REVIEW_OUTSIDE_SCOPE',
              '本场已保存，上游来源待复核且超出本轮范围。不要再次生成；请报告已完成内容和待复核缺项。',
            );
          if (
            capability.screenplayRepairStopped.has(input.episodeNumber) ||
            capability.screenplayReviewStopped.has(input.episodeNumber)
          )
            throw new ProjectAgentToolError(
              'REPAIR_LIMIT_REACHED',
              '本集内部返修已停止，不能在同一任务重新生成；请报告已保存内容与具体待解决问题。',
            );
          assertScreenplaySaveAvailable(capability.screenplayQualityCheckRequired);
          const prerequisiteContext = await creativeDocuments.readSeriesContext();
          if (needsInitialScreenplayStoryline(prerequisiteContext, input)) {
            task.signal.throwIfAborted();
            await this.#internalWriting!.storyline(
              {
                ...task,
                instruction: `为用户已委托的首次第${input.episodeNumber}集剧本准备本集缺失的故事线。严格复用已保存故事、人物和关系，只把本集既定事件转成写剧本所需的因果与状态依据，不扩写其他集或改动上游。原始创作要求：${task.instruction}`,
              },
              developStorylineSchema.parse({ episodeNumber: input.episodeNumber }),
            );
            task.signal.throwIfAborted();
          }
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
          try {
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
            if (result.qualityPending === true) stoppedReviews.add(input.episodeNumber);
            return result;
          } catch (error) {
            if (isTerminalInternalScreenplayFailure(error))
              capability.screenplayRepairStopped.add(input.episodeNumber);
            throw error;
          }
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
          '按普通集数和场次读取正式分镜。默认只返回数量、时长、连续性与发布状态摘要，业务工具内部读取完整作品，不要在自动制作前重复预读。只有明确审查详细镜头内容并先调用 tool.load(detail=true) 后，才返回镜头、表演、声音、关键画面等详情。episodeNumber 可省略，此时 sceneNumber 为全剧正式场景顺序；指定时为该集内场次。',
        inputSchema: storyboardGetSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, sceneNumber }) =>
        runTool(() =>
          queries.getStoryboardScene(
            { episodeNumber, sceneNumber },
            capability.creationToolsEnabled &&
              capability.task !== undefined &&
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
          '仅当用户明确说“先出候选，不要采用”或“每一步等我确认”时，生成未采用的镜头候选。普通“把这场分镜做好给我看”“先看文字方案”“先不用出图”必须使用 autonomously_remake_scene，不能选本工具替代完整制作。本工具只处理正式剧本与已采用导演方案后的镜头候选，不补前置、不保存为正式镜头、不完成分镜板。只传集数、场次；宿主等待结果。一次请求只启动一次。',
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
          '用户委托完成、设计或重做某一场文字制作时的默认入口，例如“帮我把开头这场设计成分镜，先看文字方案”；内部补齐导演设计等前置步骤并保存文字结果。仅用户明确要求每步确认或不要采用时改走候选入口。同一用户请求每场只调用一次；已明确委托整段或多场时，覆盖全部授权场次，不擅自扩大到未委托的场。首次完成、取消后继续或失败恢复用 restartFrom=continue，程序核对版本并从缺失或过期阶段接续，保留有效成果。用户明确修改导演表达用 directing，修改镜头数量、内容、表演、摄影或声音用 shots，只修改文字关键画面用 storyboard_panels。明确指定阶段时，过期上游会返回缺项并停止，不能改用 continue 或更早阶段绕过原始保留范围；自动补齐下游、采用通过校验的文字方案、检查连续性并保存文字时间轴。不会生成图片或视频。宿主等待一段时间且不消耗模型步骤轮询；用户仍可输入并排队。超过等待时限时任务继续在后台自动修复；不要重复启动本场或连续轮询，接续派发用户已委托的其他场，每场一次。全部已派发后说明仍在后台处理，无需让用户催促下一场；返回 completed 才能说明相应成果完成。',
        inputSchema: storyboardAutonomousRemakeSceneArgumentsSchema.shape,
      },
      async ({ episodeNumber, instruction, restartFrom, sceneNumber, directingScope }) =>
        runTool(async () => {
          const taskRunId = capability.task?.runId;
          const startingStage = capability.task?.intent.productionStartingStage ?? restartFrom;
          return directing.autonomouslyRemakeScene(
            { episodeNumber, sceneNumber },
            productionCreatorInstruction(
              capability.task,
              capability.task ? '' : (instruction ?? ''),
            ),
            await this.#resolveStoryAgentProvider(capability),
            startingStage === 'continue' ? null : startingStage,
            AbortSignal.any([capability.abort.signal, requestSignal]),
            directingScope,
            (scriptSceneId) => {
              if (taskRunId === undefined) return 'start';
              const key = `${taskRunId}:${scriptSceneId}`;
              const candidateQuery = capability.sceneCandidateDispatches.get(key);
              if (candidateQuery)
                throw new ProjectAgentToolError(
                  'SCENE_ALREADY_DISPATCHED',
                  `本轮已派发候选任务，不能改用整场制作重新生成。只用 ${candidateQuery} 读取本次候选结果，不要查询或取消历史整场任务。`,
                );
              const claim = claimSceneDispatch(
                capability.sceneTaskDispatches,
                taskRunId,
                scriptSceneId,
              );
              if (claim === 'start')
                for (const refresh of capability.toolScopeRefreshers) refresh();
              return claim;
            },
          );
        }),
    );
    server.registerTool(
      'storyboard.get_scene_task',
      {
        description:
          '读取指定集、场的自动文字制作任务真实进度、当前阶段及失败原因，是回答“刚才那场怎么样”“分镜做好了吗”等状态问题的唯一依据。仅查询进度时 waitForCompletion=false；已授权完成任务但前次宿主等待到时限时，用 true 继续等待同一后台任务，不能重新启动。等待由宿主执行，不需要模型轮询。只有 completed 才表示文字流程完成，图片视频另行生成。向用户说明作品阶段与可理解的具体原因，不展示内部编号，也不要要求用户重置任务。',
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
          '读取当前项目的 ComfyUI 连接、预设、提示词模板和任务状态摘要。人物图片直接先调用 media_generation.generate_character_image，无需预读工作区；拿到 jobId 后追踪任务传 jobId 和 waitSeconds（最多 45 秒），避免反复查询。只有核对某次生成的完整提示词、来源和参考绑定证据时，同时传 jobId 与 includeDetails=true；摘要不等于已核对绑定或图像质量。',
        inputSchema: mediaGenerationGetWorkspaceArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.getAgentWorkspace(input)),
    );
    server.registerTool(
      'media_generation.generate_character_image',
      {
        description:
          '生成人物图片的首选入口，也是实际生成请求的第一步。只传 character（人物姓名）和 role（图片用途，默认人物三视图合图）；表情图的 role 必须传“六宫格表情表”，不要传 view。可选已有预设名称。宿主会为尚无视觉目标的人物建立完整视觉与提示词，并自动准备已授权的内置文生图或人物图生图工作流、真实试跑、发布预设、选择当前人物参考图；脸部近景需要时自动制作可追溯裁切。不必先读取图片工作区或整套提示词，不传模型参数或内部编号，不调用 develop 或 prepare_prompt 做生成准备，也不要手工配置工作流。每个人物和用途调用一次，结果供用户选择，不能自行采用。',
        inputSchema: generateCharacterImageArgumentsSchema,
      },
      (input) =>
        runTool(async () => {
          if (!capability.task)
            throw new ProjectAgentToolError('SCOPE_REQUIRED', '请先明确人物图片任务。');
          const visualContext = await mainAgentCharacterVisual.readContext();
          const hasCharacterTarget = visualContext.imageGenerationTargets.some((target) =>
            [target.targetId, target.name].includes(input.character),
          );
          if (
            !hasCharacterTarget &&
            capability.task.intent.writeDomains.includes('character_visual')
          ) {
            if (!this.#internalCharacterVisual)
              throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '内部人物视觉服务尚未就绪。');
            try {
              await this.#internalCharacterVisual.develop(creationTask({ regenerate: false }), {
                character: input.character,
                regenerate: false,
                rewriteWhole: false,
              });
            } catch (error) {
              if (!isInternalCharacterVisualPreparationFailure(error)) throw error;
              throw new ProjectAgentToolError(
                'CHARACTER_VISUAL_PREPARATION_FAILED',
                '人物视觉准备尚未完成，图片任务还没有提交。可以直接再试一次，系统会继续内部校正。',
              );
            }
          }
          return generateCharacterImage(input, capability.task.runId);
        }),
    );
    server.registerTool(
      'media_generation.generate_character_video',
      {
        description:
          '用当前人物三视图生成约五秒的真实人物视频。用户只需说人物、动作、场景或镜头感觉；把这些要求整理为简洁英文 action 后直接调用，不要让用户选择工作流、节点、模型、首帧或尾帧。宿主会从当前人物图确定性准备正面、侧面、背面、脸部和完整设定图五张可追溯参考，自动试跑并发布云端 H3 多图工作流，再提交耐久任务。不会自动采用候选。',
        inputSchema: generateCharacterVideoArgumentsSchema,
      },
      (input) =>
        runTool(async () => {
          if (!capability.task)
            throw new ProjectAgentToolError('SCOPE_REQUIRED', '请先明确人物视频任务。');
          return mediaGeneration.generateCharacterVideo(input, capability.task.runId);
        }),
    );
    server.registerTool(
      'media_generation.create_job',
      {
        description:
          '仅当用户明确要求实际生成图片或视频时调用。必须使用工作区中已发布且适配当前对象的 presetVersionId，并提交经过该工作流能力检查、可直接执行的完整英文提示词。人物图优先调用 media_generation.generate_character_image；仅需要显式控制参数或裁切参考图时用本工具。人物图先读取 character_visual.get_context 的 imageGenerationTargets，使用其中的 targetId 和 role，不得自行起名；context 中保留 promptId、visualVersionId 和 lookId。人物派生图默认 reference 模式，必须选择检查过的同人物当前视觉／装造版本 characterReferenceCandidateId；省略时仅使用已采用的唯一主三视图。当前优先使用已有模型图生图，系统自动绑定 source_image 或 character_reference 端口，无需先下载新模型；图生图默认 denoise 0.30，保留明确指定的有效参数。只有无图片人物的首次三视图可用 characterGenerationMode: initial_design；禁止派生图退回纯文生图。工作流不支持 negative_prompt 时 negativePrompt 必须为空。分镜人物参考由宿主根据正式镜头自动定位当前人物图片、选择现有参考工作流并绑定，不需要自行查找人物图片 ID 或拼接图片端口，不能用文字代替人物图片。其他参考图或编辑必须按 get_workspace 返回的 inputSlots 为每个图片端口提供 referenceImages，使用同项目素材 artifactId 和真实 sha256；不得复用模板文件名。成功后会由桌面执行器真实提交到 ComfyUI，不是只保存数据。requestKey 在同一用户意图内保持稳定，重试已有失败任务应改用 media_generation.retry_job。',
        inputSchema: mediaGenerationCreateJobArgumentsSchema.shape,
      },
      async (input) =>
        runTool<Record<string, unknown>>(async () => {
          if (
            capability.task &&
            input.targetType === 'character' &&
            isCharacterImageGenerationOnly(capability.task)
          ) {
            return (await generateCharacterImage(
              {
                character: input.targetId,
                role: input.role,
                regenerate: characterImageRegenerationRequested(capability.task.userMessage),
              },
              capability.task.runId,
            )) as Record<string, unknown>;
          }
          return (await mediaGeneration.createJob(input)) as Record<string, unknown>;
        }),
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
          '仅当用户明确选择某个真实候选，或在发起生成时已明确授权自动采用时调用。只需 candidateId，可选素材名称；正式素材编号、版本与人物/场景/道具/分镜绑定由宿主自动处理，不传 artifactId 或 assetId，不必预先创建素材。不得仅因任务完成就自行采用。',
        inputSchema: mediaGenerationAdoptCandidateArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.adoptCandidate(input)),
    );
    server.registerTool(
      'media_generation.present_candidates',
      {
        description:
          '在当前回复的这个位置向用户展示已存在的图片或视频候选。先取得真实候选 ID，只选择当前说明需要用户查看的项目，并按希望出现的顺序传入；一次最多六项。查询、生成、审图和采用工具本身不会决定对话里的展示位置。不要为了展示而重复生成、采用或拼接素材 URL。',
        inputSchema: mediaGenerationPresentCandidatesArgumentsSchema.shape,
      },
      async (input) => runTool(() => mediaGeneration.presentCandidates(input)),
    );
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
    const selection = capability.modelSelection;
    const reasoningEffort = capability.task?.intent.writeDomains.includes('production')
      ? productionReasoningEffort(
          selection.modelId,
          selection.reasoningEffort,
          profile?.models.find((model) => model.id === selection.modelId)?.reasoningEfforts ?? [],
        )
      : selection.reasoningEffort;
    return { ...provider, reasoningEffort };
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
        capability.outputTool.parameters,
      );
      try {
        if (request.params.name === OUTPUT_FIELD_REPAIR_TOOL) {
          output = capability.fieldRepair!.apply({ _outputRepair: request.params.arguments ?? {} });
          output = normalizeAgentOutputArguments(
            output,
            capability.outputTool.name,
            capability.outputTool.parameters,
          );
        } else {
          capability.fieldRepair?.clear();
        }
      } catch (error) {
        // Report schema problems in allowed replacements in the same rejected receipt.
        // This preview never enters capture and never changes the pending candidate.
        const preview = capability.fieldRepair?.preview({
          _outputRepair: request.params.arguments ?? {},
        });
        const issues =
          preview && !capability.validateOutput(preview)
            ? ajvOutputIssues(
                selectAgentOutputErrors(
                  capability.validateOutput.errors ?? [],
                  capability.outputTool.parameters,
                  preview,
                ),
                preview,
                capability.outputTool.parameters,
              )
            : [];
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                code: 'OUTPUT_REPAIR_INVALID',
                message: error instanceof Error ? error.message : 'Invalid repair request.',
                issues: issues.slice(0, 64),
                totalIssueCount: issues.length,
                ...(capability.fieldRepair?.feedback()
                  ? { repair: capability.fieldRepair.feedback() }
                  : {}),
              }),
            },
          ],
          isError: true,
        };
      }
      const jsonContainers = normalizeAgentOutputJsonContainers(
        output,
        capability.outputTool.parameters,
      );
      const nullCarriers = normalizeAgentOutputNullCarriers(
        jsonContainers.output,
        capability.outputTool.parameters,
      );
      const normalized = normalizeAgentOutputNumericEnums(
        nullCarriers.output,
        capability.outputTool.parameters,
      );
      const integerStrings = normalizeAgentOutputIntegerStrings(
        normalized.output,
        capability.outputTool.parameters,
      );
      output = integerStrings.output;
      capability.validateOutput(output);
      const undeclared = removeAgentOutputAdditionalProperties(
        output,
        selectAgentOutputErrors(
          capability.validateOutput.errors ?? [],
          capability.outputTool.parameters,
          output,
        ),
      );
      output = undeclared.output as Record<string, unknown>;
      const normalizationReceipt = {
        ...(jsonContainers.paths.length
          ? {
              jsonContainerNormalizations: jsonContainers.paths.slice(0, 32),
              jsonContainerNormalizationCount: jsonContainers.paths.length,
            }
          : {}),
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
        ...(integerStrings.normalizations.length
          ? {
              integerStringNormalizations: integerStrings.normalizations.slice(0, 32),
              integerStringNormalizationCount: integerStrings.normalizations.length,
            }
          : {}),
        ...(undeclared.paths.length
          ? {
              undeclaredFieldRemovals: undeclared.paths.slice(0, 32),
              undeclaredFieldRemovalCount: undeclared.paths.length,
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
  schema: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const keys = Object.keys(output);
  const root = resolveOutputSchema(schema, schema);
  const rootProperties =
    root.properties !== null && typeof root.properties === 'object'
      ? (root.properties as Readonly<Record<string, unknown>>)
      : {};
  const wrapperKey = keys.length === 1 ? keys[0] : undefined;
  const nested = wrapperKey === undefined ? undefined : output[wrapperKey];
  const canUnwrap =
    nested !== null &&
    typeof nested === 'object' &&
    !Array.isArray(nested) &&
    (wrapperKey === toolName ||
      (['data', 'output', 'result', 'review'].includes(wrapperKey ?? '') &&
        Object.keys(nested).some((key) => Object.hasOwn(rootProperties, key))));
  const unwrapped = canUnwrap ? (nested as Readonly<Record<string, unknown>>) : output;
  const decoded = SCHEMA_CONTAINER_OUTPUT_TOOLS.has(toolName)
    ? normalizeSerializedSchemaContainers(unwrapped, schema, schema)
    : unwrapped;
  const optionalArrays = normalizeOptionalEmptyArrays(decoded, schema, schema) as Readonly<
    Record<string, unknown>
  >;
  if (!STRUCTURED_REVIEW_OUTPUT_TOOLS.has(toolName)) return optionalArrays;
  const normalized = normalizeReviewSchemaContainers(optionalArrays, schema, schema) as Readonly<
    Record<string, unknown>
  >;
  return normalizeMissingReviewArrays(normalized, schema);
}

const SCHEMA_CONTAINER_OUTPUT_TOOLS = new Set([
  'submit_creation',
  'submit_creation_repairs',
  'submit_creation_repair_scope',
  'submit_scene_directing_candidate',
  'submit_scene_shot_candidate',
  'submit_scene_shot_quality_review',
  'submit_shot_coverage_bindings',
  'submit_shot_local_repairs',
  'submit_shot_review_local_repairs',
  'submit_shot_review_state_repairs',
  'submit_shot_state_declarations',
  'submit_staging_source_consistency',
  'submit_storyboard_panel_candidate',
]);

/**
 * MiniMax-compatible tool calls can preserve valid JSON containers as strings.
 * Decode only when the loaded schema requires exactly one container type; the
 * ordinary complete-schema validation remains the adoption authority.
 */
function normalizeSerializedSchemaContainers(
  value: unknown,
  schema: unknown,
  rootSchema: Readonly<Record<string, unknown>>,
): unknown {
  const resolved = resolveOutputSchema(schema, rootSchema);
  const alternatives = schemaAlternatives(resolved, rootSchema);
  if (alternatives.length > 0 && alternatives.every((candidate) => candidate.type === 'null'))
    return null;
  if (
    alternatives.length > 0 &&
    alternatives.every((candidate) => candidate.type === 'array' && candidate.maxItems === 0)
  )
    return [];
  if (typeof value === 'string') {
    if (
      alternatives.length > 0 &&
      alternatives.every((candidate) => candidate.type === 'boolean') &&
      (value === 'true' || value === 'false')
    )
      return value === 'true';
    const containers = alternatives.filter(
      (candidate) => candidate.type === 'array' || candidate.type === 'object',
    );
    const types = new Set(containers.map((candidate) => candidate.type));
    if (types.size !== 1) return value;
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return value;
    }
    const expected = containers[0]!.type;
    if (
      (expected === 'array' && Array.isArray(parsed)) ||
      (expected === 'object' &&
        parsed !== null &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed))
    )
      return normalizeSerializedSchemaContainers(parsed, containers[0], rootSchema);
    return value;
  }
  const selected = selectSchemaAlternative(alternatives, value) ?? resolved;
  if (Array.isArray(value)) {
    return selected.items === undefined
      ? value
      : value.map((item) => normalizeSerializedSchemaContainers(item, selected.items, rootSchema));
  }
  if (value === null || typeof value !== 'object') return value;
  const properties =
    selected.properties !== null && typeof selected.properties === 'object'
      ? (selected.properties as Readonly<Record<string, unknown>>)
      : {};
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      properties[key] === undefined
        ? item
        : normalizeSerializedSchemaContainers(item, properties[key], rootSchema),
    ]),
  );
}

function selectSchemaAlternative(
  alternatives: readonly Readonly<Record<string, unknown>>[],
  value: unknown,
): Readonly<Record<string, unknown>> | undefined {
  if (Array.isArray(value)) return alternatives.find((candidate) => candidate.type === 'array');
  if (value === null || typeof value !== 'object') return undefined;
  const objectAlternatives = alternatives.filter((candidate) => candidate.type === 'object');
  return (
    objectAlternatives.find(
      (candidate) =>
        !Array.isArray(candidate.required) ||
        candidate.required.every(
          (field) => typeof field === 'string' && Object.hasOwn(value, field),
        ),
    ) ?? objectAlternatives[0]
  );
}

const STRUCTURED_REVIEW_OUTPUT_TOOLS = new Set([
  'submit_creation_review',
  'submit_screenplay_fact_review',
  'submit_focused_fact_check',
  'submit_screenplay_constraint_batch',
  'submit_fact_conflict_verification',
  'submit_editorial_review',
]);

/**
 * Compatible tool providers sometimes serialize nested arrays/objects as JSON
 * strings or object wrappers even though the surrounding tool call is valid
 * JSON. Only coerce a value when the loaded schema requires that exact
 * container type, then keep the normal AJV and semantic validation as the
 * adoption authority.
 */
function normalizeReviewSchemaContainers(
  value: unknown,
  schema: unknown,
  rootSchema: Readonly<Record<string, unknown>>,
): unknown {
  const resolved = resolveOutputSchema(schema, rootSchema);
  const alternatives = schemaAlternatives(resolved, rootSchema);
  const arraySchema = alternatives.find((candidate) => candidate.type === 'array');
  if (arraySchema && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value);
    const itemSchema = resolveOutputSchema(arraySchema.items, rootSchema);
    if (
      itemSchema.type === 'string' &&
      entries.length > 0 &&
      entries.every(([, item]) => item === '')
    ) {
      return normalizeReviewSchemaContainers(
        entries.map(([key]) => key),
        arraySchema,
        rootSchema,
      );
    }
    if (entries.length === 1 && ['item', 'items', 'entries'].includes(entries[0]![0])) {
      const wrapped = entries[0]![1];
      return normalizeReviewSchemaContainers(
        wrapped !== null && typeof wrapped === 'object' && !Array.isArray(wrapped)
          ? wrapped
          : Array.isArray(wrapped)
            ? wrapped
            : [wrapped],
        arraySchema,
        rootSchema,
      );
    }
    if (
      entries.length > 0 &&
      entries.every(([key]) => /^(?:0|[1-9]\d*)$/u.test(key)) &&
      entries
        .map(([key]) => Number(key))
        .sort((left, right) => left - right)
        .every((index, position) => index === position)
    ) {
      return normalizeReviewSchemaContainers(
        entries.sort(([left], [right]) => Number(left) - Number(right)).map(([, item]) => item),
        arraySchema,
        rootSchema,
      );
    }
    if (itemSchema.type === 'string') {
      const text = reviewTextFromObject(value as Readonly<Record<string, unknown>>);
      if (text !== undefined)
        return normalizeReviewSchemaContainers([text], arraySchema, rootSchema);
    }
    if (
      itemSchema.type === 'object' &&
      itemSchema.properties !== null &&
      typeof itemSchema.properties === 'object' &&
      entries.length > 0 &&
      entries.every(([key]) => Object.hasOwn(itemSchema.properties as object, key))
    ) {
      return normalizeReviewSchemaContainers([value], arraySchema, rootSchema);
    }
  }
  if (typeof value === 'string') {
    const textReference = reviewTextReferenceFromString(value, alternatives, rootSchema);
    if (textReference !== undefined) return textReference;
    const containerAlternatives = alternatives.filter((candidate) => {
      const type = candidate.type;
      return type === 'array' || type === 'object';
    });
    const types = new Set(containerAlternatives.map((candidate) => candidate.type));
    if (types.size === 1) {
      const expected = containerAlternatives[0]!.type;
      let parsed: unknown;
      try {
        parsed = value.trim() === '' && expected === 'array' ? [] : JSON.parse(value);
      } catch {
        return value;
      }
      if (
        (expected === 'array' && Array.isArray(parsed)) ||
        (expected === 'object' &&
          parsed !== null &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed))
      )
        return normalizeReviewSchemaContainers(parsed, containerAlternatives[0], rootSchema);
    }
    return value;
  }
  const stringSchema = alternatives.length === 1 ? alternatives[0] : undefined;
  if (
    stringSchema?.type === 'string' &&
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    const text = reviewTextFromObject(value as Readonly<Record<string, unknown>>);
    if (
      text !== undefined &&
      (typeof stringSchema.minLength !== 'number' || text.length >= stringSchema.minLength) &&
      (typeof stringSchema.maxLength !== 'number' || text.length <= stringSchema.maxLength)
    )
      return text;
  }
  const selected =
    alternatives.find((candidate) =>
      Array.isArray(value)
        ? candidate.type === 'array'
        : value !== null && typeof value === 'object'
          ? candidate.type === 'object'
          : false,
    ) ?? resolved;
  if (Array.isArray(value)) {
    const items = selected.items;
    const itemAlternatives = schemaAlternatives(resolveOutputSchema(items, rootSchema), rootSchema);
    const requiresStringItems =
      itemAlternatives.length > 0 &&
      itemAlternatives.every((candidate) => candidate.type === 'string');
    if (
      requiresStringItems &&
      value.some(Array.isArray) &&
      value.every(
        (item) =>
          typeof item === 'string' ||
          (Array.isArray(item) && item.every((nested) => typeof nested === 'string')),
      )
    ) {
      return value
        .flatMap((item) => (Array.isArray(item) ? item : [item]))
        .filter((item) => item !== '');
    }
    if (requiresStringItems && value.every((item) => typeof item === 'string'))
      return value.filter((item) => item !== '');
    return items === undefined
      ? value
      : value.map((item) => normalizeReviewSchemaContainers(item, items, rootSchema));
  }
  if (value !== null && typeof value === 'object') {
    const properties =
      selected.properties !== null && typeof selected.properties === 'object'
        ? (selected.properties as Readonly<Record<string, unknown>>)
        : {};
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        properties[key] === undefined
          ? item
          : normalizeReviewSchemaContainers(item, properties[key], rootSchema),
      ]),
    );
  }
  return value;
}

function reviewTextReferenceFromString(
  value: string,
  alternatives: readonly Readonly<Record<string, unknown>>[],
  rootSchema: Readonly<Record<string, unknown>>,
): { readonly textId: string } | undefined {
  const objectAlternatives = alternatives.filter((candidate) => candidate.type === 'object');
  if (objectAlternatives.length !== 1) return undefined;
  const objectSchema = objectAlternatives[0]!;
  const properties =
    objectSchema.properties !== null && typeof objectSchema.properties === 'object'
      ? (objectSchema.properties as Readonly<Record<string, unknown>>)
      : {};
  const required = Array.isArray(objectSchema.required) ? objectSchema.required : [];
  if (
    Object.keys(properties).length !== 1 ||
    !Object.hasOwn(properties, 'textId') ||
    required.length !== 1 ||
    required[0] !== 'textId'
  )
    return undefined;
  const match = /^(?:textId\s*:\s*)?([cs]\d+)$/iu.exec(value.trim());
  if (!match) return undefined;
  const textId = match[1]!;
  const textIdSchema = resolveOutputSchema(properties.textId, rootSchema);
  if (typeof textIdSchema.const === 'string' && textIdSchema.const !== textId) return undefined;
  if (
    Array.isArray(textIdSchema.enum) &&
    !textIdSchema.enum.some((candidate) => candidate === textId)
  )
    return undefined;
  return { textId };
}

function normalizeMissingReviewArrays(
  value: Readonly<Record<string, unknown>>,
  schema: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const root = resolveOutputSchema(schema, schema);
  const required = new Set(Array.isArray(root.required) ? root.required : []);
  const properties =
    root.properties !== null && typeof root.properties === 'object'
      ? (root.properties as Readonly<Record<string, unknown>>)
      : {};
  let result = value;
  for (const key of ['issues', 'uncertainties']) {
    const property = resolveOutputSchema(properties[key], schema);
    if (!Object.hasOwn(result, key) && required.has(key) && property.type === 'array')
      result = { ...result, [key]: [] };
  }
  return result;
}

/** Empty values for optional non-empty arrays mean "not applicable" on several providers. */
function normalizeOptionalEmptyArrays(
  value: unknown,
  schema: unknown,
  rootSchema: Readonly<Record<string, unknown>>,
): unknown {
  const resolved = resolveOutputSchema(schema, rootSchema);
  const alternatives = schemaAlternatives(resolved, rootSchema);
  const selected =
    alternatives.find((candidate) =>
      Array.isArray(value)
        ? candidate.type === 'array'
        : value !== null && typeof value === 'object'
          ? candidate.type === 'object'
          : false,
    ) ?? resolved;
  if (Array.isArray(value)) {
    return value.map((item) => normalizeOptionalEmptyArrays(item, selected.items, rootSchema));
  }
  if (value === null || typeof value !== 'object') return value;
  const properties =
    selected.properties !== null && typeof selected.properties === 'object'
      ? (selected.properties as Readonly<Record<string, unknown>>)
      : {};
  const required = new Set(Array.isArray(selected.required) ? selected.required : []);
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const property = resolveOutputSchema(properties[key], rootSchema);
      const arrayAlternatives = schemaAlternatives(property, rootSchema).filter(
        (candidate) => candidate.type === 'array',
      );
      if (
        Array.isArray(item) &&
        item.length === 0 &&
        !required.has(key) &&
        arrayAlternatives.some(
          (candidate) => typeof candidate.minItems === 'number' && candidate.minItems > 0,
        )
      )
        return [];
      return [[key, normalizeOptionalEmptyArrays(item, properties[key], rootSchema)]];
    }),
  );
}

function reviewTextFromObject(value: Readonly<Record<string, unknown>>): string | undefined {
  const entries = Object.entries(value);
  if (entries.length === 0) return undefined;
  const preferred = [
    'message',
    'description',
    'reason',
    'uncertainty',
    'text',
    'explanation',
    'summary',
  ];
  const preferredValues = preferred.flatMap((key) => {
    const item = value[key];
    return typeof item === 'string' && item.trim() !== '' ? [item.trim()] : [];
  });
  const values =
    preferredValues.length > 0
      ? preferredValues
      : entries.flatMap(([key, item]) =>
          ['kind', 'status', 'type'].includes(key) || typeof item !== 'string' || item.trim() === ''
            ? []
            : [item.trim()],
        );
  const unique = [...new Set(values)];
  return unique.length === 0 ? undefined : unique.join('；');
}

function schemaAlternatives(
  schema: Readonly<Record<string, unknown>>,
  rootSchema: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>>[] {
  const alternatives = Array.isArray(schema.anyOf)
    ? schema.anyOf
    : Array.isArray(schema.oneOf)
      ? schema.oneOf
      : undefined;
  return alternatives
    ? alternatives.map((item) => resolveOutputSchema(item, rootSchema))
    : [schema];
}

function resolveOutputSchema(
  schema: unknown,
  rootSchema: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  let current =
    schema !== null && typeof schema === 'object'
      ? (schema as Readonly<Record<string, unknown>>)
      : {};
  for (let depth = 0; depth < 8 && typeof current.$ref === 'string'; depth += 1) {
    if (!current.$ref.startsWith('#/')) break;
    let target: unknown = rootSchema;
    for (const part of current.$ref
      .slice(2)
      .split('/')
      .map((value) => value.replaceAll('~1', '/').replaceAll('~0', '~'))) {
      if (target === null || typeof target !== 'object' || !Object.hasOwn(target, part))
        return current;
      target = (target as Readonly<Record<string, unknown>>)[part];
    }
    if (target === null || typeof target !== 'object') return current;
    current = target as Readonly<Record<string, unknown>>;
  }
  return current;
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
      '局部修改已连续三次技术失败。请根据最新回执准确说明问题，不重新生成或改用其他写入工具绕过。',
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
    if (isCharacterImageGenerationOnly(capability.task)) {
      const tools = new Set([
        'media_generation.generate_character_image',
        'media_generation.get_workspace',
        'media_generation.present_candidates',
      ]);
      if (capability.task.intent.adoptMediaCandidates === true)
        tools.add('media_generation.adopt_candidate');
      return tools;
    }
    if (
      capability.task.intent.mode === 'answer' &&
      sceneProductionStatusRequested(capability.task)
    ) {
      return new Set(['screenplay.list_scenes', 'storyboard.get_scene_task']);
    }
    // Skills never change authority. Start with the deliverable's complete
    // definitions, then explicitly load other authorized domains when needed.
    const modern = NARRATIVE_SKILL_NAMES.flatMap((name) => [...narrativeSkillToolNames(name)]);
    const writes = new Set<string>([...NARRATIVE_WRITE_TOOL_NAMES]);
    return new Set(
      modern.filter((name) => {
        if (!capabilityAllowsTool(capability, name)) return false;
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
              // the compact task reader up front because a long-running call
              // can cross the host wait limit. Dynamic MCP catalog refreshes
              // are not guaranteed to reach the model in the same turn.
              if (name === 'storyboard.get_scene') return false;
              if (name === 'storyboard.get_scene_task') return true;
              const prefix = `${capability.task!.runId}:`;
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
  return undefined;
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
        if (capability.task && !capabilityAllowsTool(capability, name))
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
  if (
    name === 'storyboard.cancel_scene_task' &&
    !taskExplicitlyRequestsCancellation(task.userMessage)
  )
    return false;
  if (
    MANUAL_PRODUCTION_CANDIDATE_TOOLS.has(name) &&
    task.intent.deliverable === 'production' &&
    task.intent.mode === 'edit' &&
    !taskExplicitlyRequestsProductionCandidate(task.userMessage)
  )
    return false;
  const writes = new Set<string>([...NARRATIVE_WRITE_TOOL_NAMES]);
  if (!writes.has(name)) return true;
  // A local downstream edit must not rewrite shared set/prop designs as a detour.
  // Those writes invalidate directing and other scenes; the user only delegated
  // the host-planned downstream stage. Reads remain available for grounding.
  if (
    (task.intent.productionStartingStage === 'shots' ||
      task.intent.productionStartingStage === 'storyboard_panels') &&
    name.startsWith('production_design.')
  )
    return false;
  const domain = runtimeToolDomain(name);
  return domain !== undefined && task.intent.writeDomains.includes(domain);
}

const MANUAL_PRODUCTION_CANDIDATE_TOOLS = new Set([
  'directing.start_scene_design',
  'directing.review_scene_candidate',
  'storyboard.start_scene_shots',
  'storyboard.review_scene_shot_candidate',
  'storyboard.start_scene_board',
  'storyboard.review_scene_board_candidate',
]);

function taskExplicitlyRequestsProductionCandidate(message: string): boolean {
  const compact = message.replace(/\s+/gu, '');
  return (
    /候选/u.test(compact) ||
    /(?:不要|别|不|暂不)(?:自动)?采用/u.test(compact) ||
    /(?:每一步|每步|逐步)[^，。；;！？!?]{0,12}(?:等我|由我|让我)[^，。；;！？!?]{0,12}(?:确认|采用|决定)/u.test(
      compact,
    ) ||
    /(?:先出|先做|先生成|生成)[^，。；;！？!?]{0,12}(?:一版|方案)[^，。；;！？!?]{0,12}(?:不要|别|不|暂不)[^，。；;！？!?]{0,8}(?:采用|保存|定稿)/u.test(
      compact,
    ) ||
    /(?:这版|这一版|这个方案|当前方案|刚才的方案)[^，。；;！？!?]{0,12}(?:采用|采纳|接受|放弃|拒绝|就用)/u.test(
      compact,
    )
  );
}

function capabilityAllowsTool(capability: ProjectCapability, name: string): boolean {
  const task = capability.task;
  if (task === undefined) return true;
  if (!taskAllowsTool(task, name)) return false;
  // Every newly authorized automatic production edit must first dispatch
  // through the durable entrypoint. A receipt belongs to an earlier turn and
  // cannot prove that the current camera, staging, panel, or continuation
  // request ran. Reading it first made models treat old terminal state as the
  // outcome of the new request and stop without saving anything.
  if (
    name === 'storyboard.get_scene_task' &&
    task.intent.mode === 'edit' &&
    task.intent.deliverable === 'production' &&
    task.intent.productionStartingStage !== undefined &&
    capability.sceneTaskDispatches.size === 0
  )
    return false;
  return true;
}

function taskExplicitlyRequestsCancellation(message: string): boolean {
  const compact = message.replace(/\s+/gu, '');
  if (/(?:不要|别|不用|无需|不必)(?:再)?(?:停止|取消|终止|停下)/u.test(compact)) {
    return false;
  }
  if (/\b(?:do not|don't|dont)\s+(?:cancel|stop|abort|terminate)\b/iu.test(message)) {
    return false;
  }
  return (
    /^(?:请|请先|先|立即|马上|帮我|麻烦)?(?:停止|取消|终止)/u.test(compact) ||
    /^(?:请|请先|先)?停(?:一下|下来|止)(?:[，。！？,.!]|$)/u.test(compact) ||
    /(?:别|不要|不用)(?:再)?继续/u.test(compact) ||
    /^(?:please\s+)?(?:cancel|stop|abort|terminate)\b/iu.test(message.trim())
  );
}

function sceneProductionStatusRequested(task: RuntimeTaskRecord): boolean {
  if (task.intent.mode !== 'answer' || task.intent.deliverable !== 'answer') return false;
  const text = `${task.userMessage} ${task.intent.objective}`.replace(/\s+/gu, '');
  return (
    /(?:刚才|上次|上一|当前|这|那|第\d+)?场(?:次|戏|任务)?|导演|镜头|分镜|文字制作/u.test(text) &&
    /(?:怎么样|如何|进度|状态|结果|完成|做好|好了|失败|报错|卡住|还在|结束|停止)/u.test(text)
  );
}

export function claimSceneDispatch(
  dispatches: Set<string>,
  taskRunId: string,
  scriptSceneId: string,
): 'start' | 'repeat' {
  const key = `${taskRunId}:${scriptSceneId}`;
  if (dispatches.has(key)) return 'repeat';
  dispatches.add(key);
  return 'start';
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

function rejectPendingQuestions(capability: ProjectCapability, reason: unknown): void {
  const pending = [...capability.pendingQuestions.values()];
  capability.pendingQuestions.clear();
  for (const question of pending) question.reject(reason);
}

function assertRequiredCreativeQuestionsResolved(capability: ProjectCapability): void {
  const unresolved = unresolvedRequiredCreativeQuestions(capability);
  if (unresolved.length === 0) return;
  throw new ProjectAgentToolError(
    'USER_DECISION_REQUIRED',
    `正式创作前需要用户确认剧情方向。请立即调用 ask_user_question，并原样提交以下问题；得到回答后再重试本次创作工具：${JSON.stringify(unresolved)}`,
  );
}

function unresolvedRequiredCreativeQuestions(
  capability: ProjectCapability,
): readonly RuntimeQuestionItem[] {
  const required = capability.task?.intent.requiredQuestions ?? [];
  const answeredIds = new Set(
    capability.confirmedDecisions.flatMap((decision) =>
      decision.id === undefined ? [] : [decision.id],
    ),
  );
  return required.filter((question) => !answeredIds.has(question.id));
}

function sameQuestions(
  received: readonly RuntimeQuestionItem[],
  expected: readonly RuntimeQuestionItem[],
): boolean {
  return JSON.stringify(received) === JSON.stringify(expected);
}

function permitsDynamicCreativeQuestions(
  capability: ProjectCapability,
  questions: readonly RuntimeQuestionItem[],
): boolean {
  const intent = capability.task?.intent;
  if (
    (intent?.mode !== 'edit' && intent?.mode !== 'create_project') ||
    intent.allowDynamicCreativeQuestions === false ||
    !intent.writeDomains.some((domain) =>
      ['story', 'characters', 'storyline', 'screenplay'].includes(domain),
    )
  ) {
    return false;
  }
  const answeredIds = new Set(
    capability.confirmedDecisions.flatMap((decision) =>
      decision.id === undefined ? [] : [decision.id],
    ),
  );
  const answeredQuestions = new Set(
    capability.confirmedDecisions.map((decision) => decision.question.trim()),
  );
  return questions.every(
    (question) =>
      (question.options === undefined || question.options.length <= 3) &&
      question.multiSelect !== true &&
      question.intent === undefined &&
      !answeredIds.has(question.id) &&
      !answeredQuestions.has(question.question.trim()) &&
      !isTechnicalRecoveryQuestion(question),
  );
}

function isTechnicalRecoveryQuestion(question: RuntimeQuestionItem): boolean {
  const text = [
    question.question,
    question.detail ?? '',
    ...(question.options ?? []).flatMap((option) => [option.label, option.description ?? '']),
  ].join(' ');
  return /(?:QUESTION_NOT_PLANNED|schema|timeout|retry|tool|model|api|接口|工具|模型|系统|调用|任务|请求|报错|错误|技术|未保存|没有保存|保存失败|生成失败|检查失败|校验失败|执行失败|超时|不可用|重试|稍后再试|换(?:个|一)?模型|换(?:个|一)?工具|重新调用)/iu.test(
    text,
  );
}

function validateUserQuestionAnswer(
  request: PendingUserQuestionRequest,
  input: RuntimeQuestionAnswer,
): { readonly answer: RuntimeQuestionAnswer; readonly decisions: RuntimeConfirmedDecision[] } {
  const answer = runtimeQuestionAnswerSchema.parse(input);
  if (answer.answers.length !== request.questions.length) throw new Error('请回答或跳过每个问题。');
  const answers = new Map(answer.answers.map((item) => [item.id, item]));
  if (answers.size !== answer.answers.length) throw new Error('问题答案不能重复。');
  const decisions: RuntimeConfirmedDecision[] = [];
  for (const question of request.questions) {
    const item = answers.get(question.id);
    if (item === undefined) throw new Error('回答与当前问题不匹配。');
    if (question.multiSelect !== true && item.selected.length > 1)
      throw new Error('这个问题只能选择一个答案。');
    const labels = new Set(question.options?.map((option) => option.label) ?? []);
    if (item.selected.some((label) => !labels.has(label)))
      throw new Error('选择项与当前问题不匹配。');
    const resolved = item.custom?.trim() || item.selected.join('、') || '由 Agent 决定';
    decisions.push({ answer: resolved, id: question.id, question: question.question });
  }
  return { answer, decisions };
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
        error.code === 'USER_DECISION_REQUIRED' ||
        error.code.endsWith('CONTEXT_REQUIRED'),
    };
  }
  return {
    code: 'TOOL_GATEWAY_FAILED',
    message: '读取项目数据失败，请稍后重试。',
    retryable: true,
  };
}

function isInternalCharacterVisualPreparationFailure(error: unknown): boolean {
  return (
    error instanceof ProjectAgentToolError &&
    (error.code.startsWith('QUALITY_') ||
      error.code.startsWith('REPAIR_') ||
      error.code.startsWith('INTERNAL_FORMAT_'))
  );
}

function isTerminalInternalScreenplayFailure(error: unknown): boolean {
  return (
    error instanceof z.ZodError ||
    (error instanceof ProjectAgentToolError &&
      (error.code.startsWith('QUALITY_') ||
        error.code.startsWith('INTERNAL_FORMAT_') ||
        [
          'AGENT_OUTPUT_LIMIT',
          'AGENT_OUTPUT_REJECTED',
          'AGENT_RUNTIME_FAILED',
          'CHECKPOINT_UNAVAILABLE',
          'SAVE_REJECTED',
          'SCOPE_TOO_LARGE',
          'TIMEOUT',
        ].includes(error.code)))
  );
}

function compactInternalScreenplayQuality(quality: Record<string, unknown>) {
  const {
    episodeNumber,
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
    episodeReport,
    episodeFindings,
    editorial,
    nextRequiredAction,
    repairTargets,
    currentEpisode,
  } = quality;
  const compactEditorial =
    editorial && typeof editorial === 'object'
      ? compactScreenplayEditorial(editorial as Record<string, unknown>)
      : editorial;
  return {
    episodeNumber,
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
    episodeReport,
    episodeFindings,
    editorial: compactEditorial,
    nextRequiredAction,
    repairTargets,
    currentEpisode,
  };
}

function compactScreenplayEditorial(editorial: Record<string, unknown>) {
  const keys = [
    'accepted',
    'averageScore',
    'dramaticDrive',
    'characterVoice',
    'causality',
    'endingPayoff',
    'pacing',
    'specificity',
    'durationSupport',
    'durationSupportReason',
    'criticalProblems',
    'canonConflicts',
    'uncertainties',
  ] as const;
  return Object.fromEntries(
    keys.flatMap((key) => (editorial[key] === undefined ? [] : [[key, editorial[key]]])),
  );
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
    'media_generation.generate_shot_frames',
    'media_generation.prepare_image_prompt',
  ],
};
