import {
  comfyUiImageBindingsSchema,
  createProductionGetSceneMediaHandoffRequest,
  productionGetSceneMediaHandoffResponseSchema,
  createMediaGenerationSavePresetRequest,
  mediaGenerationSavePresetResponseSchema,
  imageCropReceiptSchema,
  characterReferenceInputIssue,
  characterReferenceFramingIssue,
  characterReferenceInputSlot,
  characterImageGenerationTargets,
  characterImageRoleMatches,
  characterImagePromptGenerationRole,
  characterImageSourceStatus,
  createCreativeDocumentGetSeriesContextRequest,
  creativeDocumentGetSeriesContextResponseSchema,
  type CharacterVisualCreativeDocument,
  type ComfyUiImageBinding,
  type ImageCropReceipt,
  type MediaGenerationConnection,
  type MediaGenerationJob,
  type MediaGenerationWorkspace,
} from '@narrativeos/contracts';
import { verifyImageCrop } from './reference-image-crop';
import { createHash, randomUUID } from 'node:crypto';

import {
  createExecutionGetWorkflowCatalogRequest,
  createMediaGenerationAdoptCandidateRequest,
  createMediaGenerationCancelJobRequest,
  createMediaGenerationCreateJobRequest,
  createMediaGenerationGetWorkspaceRequest,
  createMediaGenerationRetryJobRequest,
  executionGetWorkflowCatalogResponseSchema,
  mediaGenerationAdoptCandidateResponseSchema,
  mediaGenerationCancelJobResponseSchema,
  mediaGenerationCreateJobResponseSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  mediaGenerationRetryJobResponseSchema,
  mediaGenerationTargetTypeSchema,
  type WorkflowCatalog,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { z } from 'zod';

import type { MediaGenerationJobExecutor } from './media-generation-executor';
import {
  CHARACTER_COSTUME_SHEET_PRESET_NAME,
  CHARACTER_EXPRESSION_PRESET_NAME,
  CHARACTER_FACE_CLOSEUP_PRESET_NAME,
  CHARACTER_POSE_SHEET_PRESET_NAME,
  CHARACTER_REFERENCE_PRESET_NAME,
  CHARACTER_TEXT_PRESET_NAME,
  REMOTE_CHARACTER_REFERENCE_PROFILE_NAME,
  REMOTE_CHARACTER_TEXT_PROFILE_NAME,
  STORYBOARD_CHARACTER_FRAME_PRESET_NAME,
  bundledCharacterWorkflowHash,
  type BundledCharacterReferenceWorkflow,
} from './project-image-tools';
import {
  bundledMultiReferenceVideoWorkflowHash,
  MULTI_REFERENCE_VIDEO_INPUTS,
  MULTI_REFERENCE_VIDEO_PRESET_NAME,
} from './bundled-video-workflows';
import { ProjectAgentToolError } from './project-agent-query-service';

const jsonObjectSchema = z.record(z.string(), z.json());
const stableIdSchema = z.uuid();
const characterSubmissionLocks = new WeakMap<KernelClient, Map<string, Promise<unknown>>>();

async function deduplicateCharacterSubmission<T>(
  kernel: KernelClient,
  key: string,
  submit: () => Promise<T>,
): Promise<T> {
  let locks = characterSubmissionLocks.get(kernel);
  if (!locks) {
    locks = new Map();
    characterSubmissionLocks.set(kernel, locks);
  }
  const running = locks.get(key);
  if (running) return running as Promise<T>;
  const task = submit();
  locks.set(key, task);
  try {
    return await task;
  } finally {
    if (locks.get(key) === task) locks.delete(key);
  }
}

export const mediaGenerationGetWorkspaceArgumentsSchema = z
  .object({
    jobId: stableIdSchema.optional(),
    includeDetails: z
      .boolean()
      .optional()
      .describe(
        '仅在提供 jobId 时使用。核对该任务的完整提示词、来源快照和执行证据时设为 true；日常查询状态省略。',
      ),
  })
  .strict();

export const mediaGenerationCreateJobArgumentsSchema = z
  .object({
    context: jsonObjectSchema
      .default({})
      .describe(
        '分镜图片必须把 generation.read_scene_specifications 对应条目的 generationContext 原样传到这里，包含 scriptSceneId 和 generationHandoffVersionId；targetId 同时使用该条目的 targetId。人物图片的视觉版本由宿主补齐。',
      ),
    referenceImages: comfyUiImageBindingsSchema.optional(),
    characterReferenceChoice: z
      .enum(['current', 'latest'])
      .optional()
      .describe(
        '分镜人物参考默认使用已采用图片或唯一候选；仅用户明确要求用最新人物图时传 latest，不会采用候选。',
      ),
    characterReferenceCrop: imageCropReceiptSchema
      .optional()
      .describe('crop_reference_image 返回的完整裁切记录；保留所选原始候选作为来源。'),
    characterReferenceCandidateId: z
      .uuid()
      .optional()
      .describe(
        '仅适用于 targetType=character。已检查的同一人物参考图片候选的 candidateId（候选 id），不是 artifactId。可从 get_workspace 的 characterReferenceCandidates 获取。系统校验来源并自动绑定图生图原图或人物参考端口；不会自动采用。分镜的人物图片由宿主从正式镜头自动定位并绑定；其他参考图使用 referenceImages。省略时仅使用已采用的主三视图。',
      ),
    characterGenerationMode: z
      .enum(['reference', 'initial_design', 'reference_video'])
      .optional()
      .describe(
        '默认 reference。initial_design 只用于尚无图片的人物首次三视图设计；reference_video 仅由人物多图视频入口生成并校验。',
      ),
    negativePrompt: z.string().trim().max(100_000).default(''),
    parameters: jsonObjectSchema.default({}),
    positivePrompt: z.string().trim().min(1).max(100_000),
    presetVersionId: stableIdSchema,
    requestKey: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z][a-z0-9._-]*$/u),
    role: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .describe(
        '人物任务必须原样使用 character_visual.get_context 返回的 imageGenerationTargets.roles，例如 正面脸部近景；不要拼接人物名或自行改成面部特写参考图。',
      ),
    targetId: z.string().trim().min(1).max(240),
    targetType: mediaGenerationTargetTypeSchema,
  })
  .strict();

export const mediaGenerationJobActionArgumentsSchema = z.object({ jobId: stableIdSchema }).strict();

export const mediaGenerationAdoptCandidateArgumentsSchema = z
  .object({
    assetName: z.string().trim().min(1).max(255).optional(),
    candidateId: stableIdSchema,
    isPrimary: z.boolean().default(true),
  })
  .strict();

export const mediaGenerationPresentCandidatesArgumentsSchema = z
  .object({
    candidateIds: z
      .array(stableIdSchema)
      .min(1)
      .max(6)
      .refine((ids) => new Set(ids).size === ids.length, '候选不能重复展示。')
      .describe('按希望在对话中出现的顺序提供候选 ID；一次最多展示六项。'),
    title: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const generateCharacterImageArgumentsSchema = z
  .object({
    character: z.string().trim().min(1).max(120).describe('正式人物名称，例如陈晓。'),
    role: z.string().trim().min(1).max(120).default('人物三视图合图'),
    presetName: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .describe(
        '通常省略，由宿主按人物资产类型选择正式工作流。仅首次三视图且用户明确选择已有方案时，传 get_workspace 返回的精确预设名；禁止编造名称。',
      ),
    regenerate: z
      .boolean()
      .optional()
      .describe('仅用户明确要求再画一张或重新生成时为 true；默认复用当前版本已完成的同用途候选。'),
  })
  .strict();

export const generateCharacterVideoArgumentsSchema = z
  .object({
    action: z
      .string()
      .trim()
      .min(1)
      .max(2_000)
      .describe(
        '把用户希望看到的动作、场景和镜头要求整理为简洁英文；人物身份和装造由宿主从正式资料与参考图补齐。',
      ),
    character: z.string().trim().min(1).max(120).describe('正式人物名称，例如陈穗。'),
    regenerate: z
      .boolean()
      .optional()
      .describe('仅当用户明确要求重新生成时为 true；默认复用当前版本同一动作的已完成视频。'),
  })
  .strict();

export class ProjectMediaGenerationToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly executor: MediaGenerationJobExecutor | undefined,
    private readonly loadCharacterVisual?: () => Promise<CharacterVisualCreativeDocument | null>,
    private readonly ensureCharacterReferencePreset?: (input: {
      readonly connection?: MediaGenerationConnection;
      readonly connectionId: string;
      readonly expectedCurrentPresetVersionId?: string;
      readonly existingPresetId?: string;
      readonly workflow?: BundledCharacterReferenceWorkflow;
      readonly existingProfileVersionId?: string;
      readonly presetName?: string;
      readonly defaultParameters?: Record<string, string | number | boolean | null>;
      readonly projectId: string;
      readonly promptTemplateVersionId: string;
      readonly reference: { readonly artifactId: string; readonly expectedSha256: string };
      readonly supportedTargetTypes?: readonly ('character' | 'storyboard_panel')[];
    }) => Promise<void>,
    private readonly cropTurnaroundFaceReference?: (input: {
      readonly artifactId: string;
      readonly expectedSha256: string;
      readonly projectId: string;
      readonly view: 'expression_sheet' | 'face_closeup' | 'pose_sheet';
    }) => Promise<ImageCropReceipt>,
    private readonly prepareStoryboardCharacterReference?: (input: {
      readonly artifactId: string;
      readonly expectedSha256: string;
      readonly projectId: string;
    }) => Promise<ImageCropReceipt>,
    private readonly ensureCharacterTextPreset?: (input: {
      readonly connection: MediaGenerationConnection;
      readonly connectionId: string;
      readonly existingProfileVersionId?: string;
      readonly expectedCurrentPresetVersionId?: string;
      readonly existingPresetId?: string;
      readonly projectId: string;
      readonly promptTemplateVersionId: string;
    }) => Promise<void>,
    private readonly ensureCharacterVideoPreset?: (input: {
      readonly connectionId: string;
      readonly existingPresetId?: string;
      readonly existingProfileVersionId?: string;
      readonly expectedCurrentPresetVersionId?: string;
      readonly projectId: string;
      readonly promptTemplateVersionId?: string;
      readonly referenceImages: readonly ComfyUiImageBinding[];
    }) => Promise<void>,
    private readonly prepareCharacterVideoReferences?: (input: {
      readonly artifactId: string;
      readonly expectedSha256: string;
      readonly projectId: string;
    }) => Promise<readonly (ImageCropReceipt | null)[]>,
  ) {}

  public async getWorkspace(input: z.infer<typeof mediaGenerationGetWorkspaceArgumentsSchema>) {
    const [workspace, catalog] = await Promise.all([
      this.loadWorkspace(),
      this.loadWorkflowCatalog(),
    ]);
    const jobs =
      input.jobId === undefined
        ? workspace.jobs.slice(0, 20)
        : workspace.jobs.filter((job) => job.id === input.jobId);
    if (input.jobId !== undefined && jobs.length === 0) {
      throw new ProjectAgentToolError('NOT_FOUND', '生成任务不存在。');
    }
    return {
      assets: workspace.assets.slice(0, 50),
      bindings: workspace.bindings.slice(0, 100),
      connections: workspace.connections,
      contractVersion: 1,
      jobs,
      characterReferenceCandidates: jobs
        .filter((job) => job.targetType === 'character')
        .flatMap((job) =>
          job.candidates
            .filter(
              (candidate) => candidate.mediaKind === 'image' && candidate.status !== 'rejected',
            )
            .map((candidate) => ({
              candidateId: candidate.id,
              sourceJobId: job.id,
              artifactId: candidate.artifactId,
              sha256: candidate.sha256,
              targetId: job.targetId,
              role: job.role,
              visualVersionId: job.contextSnapshot.visualVersionId,
              lookId: job.contextSnapshot.lookId,
            })),
        ),
      jobsMayBeTruncated: input.jobId === undefined && workspace.jobs.length > jobs.length,
      presets: workspace.presets.map((preset) => ({
        ...preset,
        promptCapabilities: promptCapabilitiesForPreset(
          catalog,
          preset.current.workflowProfileVersionId,
        ),
      })),
      promptTemplates: workspace.promptTemplates,
    };
  }

  /** Agent projection only: evaluation and domain callers retain full evidence. */
  public async getAgentWorkspace(
    input: z.infer<typeof mediaGenerationGetWorkspaceArgumentsSchema>,
  ) {
    if (input.includeDetails && !input.jobId)
      throw new ProjectAgentToolError('INVALID_ARGUMENT', '读取完整生成细节必须提供 jobId。');
    const workspace = await this.getWorkspace(input);
    const result = {
      ...workspace,
      scope: input.jobId ? 'job' : 'workspace',
      detailLookup:
        '核对提示词、参考图绑定或失败执行证据：传 jobId 和 includeDetails=true。状态查询省略 includeDetails。',
      assets: workspace.assets.map((asset) => ({
        id: asset.id,
        name: asset.name,
        mediaKind: asset.mediaKind,
        state: asset.state,
        current: {
          id: asset.current.id,
          version: asset.current.version,
          artifactId: asset.current.artifactId,
          candidateId: asset.current.candidateId,
        },
      })),
      jobs: workspace.jobs.map((job) =>
        input.includeDetails
          ? job
          : {
              id: job.id,
              targetId: job.targetId,
              targetType: job.targetType,
              role: job.role,
              status: job.status,
              presetVersionId: job.presetVersionId,
              workflowProfileVersionId: job.workflowProfileVersionId,
              createdAt: job.createdAt,
              updatedAt: job.updatedAt,
              finishedAt: job.finishedAt,
              candidates: job.candidates,
              attempts: job.attempts.slice(-1).map((attempt) => ({
                id: attempt.id,
                attemptNumber: attempt.attemptNumber,
                status: attempt.status,
                progress: attempt.progress,
                externalJobId: attempt.externalJobId,
                errorCode: attempt.errorCode,
                errorMessage: attempt.errorMessage,
              })),
              attemptCount: job.attempts.length,
              detailsOmitted: true,
            },
      ),
    };
    // Polling one job does not need the workspace's setup or asset history.
    return input.jobId
      ? { ...result, assets: [], bindings: [], connections: [], presets: [], promptTemplates: [] }
      : result;
  }

  public async createJob(input: z.infer<typeof mediaGenerationCreateJobArgumentsSchema>) {
    const projectId = this.requireProject();
    if (input.targetType === 'storyboard_panel') {
      // Older or weaker models sometimes copy character-only arguments into a panel request.
      // Panel references are resolved from the formal shot below, so these hints must never
      // bypass or block the host-owned artifact binding.
      const storyboardInput = { ...input };
      delete storyboardInput.characterReferenceCandidateId;
      delete storyboardInput.characterGenerationMode;
      delete storyboardInput.characterReferenceCrop;
      input = storyboardInput;
    }
    if (
      input.targetType !== 'character' &&
      (input.characterReferenceCandidateId !== undefined ||
        input.characterGenerationMode !== undefined)
    )
      throw new ProjectAgentToolError(
        'INVALID_ARGUMENT',
        'characterReferenceCandidateId 和 characterGenerationMode 只适用于人物目标。场景和分镜必须选择有图片输入的工作流，并使用 referenceImages 绑定真实 artifactId、expectedSha256、nodeId 和 inputName；不能把人物候选参数当作已绑定的参考图。',
      );
    if (
      input.characterReferenceCrop !== undefined &&
      (input.targetType !== 'character' || input.characterGenerationMode === 'initial_design')
    )
      throw new ProjectAgentToolError('INVALID_ARGUMENT', '人物裁切参考只用于已有角色的派生图。');
    if (this.executor === undefined) {
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '桌面生成执行器尚未就绪。');
    }
    const [workspace, loadedCatalog] = await Promise.all([
      this.loadWorkspace(),
      this.loadWorkflowCatalog(),
    ]);
    let catalog = loadedCatalog;
    let preset = workspace.presets.find(
      (candidate) => candidate.current.versionId === input.presetVersionId,
    );
    if (preset === undefined) {
      throw new ProjectAgentToolError('NOT_FOUND', '生成预设不存在。');
    }
    if (input.targetType === 'storyboard_panel') {
      const resolved = await this.bindStoryboardCharacters(input, workspace, catalog, preset);
      input = resolved.input;
      preset = resolved.preset;
      catalog = resolved.catalog;
    }
    if (
      input.targetType === 'character' &&
      preset.mediaKind === 'video' &&
      input.characterGenerationMode !== 'reference_video'
    )
      throw new ProjectAgentToolError(
        'CONFLICT',
        '人物视频请使用多图参考视频入口，系统会自动准备和核对参考集。',
      );
    const capabilities = promptCapabilitiesForPreset(
      catalog,
      preset.current.workflowProfileVersionId,
    );
    if (!capabilities.availableInputSlots.includes('positive_prompt')) {
      throw new ProjectAgentToolError(
        'CONFLICT',
        '当前工作流没有正向提示词输入，不能执行文本生成。',
      );
    }
    if (
      input.negativePrompt.length > 0 &&
      !capabilities.availableInputSlots.includes('negative_prompt')
    ) {
      throw new ProjectAgentToolError(
        'CONFLICT',
        '当前工作流不支持负面提示词，请清空负面提示词后再提交。',
      );
    }
    assertEnglishExecutionPrompt(input.positivePrompt, '正向提示词');
    assertEnglishExecutionPrompt(input.negativePrompt, '负面提示词');
    const parameters = { ...preset.current.defaultParameters, ...input.parameters };
    const executionProfile = catalog.profiles.find(
      (entry) => entry.profileVersionId === preset.current.workflowProfileVersionId,
    );
    for (const slot of executionProfile?.manifest.inputSlots ?? []) {
      if (slot.slotId !== 'seed' || slot.runtimeSource.kind !== 'parameter') continue;
      const key = slot.runtimeSource.parameterKey;
      if (parameters[key] !== undefined) continue;
      // A new request gets fresh noise; replaying that request keeps the same
      // recorded seed. Do not inherit the imported graph's fixed example seed.
      parameters[key] = Number.parseInt(
        createHash('sha256')
          .update(`${projectId}:${input.requestKey}:${key}`)
          .digest('hex')
          .slice(0, 12),
        16,
      );
    }
    const characterTarget =
      input.targetType === 'character'
        ? await this.resolveCharacterTarget(
            input.targetId,
            input.characterGenerationMode === 'reference_video' ? '人物三视图合图' : input.role,
          )
        : null;
    const context: z.infer<typeof jsonObjectSchema> = {
      ...input.context,
      ...characterTarget?.context,
    };
    let referenceImages = input.referenceImages;
    if (characterTarget !== null) {
      delete context.characterReference;
      delete context.characterReferenceMethod;
      delete context.workflowInputArtifacts;
      context.characterGenerationMode = input.characterGenerationMode ?? 'reference';
      const jobs = workspace.jobs.filter(
        (job) => job.targetType === 'character' && characterTarget.targetIds.includes(job.targetId),
      );
      if (context.characterGenerationMode === 'initial_design') {
        if (characterTarget.prompt.view !== 'turnaround_sheet')
          throw new ProjectAgentToolError(
            'CONFLICT',
            '已有图片的人物必须使用参考图；首次设计只允许尚无图片的三视图。',
          );
      } else if (context.characterGenerationMode === 'reference_video') {
        if (preset.mediaKind !== 'video')
          throw new ProjectAgentToolError('CONFLICT', '人物多图视频必须使用视频预设。');
        const profile = catalog.profiles.find(
          (entry) =>
            entry.profileVersionId === preset.current.workflowProfileVersionId &&
            entry.status === 'published',
        );
        const imageSlots = profile?.manifest.inputSlots.filter(
          (slot) => slot.runtimeSource.kind === 'artifact' && slot.valueType === 'artifact',
        );
        if (!profile || !imageSlots || imageSlots.length < 2)
          throw new ProjectAgentToolError('CONFLICT', '当前视频工作流没有可核对的多图参考输入。');
        const bindings = comfyUiImageBindingsSchema.parse(referenceImages ?? []);
        if (
          bindings.length !== imageSlots.length ||
          imageSlots.some(
            (slot) =>
              !bindings.some(
                (binding) => binding.nodeId === slot.nodeId && binding.inputName === slot.inputName,
              ),
          )
        )
          throw new ProjectAgentToolError(
            'CONFLICT',
            '人物视频参考集没有完整绑定到当前云端工作流。',
          );
        const source = input.characterReferenceCandidateId
          ? jobs
              .flatMap((job) => job.candidates.map((candidate) => ({ candidate, job })))
              .find(
                ({ candidate }) =>
                  candidate.id === input.characterReferenceCandidateId &&
                  candidate.mediaKind === 'image' &&
                  candidate.status !== 'rejected',
              )
          : selectCharacterReference(jobs, characterTarget.targetIds);
        if (!source)
          throw new ProjectAgentToolError(
            'CONFLICT',
            '当前人物缺少可用的三视图参考，视频任务没有提交。',
          );
        const currentReferenceTarget = await this.resolveCharacterTarget(
          characterTarget.targetId,
          source.job.role,
        );
        if (
          characterImageSourceStatus(source.job.contextSnapshot, currentReferenceTarget.context) ===
            'outdated' &&
          !characterReferencePromptStillMatches(source.job, currentReferenceTarget)
        )
          throw new ProjectAgentToolError(
            'CONFLICT',
            '参考图不属于当前人物视觉与装造版本，请先复核来源。',
          );
        for (const binding of bindings) {
          if (
            binding.artifactId !== source.candidate.artifactId ||
            binding.expectedSha256 !== source.candidate.sha256
          )
            throw new ProjectAgentToolError(
              'CONFLICT',
              '人物视频参考集包含其他来源图片，未提交生成。',
            );
          if (binding.crop)
            await verifyImageCrop(
              this.kernel,
              projectId,
              source.candidate.artifactId,
              source.candidate.sha256,
              binding.crop,
            );
        }
        context.characterReference = {
          candidateId: source.candidate.id,
          sourceJobId: source.job.id,
          artifactId: source.candidate.artifactId,
          sha256: source.candidate.sha256,
          targetId: characterTarget.targetId,
          visualVersionId: stableIdSchema.parse(source.job.contextSnapshot.visualVersionId),
          lookId: characterTarget.context.lookId,
        };
        context.characterReferenceMethod = 'multi_reference_video';
      } else {
        const profile = catalog.profiles.find(
          (entry) =>
            entry.profileVersionId === preset.current.workflowProfileVersionId &&
            entry.status === 'published',
        );
        const slot =
          profile === undefined ? undefined : characterReferenceInputSlot(profile.manifest);
        if (profile === undefined || slot === undefined)
          throw new ProjectAgentToolError(
            'CONFLICT',
            '当前预设没有可绑定的人物原图输入，请选择现有模型的图生图或参考编辑工作流；不能继续纯文生图。',
          );
        const primary = workspace.bindings
          .filter(
            (binding) =>
              binding.isPrimary &&
              binding.targetType === 'character' &&
              characterTarget.targetIds.includes(binding.targetId) &&
              binding.role === '人物三视图合图',
          )
          .map((binding) =>
            workspace.assets.find(
              (asset) =>
                asset.id === binding.assetId &&
                asset.state === 'active' &&
                asset.mediaKind === 'image',
            ),
          )
          .filter((asset) => asset !== undefined);
        const candidateId =
          input.characterReferenceCandidateId ??
          (primary.length === 1 ? primary[0]!.current.candidateId : undefined);
        const sourceJob = jobs.find((job) =>
          job.candidates.some((candidate) => candidate.id === candidateId),
        );
        const candidate = sourceJob?.candidates.find(
          (entry) =>
            entry.id === candidateId && entry.mediaKind === 'image' && entry.status !== 'rejected',
        );
        if (candidate === undefined || sourceJob === undefined)
          throw new ProjectAgentToolError(
            'CONFLICT',
            `请选择同一人物的参考候选 candidateId，不是 artifactId；显式指定候选无需先采用。可选参考：${JSON.stringify(jobs.flatMap((job) => job.candidates.filter((entry) => entry.mediaKind === 'image' && entry.status !== 'rejected').map((entry) => ({ candidateId: entry.id, artifactId: entry.artifactId, role: job.role }))))}`,
          );
        const currentReferenceTarget = await this.resolveCharacterTarget(
          characterTarget.targetId,
          sourceJob.role,
        );
        if (
          characterImageSourceStatus(sourceJob.contextSnapshot, currentReferenceTarget.context) ===
            'outdated' &&
          !characterReferencePromptStillMatches(sourceJob, currentReferenceTarget)
        )
          throw new ProjectAgentToolError(
            'CONFLICT',
            '参考图不属于当前人物视觉与装造版本，请先复核来源。',
          );
        const framingIssue = characterReferenceFramingIssue(
          profile.manifest,
          sourceJob.role,
          characterTarget.role,
          input.characterReferenceCrop !== undefined,
        );
        if (framingIssue !== null) throw new ProjectAgentToolError('CONFLICT', framingIssue);
        if (input.characterReferenceCrop !== undefined)
          await verifyImageCrop(
            this.kernel,
            projectId,
            candidate.artifactId,
            candidate.sha256,
            input.characterReferenceCrop,
          );
        context.characterReference = {
          ...(input.characterReferenceCrop === undefined
            ? {}
            : { crop: input.characterReferenceCrop }),
          candidateId: candidate.id,
          sourceJobId: sourceJob.id,
          artifactId: candidate.artifactId,
          sha256: candidate.sha256,
          targetId: characterTarget.targetId,
          visualVersionId: stableIdSchema.parse(sourceJob.contextSnapshot.visualVersionId),
          lookId: characterTarget.context.lookId,
        };
        context.characterReferenceMethod =
          slot.slotId === 'source_image' ? 'img2img' : 'reference_conditioning';
        if (slot.slotId === 'source_image' && parameters.denoise === undefined)
          parameters.denoise = 0.3;
        referenceImages = [
          ...(referenceImages ?? []).filter(
            (binding) => binding.nodeId !== slot.nodeId || binding.inputName !== slot.inputName,
          ),
          {
            nodeId: slot.nodeId,
            inputName: slot.inputName,
            artifactId: candidate.artifactId,
            expectedSha256: candidate.sha256,
            ...(input.characterReferenceCrop === undefined
              ? {}
              : { crop: input.characterReferenceCrop }),
          },
        ];
        const issue = characterReferenceInputIssue(profile.manifest, {
          ...input,
          contextSnapshot: jsonObjectSchema.parse(
            JSON.parse(JSON.stringify({ ...context, workflowInputArtifacts: referenceImages })),
          ),
          parametersSnapshot: parameters,
          effectivePositivePrompt: input.positivePrompt,
          effectiveNegativePrompt: input.negativePrompt,
          targetId: characterTarget.targetId,
        });
        if (issue !== null) throw new ProjectAgentToolError('CONFLICT', issue);
      }
    }
    const response = mediaGenerationCreateJobResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationCreateJobRequest(randomUUID(), {
          contextSnapshot:
            referenceImages === undefined
              ? context
              : jsonObjectSchema.parse(
                  JSON.parse(
                    JSON.stringify({ ...context, workflowInputArtifacts: referenceImages }),
                  ),
                ),
          effectiveNegativePrompt: input.negativePrompt,
          effectivePositivePrompt: input.positivePrompt,
          idempotencyKey: stableUuid(`${projectId}:media-generation:${input.requestKey}`),
          parametersSnapshot:
            preset.mediaKind === 'image' && characterTarget?.prompt.view === 'turnaround_sheet'
              ? { ...parameters, candidateCount: 1 }
              : parameters,
          presetVersionId: input.presetVersionId,
          projectId,
          role:
            input.characterGenerationMode === 'reference_video'
              ? input.role
              : (characterTarget?.role ?? input.role),
          targetId: characterTarget?.targetId ?? input.targetId,
          targetType: input.targetType,
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    if (!['completed', 'failed', 'canceled'].includes(response.result.status))
      this.executor.execute(response.result.id, projectId);
    return {
      contractVersion: 1,
      job: response.result,
      message:
        response.result.status === 'completed'
          ? '这次请求已有生成结果，已返回原任务候选，没有重复生成。'
          : '生成任务已保存，界面会自动更新进度和候选结果。',
    };
  }

  /** Resolve references from the formal shot, never from character names in generated prose. */
  private async bindStoryboardCharacters(
    input: z.infer<typeof mediaGenerationCreateJobArgumentsSchema>,
    workspace: Awaited<ReturnType<ProjectMediaGenerationToolService['loadWorkspace']>>,
    catalog: WorkflowCatalog,
    selected: Awaited<
      ReturnType<ProjectMediaGenerationToolService['loadWorkspace']>
    >['presets'][number],
  ) {
    const projectId = this.requireProject();
    const source = z
      .object({ scriptSceneId: z.uuid(), generationHandoffVersionId: z.uuid() })
      .safeParse(input.context);
    if (!source.success)
      throw new ProjectAgentToolError('CONFLICT', '缺少本镜头的正式生成规格，请先读取当前分镜。');
    const response = productionGetSceneMediaHandoffResponseSchema.parse(
      await this.kernel.request(
        createProductionGetSceneMediaHandoffRequest(randomUUID(), {
          projectId,
          scriptSceneId: source.data.scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    const handoff = response.result.currentHandoff;
    const unit = handoff?.units.find(
      (u) => u.kind === 'panel_image' && u.panelVersionIds.includes(input.targetId),
    );
    if (
      response.result.state !== 'ready' ||
      handoff?.generationHandoffVersionId !== source.data.generationHandoffVersionId ||
      !unit?.textSpecification
    )
      throw new ProjectAgentToolError('CONFLICT', '本镜头生成规格已经变化，请读取当前版本后继续。');
    const subjects = unit.textSpecification.subjects.filter((s) => s.kind === 'character');
    if (!subjects.length) return { catalog, input, preset: selected };
    const references = [];
    for (const subject of subjects) {
      const target = await this.resolveCharacterTarget(subject.name, '人物三视图合图');
      const jobs = workspace.jobs.filter(
        (j) =>
          j.targetType === 'character' &&
          target.targetIds.includes(j.targetId) &&
          j.status === 'completed' &&
          j.role === '人物三视图合图' &&
          characterImageSourceStatus(j.contextSnapshot, target.context) !== 'outdated',
      );
      const candidates = jobs.flatMap((job) =>
        job.candidates
          .filter((c) => c.mediaKind === 'image' && c.status !== 'rejected')
          .map((candidate) => ({ job, candidate })),
      );
      const primaryIds = workspace.bindings
        .filter(
          (b) =>
            b.isPrimary &&
            b.targetType === 'character' &&
            target.targetIds.includes(b.targetId) &&
            b.role === '人物三视图合图',
        )
        .flatMap((b) =>
          workspace.assets
            .filter((a) => a.id === b.assetId && a.state === 'active' && a.mediaKind === 'image')
            .map((a) => a.current.candidateId),
        );
      const preferred = candidates.filter((c) => primaryIds.includes(c.candidate.id));
      const choices =
        input.characterReferenceChoice === 'latest'
          ? candidates
              .toSorted((a, b) => b.candidate.createdAt.localeCompare(a.candidate.createdAt))
              .slice(0, 1)
          : preferred.length
            ? preferred
            : candidates;
      if (choices.length !== 1)
        throw new ProjectAgentToolError(
          'REFERENCE_REQUIRED',
          choices.length
            ? `${target.name}有多张人物参考图，请先选用一张再画本镜头。`
            : `${target.name}缺少当前装造的人物参考图，请先生成人物图片，再继续本镜头。`,
        );
      const { job, candidate } = choices[0]!;
      references.push({
        characterId: subject.storyEntityId,
        visualLookVersionId: subject.visualLookVersionId,
        ...target.context,
        candidateId: candidate.id,
        sourceJobId: job.id,
        artifactId: candidate.artifactId,
        sha256: candidate.sha256,
      });
    }
    // A source_image port accepts one actual image; it is not multi-character conditioning.
    if (references.length !== 1)
      throw new ProjectAgentToolError(
        'REFERENCE_CAPACITY_REQUIRED',
        `本镜头需要${references.length}个人物参考图，当前自动绑定只支持单人物图片输入，未提交生成。需要配置并接入多人参考工作流，不能漏掉人物后继续生成。`,
      );
    const reference = references[0]!;
    const preparedReference = await this.requireStoryboardReference(reference);
    let activeWorkspace = workspace;
    let activeCatalog = catalog;
    const storyboardWorkflow = 'storyboard-character-frame' as const;
    const storyboardWorkflowHash = bundledCharacterWorkflowHash(storyboardWorkflow);
    const matchesStoryboardWorkflow = (candidate: typeof selected) =>
      candidate.name === STORYBOARD_CHARACTER_FRAME_PRESET_NAME &&
      candidate.current.supportedTargetTypes.includes('storyboard_panel') &&
      activeCatalog.profiles.some(
        (profile) =>
          profile.profileVersionId === candidate.current.workflowProfileVersionId &&
          profile.status === 'published' &&
          profile.manifest.apiWorkflowArtifact.expectedSha256 === storyboardWorkflowHash,
      );
    let storyboardPreset = activeWorkspace.presets.find(matchesStoryboardWorkflow);
    if (!storyboardPreset && this.ensureCharacterReferencePreset) {
      const connectionId =
        selected.current.connectionId ??
        activeWorkspace.connections.find(
          (connection) => connection.isDefault && connection.status === 'available',
        )?.id ??
        activeWorkspace.connections.find((connection) => connection.status === 'available')?.id;
      if (!connectionId)
        throw new ProjectAgentToolError(
          'DEPENDENCY_ERROR',
          '当前没有可用的 ComfyUI 图片连接，未提交首尾帧。',
        );
      const existingPreset = activeWorkspace.presets.find(
        (candidate) => candidate.name === STORYBOARD_CHARACTER_FRAME_PRESET_NAME,
      );
      const existingProfile = activeCatalog.profiles.find(
        (profile) =>
          profile.status === 'published' &&
          profile.manifest.displayName === STORYBOARD_CHARACTER_FRAME_PRESET_NAME &&
          profile.manifest.apiWorkflowArtifact.expectedSha256 === storyboardWorkflowHash &&
          characterReferenceInputSlot(profile.manifest) !== undefined,
      );
      await this.ensureCharacterReferencePreset({
        projectId,
        connectionId,
        ...(existingPreset
          ? {
              existingPresetId: existingPreset.id,
              expectedCurrentPresetVersionId: existingPreset.current.versionId,
            }
          : {}),
        ...(existingProfile ? { existingProfileVersionId: existingProfile.profileVersionId } : {}),
        workflow: storyboardWorkflow,
        presetName: STORYBOARD_CHARACTER_FRAME_PRESET_NAME,
        defaultParameters: { candidateCount: 1, cfg: 1, denoise: 0.75, steps: 12 },
        promptTemplateVersionId: selected.current.promptTemplateVersionId,
        supportedTargetTypes: ['storyboard_panel'],
        reference: {
          artifactId: preparedReference.artifactId,
          expectedSha256: preparedReference.sha256,
        },
      });
      [activeWorkspace, activeCatalog] = await Promise.all([
        this.loadWorkspace(),
        this.loadWorkflowCatalog(),
      ]);
      storyboardPreset = activeWorkspace.presets.find(matchesStoryboardWorkflow);
    }
    const compatible = (p: typeof selected) =>
      p.mediaKind === 'image' &&
      activeCatalog.profiles.some(
        (profile) =>
          profile.profileVersionId === p.current.workflowProfileVersionId &&
          profile.status === 'published' &&
          characterReferenceInputSlot(profile.manifest) !== undefined,
      );
    let preset = storyboardPreset ?? selected;
    if (!compatible(preset)) {
      const options = activeWorkspace.presets.filter(
        (p) =>
          compatible(p) &&
          p.current.connectionId === selected.current.connectionId &&
          (p.current.supportedTargetTypes.includes('storyboard_panel') ||
            p.current.supportedTargetTypes.includes('character')),
      );
      const storyboard = options.filter((p) =>
        p.current.supportedTargetTypes.includes('storyboard_panel'),
      );
      const choices = storyboard.length ? storyboard : options;
      if (choices.length !== 1)
        throw new ProjectAgentToolError(
          'REFERENCE_WORKFLOW_REQUIRED',
          '本镜头有人物，必须使用可接人物图片的工作流；没有唯一兼容的图片参考预设，未提交纯文生图。',
        );
      preset = choices[0]!;
    }
    if (!preset.current.supportedTargetTypes.includes('storyboard_panel')) {
      const result = mediaGenerationSavePresetResponseSchema.parse(
        await this.kernel.request(
          createMediaGenerationSavePresetRequest(randomUUID(), {
            projectId,
            id: stableUuid(`${projectId}:storyboard-reference:${preset.current.versionId}`),
            expectedCurrentVersionId: null,
            name: `分镜人物参考 · ${preset.name}`.slice(0, 120),
            mediaKind: 'image',
            connectionId: preset.current.connectionId,
            workflowProfileVersionId: preset.current.workflowProfileVersionId,
            promptTemplateVersionId: preset.current.promptTemplateVersionId,
            defaultParameters: preset.current.defaultParameters,
            supportedTargetTypes: ['storyboard_panel'],
            changeSummary: '复用现有人物图片工作流，为分镜自动绑定真实人物原图。',
          }),
        ),
      );
      if (!result.ok) {
        // First/last frames may prepare the same derived preset concurrently.
        const current =
          result.error.code === 'CONFLICT'
            ? (await this.loadWorkspace()).presets.find(
                (p) =>
                  p.id ===
                  stableUuid(`${projectId}:storyboard-reference:${preset.current.versionId}`),
              )
            : undefined;
        if (
          !current ||
          current.current.workflowProfileVersionId !== preset.current.workflowProfileVersionId ||
          current.current.connectionId !== preset.current.connectionId ||
          current.current.promptTemplateVersionId !== preset.current.promptTemplateVersionId ||
          !current.current.supportedTargetTypes.includes('storyboard_panel')
        )
          throw new ProjectAgentToolError(result.error.code, result.error.message);
        preset = current;
      } else preset = result.result;
    }
    const profile = activeCatalog.profiles.find(
      (p) => p.profileVersionId === preset.current.workflowProfileVersionId,
    )!;
    const slot = characterReferenceInputSlot(profile.manifest)!;
    const explicit = input.referenceImages ?? [];
    if (
      explicit.some(
        (b) =>
          b.nodeId === slot.nodeId &&
          b.inputName === slot.inputName &&
          (b.artifactId !== reference.artifactId ||
            b.expectedSha256 !== reference.sha256 ||
            b.crop !== undefined),
      )
    )
      throw new ProjectAgentToolError(
        'CONFLICT',
        '传入原图与本镜头的人物参考图冲突，未替换或丢弃任何参考图。',
      );
    const parameters = Object.fromEntries(
      Object.entries(input.parameters).filter(
        ([key]) =>
          preset.name !== STORYBOARD_CHARACTER_FRAME_PRESET_NAME ||
          !['denoise', 'height', 'width'].includes(key),
      ),
    );
    if (slot.slotId === 'source_image') {
      const denoise = parameters.denoise ?? preset.current.defaultParameters.denoise ?? 0.3;
      if (typeof denoise !== 'number' || !Number.isFinite(denoise) || denoise < 0 || denoise >= 1)
        throw new ProjectAgentToolError(
          'CONFLICT',
          '人物参考图生图的重绘强度必须小于 1，不能完全丢弃人物原图。',
        );
      parameters.denoise = denoise;
    }
    return {
      catalog: activeCatalog,
      preset,
      input: {
        ...input,
        presetVersionId: preset.current.versionId,
        context: {
          ...input.context,
          storyboardCharacterReferences: references,
          ...(preparedReference === undefined
            ? {}
            : {
                storyboardCharacterReferencePreparation: {
                  artifactId: preparedReference.artifactId,
                  sha256: preparedReference.sha256,
                  sourceArtifactId: reference.artifactId,
                  sourceSha256: reference.sha256,
                  sourceRegion: {
                    x: preparedReference.x,
                    y: preparedReference.y,
                    width: preparedReference.width,
                    height: preparedReference.height,
                    sourceWidth: preparedReference.sourceWidth,
                    sourceHeight: preparedReference.sourceHeight,
                    purpose: preparedReference.purpose,
                  },
                  preparationVersion: 'turnaround-front-panel-v1',
                },
              }),
          characterReferenceMethod:
            slot.slotId === 'source_image' ? 'img2img' : 'reference_conditioning',
        },
        parameters,
        referenceImages: [
          ...explicit.filter((b) => b.nodeId !== slot.nodeId || b.inputName !== slot.inputName),
          {
            nodeId: slot.nodeId,
            inputName: slot.inputName,
            artifactId:
              slot.slotId === 'source_image' ? preparedReference.artifactId : reference.artifactId,
            expectedSha256:
              slot.slotId === 'source_image' ? preparedReference.sha256 : reference.sha256,
          },
        ],
      },
    };
  }

  private async requireStoryboardReference(reference: {
    readonly artifactId: string;
    readonly sha256: string;
  }): Promise<ImageCropReceipt> {
    if (!this.prepareStoryboardCharacterReference)
      throw new ProjectAgentToolError(
        'SERVICE_UNAVAILABLE',
        '人物三视图需要先提取单人正面参考，当前参考图准备服务尚未就绪，未提交会继承三联画排版的分镜图片。',
      );
    return this.prepareStoryboardCharacterReference({
      projectId: this.requireProject(),
      artifactId: reference.artifactId,
      expectedSha256: reference.sha256,
    });
  }

  private async resolveCharacterTarget(targetId: string, role: string) {
    let document: CharacterVisualCreativeDocument | null;
    if (this.loadCharacterVisual !== undefined) {
      document = await this.loadCharacterVisual();
    } else {
      const response = creativeDocumentGetSeriesContextResponseSchema.parse(
        await this.kernel.request(
          createCreativeDocumentGetSeriesContextRequest(randomUUID(), {
            projectId: this.requireProject(),
          }),
        ),
      );
      if (!response.ok)
        throw new ProjectAgentToolError(response.error.code, response.error.message);
      document = response.result.characterVisual ?? null;
    }
    const characters = document?.current.content.characters ?? [];
    const matches = characters.filter((character) =>
      [character.characterKey, character.characterId, character.name].includes(targetId),
    );
    const character = matches.length === 1 ? matches[0] : undefined;
    const prompt = character?.prompts.find((entry) =>
      characterImageRoleMatches(role, entry, character.name),
    );
    if (character === undefined || prompt === undefined || document === null) {
      throw new ProjectAgentToolError(
        'INVALID_ARGUMENT',
        `人物或图片用途不存在。请读取 character_visual.get_context 的 imageGenerationTargets，使用其中的 targetId 与 role。可用目标：${JSON.stringify(characterImageGenerationTargets(document).map((target) => ({ targetId: target.targetId, roles: target.roles.map((entry) => entry.role) })))}`,
      );
    }
    if (prompt.status === 'review_required') {
      throw new ProjectAgentToolError(
        'CONFLICT',
        '该人物图片提示词受上游修改影响，请先复核人物视觉设定再生成。',
      );
    }
    return {
      identity: character.identity,
      look: character.look,
      prompts: character.prompts,
      prompt,
      name: character.name,
      targetIds: [character.characterKey, character.characterId, character.name],
      targetId: character.characterKey,
      role: characterImagePromptGenerationRole(prompt.view),
      context: {
        characterName: character.name,
        promptId: prompt.promptId,
        promptRevision: prompt.revision,
        visualVersionId: document.current.versionId,
        lookId: character.look.lookId,
      },
    };
  }

  public async cancelJob(input: z.infer<typeof mediaGenerationJobActionArgumentsSchema>) {
    const projectId = this.requireProject();
    const response = mediaGenerationCancelJobResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationCancelJobRequest(randomUUID(), { jobId: input.jobId, projectId }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    await this.executor?.cancel(input.jobId);
    return {
      contractVersion: 1,
      job: response.result,
      message: '已经请求取消生成任务。',
    };
  }

  public async retryJob(input: z.infer<typeof mediaGenerationJobActionArgumentsSchema>) {
    const projectId = this.requireProject();
    if (this.executor === undefined) {
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '桌面生成执行器尚未就绪。');
    }
    const response = mediaGenerationRetryJobResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationRetryJobRequest(randomUUID(), { projectId, jobId: input.jobId }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    const job = response.result;
    this.executor.execute(job.id, projectId);
    return {
      contractVersion: 1,
      job,
      message: '已通过重试检查并请求执行，新尝试会保留在原任务下。',
    };
  }

  public async generateCharacterImage(
    input: z.infer<typeof generateCharacterImageArgumentsSchema>,
    taskId: string,
  ) {
    const target = await this.resolveCharacterTarget(input.character, input.role);
    return deduplicateCharacterSubmission(
      this.kernel,
      `${this.requireProject()}:${target.targetId}:${target.prompt.promptId}:${target.prompt.revision}:${input.presetName ?? ''}`,
      () => this.submitCharacterImage(input, taskId, target),
    );
  }

  private async submitCharacterImage(
    input: z.infer<typeof generateCharacterImageArgumentsSchema>,
    taskId: string,
    target: Awaited<ReturnType<ProjectMediaGenerationToolService['resolveCharacterTarget']>>,
  ) {
    const workflow = characterWorkflowForView(target.prompt.view);
    const preferredPresetName = workflow.presetName;
    let [workspace, catalog] = await Promise.all([
      this.loadWorkspace(),
      this.loadWorkflowCatalog(),
    ]);
    const requestedPresetName =
      target.prompt.view === 'turnaround_sheet' &&
      input.presetName !== undefined &&
      workspace.presets.some((preset) => preset.name === input.presetName)
        ? input.presetName
        : undefined;
    const reusable = workspace.jobs
      .filter(
        (job) =>
          job.targetType === 'character' &&
          target.targetIds.includes(job.targetId) &&
          characterImageRoleMatches(job.role, target.prompt, target.name) &&
          characterImageSourceStatus(job.contextSnapshot, target.context) !== 'outdated' &&
          job.status === 'completed' &&
          job.candidates.some((c) => c.mediaKind === 'image' && c.status !== 'rejected'),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const namedPreset = requestedPresetName
      ? workspace.presets.find((preset) => preset.name === requestedPresetName)
      : undefined;
    const active = workspace.jobs.find(
      (job) =>
        job.targetType === 'character' &&
        target.targetIds.includes(job.targetId) &&
        characterImageRoleMatches(job.role, target.prompt, target.name) &&
        characterImageSourceStatus(job.contextSnapshot, target.context) === 'current' &&
        !['completed', 'failed', 'canceled'].includes(job.status) &&
        (requestedPresetName === undefined ||
          job.presetVersionId === namedPreset?.current.versionId),
    );
    if (active)
      return {
        contractVersion: 1,
        reused: true,
        message: '这项图片已有后台任务，继续显示原任务进度，没有重复提交。',
        job: {
          id: active.id,
          status: active.status,
          targetId: active.targetId,
          role: active.role,
          candidates: active.candidates,
        },
      };
    if (
      !input.regenerate &&
      reusable &&
      (requestedPresetName === undefined ||
        reusable.presetVersionId === namedPreset?.current.versionId)
    )
      return {
        contractVersion: 1,
        reused: true,
        message: '当前版本已有同用途图片，直接展示已有候选；没有重复生成，也没有代替用户采用。',
        job: {
          id: reusable.id,
          status: reusable.status,
          targetId: reusable.targetId,
          role: reusable.role,
          candidates: reusable.candidates.filter(
            (c) => c.mediaKind === 'image' && c.status !== 'rejected',
          ),
        },
      };
    const hasImage = workspace.jobs.some(
      (job) =>
        job.targetType === 'character' &&
        target.targetIds.includes(job.targetId) &&
        job.candidates.some((c) => c.mediaKind === 'image' && c.status !== 'rejected'),
    );
    const initial = !hasImage && target.prompt.view === 'turnaround_sheet';
    let presets = workspace.presets.filter((preset) => {
      if (
        preset.mediaKind !== 'image' ||
        (requestedPresetName && preset.name !== requestedPresetName)
      )
        return false;
      if (!initial && requestedPresetName === undefined && preset.name !== preferredPresetName)
        return false;
      if (!preset.current.supportedTargetTypes.includes('character')) return false;
      const profile = catalog.profiles.find(
        (p) =>
          p.profileVersionId === preset.current.workflowProfileVersionId &&
          p.status === 'published',
      );
      if (!profile) return false;
      if (
        !initial &&
        (profile.manifest.displayName !== REMOTE_CHARACTER_REFERENCE_PROFILE_NAME ||
          characterReferenceInputSlot(profile.manifest)?.slotId !== 'character_reference')
      )
        return false;
      const reference = characterReferenceInputSlot(profile.manifest);
      return initial ? reference === undefined : reference !== undefined;
    });
    if (presets.length === 0 && initial && this.ensureCharacterTextPreset) {
      const connection =
        workspace.connections.find((item) => item.isDefault && item.status === 'available') ??
        workspace.connections.find((item) => item.status === 'available');
      const promptTemplate =
        workspace.promptTemplates.find(
          (template) =>
            template.mediaKind === 'image' &&
            template.scope === 'character' &&
            template.name === '人物标准三视图',
        ) ??
        workspace.promptTemplates.find(
          (template) => template.mediaKind === 'image' && template.scope === 'character',
        );
      if (!connection || !promptTemplate)
        throw new ProjectAgentToolError(
          'WORKFLOW_REQUIRED',
          '当前图片连接还没有准备好，暂时不能生成人物图。请检查图片连接后再试。',
        );
      const existingProfile = catalog.profiles.find(
        (profile) =>
          profile.status === 'published' &&
          profile.manifest.displayName === REMOTE_CHARACTER_TEXT_PROFILE_NAME &&
          !profile.manifest.inputSlots.some(
            (slot) => slot.valueType === 'artifact' && slot.required,
          ),
      );
      const existingPreset = workspace.presets.find(
        (preset) => preset.name === CHARACTER_TEXT_PRESET_NAME,
      );
      await this.ensureCharacterTextPreset({
        projectId: this.requireProject(),
        connection,
        connectionId: connection.id,
        ...(existingPreset
          ? {
              existingPresetId: existingPreset.id,
              expectedCurrentPresetVersionId: existingPreset.current.versionId,
            }
          : {}),
        ...(existingProfile
          ? {
              existingProfileVersionId: existingProfile.profileVersionId,
            }
          : {}),
        promptTemplateVersionId: promptTemplate.current.versionId,
      });
      [workspace, catalog] = await Promise.all([this.loadWorkspace(), this.loadWorkflowCatalog()]);
      presets = workspace.presets.filter((preset) => {
        if (
          preset.mediaKind !== 'image' ||
          preset.name !== CHARACTER_TEXT_PRESET_NAME ||
          !preset.current.supportedTargetTypes.includes('character')
        )
          return false;
        const profile = catalog.profiles.find(
          (item) =>
            item.profileVersionId === preset.current.workflowProfileVersionId &&
            item.status === 'published',
        );
        return (
          profile !== undefined &&
          profile.manifest.displayName === REMOTE_CHARACTER_TEXT_PROFILE_NAME &&
          !profile.manifest.inputSlots.some(
            (slot) => slot.valueType === 'artifact' && slot.required,
          )
        );
      });
    }
    if (
      presets.length === 0 &&
      !initial &&
      requestedPresetName === undefined &&
      this.ensureCharacterReferencePreset
    ) {
      const connection =
        workspace.connections.find((item) => item.isDefault && item.status === 'available') ??
        workspace.connections.find((item) => item.status === 'available');
      const templatePreset =
        workspace.presets.find((preset) =>
          characterImageRoleMatches(preset.name, target.prompt, target.name),
        ) ?? workspace.presets.find((preset) => preset.mediaKind === 'image');
      const sourceReference = selectCharacterReference(workspace.jobs, target.targetIds, target);
      const sourceCandidate = sourceReference?.candidate;
      const existingProfile = catalog.profiles.find(
        (profile) =>
          profile.status === 'published' &&
          profile.manifest.displayName === REMOTE_CHARACTER_REFERENCE_PROFILE_NAME &&
          characterReferenceInputSlot(profile.manifest)?.slotId === 'character_reference',
      );
      if (!connection || !templatePreset || !sourceCandidate)
        throw new ProjectAgentToolError(
          'DEPENDENCY_ERROR',
          '人物参考图、当前图片连接或图片提示模板不完整，未提交生成任务。',
        );
      const existingPreset = workspace.presets.find(
        (preset) => preset.name === preferredPresetName,
      );
      await this.ensureCharacterReferencePreset({
        projectId: this.requireProject(),
        connection,
        connectionId: connection.id,
        ...(existingPreset
          ? {
              existingPresetId: existingPreset.id,
              expectedCurrentPresetVersionId: existingPreset.current.versionId,
            }
          : {}),
        presetName: preferredPresetName,
        ...(workflow.defaultParameters
          ? {
              defaultParameters: workflow.defaultParameters,
            }
          : {}),
        ...(existingProfile ? { existingProfileVersionId: existingProfile.profileVersionId } : {}),
        promptTemplateVersionId: templatePreset.current.promptTemplateVersionId,
        reference: {
          artifactId: sourceCandidate.artifactId,
          expectedSha256: sourceCandidate.sha256,
        },
      });
      [workspace, catalog] = await Promise.all([this.loadWorkspace(), this.loadWorkflowCatalog()]);
      presets = workspace.presets.filter((preset) => {
        if (preset.mediaKind !== 'image') return false;
        if (preset.name !== preferredPresetName) return false;
        if (!preset.current.supportedTargetTypes.includes('character')) return false;
        const profile = catalog.profiles.find(
          (item) =>
            item.profileVersionId === preset.current.workflowProfileVersionId &&
            item.status === 'published',
        );
        return (
          profile !== undefined &&
          profile.manifest.displayName === REMOTE_CHARACTER_REFERENCE_PROFILE_NAME &&
          characterReferenceInputSlot(profile.manifest)?.slotId === 'character_reference'
        );
      });
    }
    if (presets.length === 0)
      throw new ProjectAgentToolError(
        'WORKFLOW_REQUIRED',
        initial
          ? '当前图片连接里还没有可用的人物文生图工作流。请在工作流页选择或导入一条人物文生图工作流后再试。'
          : '当前人物参考图工作流还没有准备好，请稍后再试。',
      );
    if (presets.length !== 1)
      throw new ProjectAgentToolError(
        'VALIDATION_ERROR',
        `有多个可用方案，请选择 presetName：${presets.map((p) => p.name).join('、')}`,
      );
    const preset = presets[0]!;
    const referenceSelection = initial
      ? undefined
      : selectCharacterReference(workspace.jobs, target.targetIds, target);
    if (!initial && !referenceSelection)
      throw new ProjectAgentToolError(
        'DEPENDENCY_ERROR',
        '当前人物没有可用参考图片，未提交生成任务。',
      );
    const referenceCrop =
      referenceSelection?.job.role === '人物三视图合图' &&
      (target.prompt.view === 'face_closeup' ||
        target.prompt.view === 'expression_sheet' ||
        (target.prompt.view === 'pose_sheet' &&
          characterReferenceInputSlot(
            catalog.profiles.find(
              (profile) => profile.profileVersionId === preset.current.workflowProfileVersionId,
            )!.manifest,
          )?.slotId === 'source_image')) &&
      this.cropTurnaroundFaceReference
        ? await this.cropTurnaroundFaceReference({
            projectId: this.requireProject(),
            artifactId: referenceSelection.candidate.artifactId,
            expectedSha256: referenceSelection.candidate.sha256,
            view: target.prompt.view,
          })
        : undefined;
    const capabilities = promptCapabilitiesForPreset(
      catalog,
      preset.current.workflowProfileVersionId,
    );
    const result = await this.createJob(
      mediaGenerationCreateJobArgumentsSchema.parse({
        targetType: 'character',
        targetId: target.targetId,
        role: target.role,
        presetVersionId: preset.current.versionId,
        requestKey: `character.${stableUuid(
          JSON.stringify({
            taskId,
            targetId: target.targetId,
            promptId: target.prompt.promptId,
            promptRevision: target.prompt.revision,
            visualVersionId: target.context.visualVersionId,
            presetVersionId: preset.current.versionId,
          }),
        )}`,
        positivePrompt: characterExecutionPrompt(
          target.prompt.effectivePositivePrompt,
          target.prompt.view,
        ),
        negativePrompt: capabilities.availableInputSlots.includes('negative_prompt')
          ? characterExecutionNegativePrompt(
              target.prompt.effectivePositivePrompt,
              target.prompt.effectiveNegativePrompt,
              JSON.stringify({ identity: target.identity, look: target.look }),
            )
          : '',
        context: { ...target.context, characterPromptView: target.prompt.view },
        characterGenerationMode: initial ? 'initial_design' : 'reference',
        ...(referenceSelection
          ? { characterReferenceCandidateId: referenceSelection.candidate.id }
          : {}),
        ...(referenceCrop ? { characterReferenceCrop: referenceCrop } : {}),
      }),
    );
    return {
      contractVersion: result.contractVersion,
      message: result.message,
      job: {
        id: result.job.id,
        status: result.job.status,
        targetId: result.job.targetId,
        role: result.job.role,
        candidates: result.job.candidates,
      },
    };
  }

  public async generateCharacterVideo(
    input: z.infer<typeof generateCharacterVideoArgumentsSchema>,
    taskId: string,
  ) {
    assertEnglishExecutionPrompt(input.action, '人物视频动作描述');
    const projectId = this.requireProject();
    const target = await this.resolveCharacterTarget(input.character, '人物三视图合图');
    let [workspace, catalog] = await Promise.all([
      this.loadWorkspace(),
      this.loadWorkflowCatalog(),
    ]);
    const source = selectCharacterReference(workspace.jobs, target.targetIds, target);
    if (!source)
      throw new ProjectAgentToolError(
        'DEPENDENCY_ERROR',
        `${target.name}还没有可用的人物三视图，请先生成并查看人物图片。`,
      );
    const actionHash = createHash('sha256').update(input.action).digest('hex');
    const reusable = workspace.jobs
      .filter(
        (job) =>
          job.targetType === 'character' &&
          target.targetIds.includes(job.targetId) &&
          job.role === '人物动态测试' &&
          job.contextSnapshot.characterVideoActionHash === actionHash &&
          job.contextSnapshot.visualVersionId === target.context.visualVersionId &&
          job.contextSnapshot.lookId === target.context.lookId &&
          job.status === 'completed' &&
          job.candidates.some(
            (candidate) => candidate.mediaKind === 'video' && candidate.status !== 'rejected',
          ),
      )
      .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    if (!input.regenerate && reusable)
      return {
        contractVersion: 1,
        reused: true,
        message: '当前人物版本已有同一动作的视频，直接展示已有候选；没有重复生成。',
        job: {
          id: reusable.id,
          status: reusable.status,
          targetId: reusable.targetId,
          role: reusable.role,
          candidates: reusable.candidates.filter(
            (candidate) => candidate.mediaKind === 'video' && candidate.status !== 'rejected',
          ),
        },
      };
    if (!this.prepareCharacterVideoReferences || !this.ensureCharacterVideoPreset)
      throw new ProjectAgentToolError(
        'SERVICE_UNAVAILABLE',
        '人物多图视频服务尚未就绪，请稍后再试。',
      );
    const crops = await this.prepareCharacterVideoReferences({
      projectId,
      artifactId: source.candidate.artifactId,
      expectedSha256: source.candidate.sha256,
    });
    if (crops.length !== MULTI_REFERENCE_VIDEO_INPUTS.length)
      throw new ProjectAgentToolError('DEPENDENCY_ERROR', '人物多视角参考准备不完整。');
    const referenceImages = MULTI_REFERENCE_VIDEO_INPUTS.map((slot, index) => ({
      ...slot,
      artifactId: source.candidate.artifactId,
      expectedSha256: source.candidate.sha256,
      ...(crops[index] ? { crop: crops[index]! } : {}),
    }));
    const profileMatches = (profileVersionId: string | null) =>
      catalog.profiles.some(
        (profile) =>
          profile.profileVersionId === profileVersionId &&
          profile.status === 'published' &&
          profile.manifest.apiWorkflowArtifact.expectedSha256 ===
            bundledMultiReferenceVideoWorkflowHash,
      );
    let preset = workspace.presets.find(
      (candidate) =>
        candidate.name === MULTI_REFERENCE_VIDEO_PRESET_NAME &&
        candidate.mediaKind === 'video' &&
        candidate.current.supportedTargetTypes.includes('character') &&
        profileMatches(candidate.current.workflowProfileVersionId),
    );
    if (!preset) {
      const connection =
        workspace.connections.find((item) => item.isDefault && item.status === 'available') ??
        workspace.connections.find((item) => item.status === 'available');
      const promptTemplate =
        workspace.promptTemplates.find(
          (template) => template.mediaKind === 'video' && template.scope === 'character',
        ) ?? workspace.promptTemplates.find((template) => template.mediaKind === 'video');
      if (!connection)
        throw new ProjectAgentToolError('DEPENDENCY_ERROR', '当前没有可用的云端视频连接。');
      const existingPreset = workspace.presets.find(
        (candidate) => candidate.name === MULTI_REFERENCE_VIDEO_PRESET_NAME,
      );
      const existingProfile = catalog.profiles.find(
        (profile) =>
          profile.status === 'published' &&
          profile.manifest.apiWorkflowArtifact.expectedSha256 ===
            bundledMultiReferenceVideoWorkflowHash,
      );
      await this.ensureCharacterVideoPreset({
        projectId,
        connectionId: connection.id,
        referenceImages,
        ...(promptTemplate ? { promptTemplateVersionId: promptTemplate.current.versionId } : {}),
        ...(existingPreset
          ? {
              existingPresetId: existingPreset.id,
              expectedCurrentPresetVersionId: existingPreset.current.versionId,
            }
          : {}),
        ...(existingProfile ? { existingProfileVersionId: existingProfile.profileVersionId } : {}),
      });
      [workspace, catalog] = await Promise.all([this.loadWorkspace(), this.loadWorkflowCatalog()]);
      preset = workspace.presets.find(
        (candidate) =>
          candidate.name === MULTI_REFERENCE_VIDEO_PRESET_NAME &&
          candidate.mediaKind === 'video' &&
          candidate.current.supportedTargetTypes.includes('character') &&
          catalog.profiles.some(
            (profile) =>
              profile.profileVersionId === candidate.current.workflowProfileVersionId &&
              profile.status === 'published' &&
              profile.manifest.apiWorkflowArtifact.expectedSha256 ===
                bundledMultiReferenceVideoWorkflowHash,
          ),
      );
    }
    if (!preset)
      throw new ProjectAgentToolError(
        'WORKFLOW_REQUIRED',
        '云端 H3 多图参考视频工作流还没有准备完成。',
      );
    const result = await this.createJob(
      mediaGenerationCreateJobArgumentsSchema.parse({
        targetType: 'character',
        targetId: target.targetId,
        role: '人物动态测试',
        presetVersionId: preset.current.versionId,
        requestKey: `character-video.${stableUuid(`${taskId}:${target.targetId}:${actionHash}`)}`,
        positivePrompt: characterVideoPrompt(target.prompt.effectivePositivePrompt, input.action),
        negativePrompt: '',
        context: {
          ...target.context,
          characterVideoActionHash: actionHash,
          characterVideoReferenceVersion: 'turnaround-five-view-v1',
        },
        characterGenerationMode: 'reference_video',
        characterReferenceCandidateId: source.candidate.id,
        referenceImages,
      }),
    );
    return {
      contractVersion: result.contractVersion,
      message: result.message,
      job: {
        id: result.job.id,
        status: result.job.status,
        targetId: result.job.targetId,
        role: result.job.role,
        candidates: result.job.candidates,
      },
    };
  }

  public async adoptCandidate(input: z.infer<typeof mediaGenerationAdoptCandidateArgumentsSchema>) {
    const projectId = this.requireProject();
    const workspace = await this.loadWorkspace();
    const job = workspace.jobs.find((candidate) =>
      candidate.candidates.some((item) => item.id === input.candidateId),
    );
    if (job === undefined) throw new ProjectAgentToolError('NOT_FOUND', '生成候选不存在。');
    let characterTarget: Awaited<ReturnType<typeof this.resolveCharacterTarget>> | null = null;
    if (job.targetType === 'character') {
      const candidate = job.candidates.find((entry) => entry.id === input.candidateId)!;
      if (candidate.mediaKind !== 'image') {
        throw new ProjectAgentToolError('CONFLICT', '人物图片槽位不能采用视频或其他非图片结果。');
      }
      const target = await this.resolveCharacterTarget(job.targetId, job.role);
      characterTarget = target;
      if (characterImageSourceStatus(job.contextSnapshot, target.context) === 'outdated') {
        throw new ProjectAgentToolError(
          'CONFLICT',
          '人物视觉设定或图片提示词已经更新，这张候选来源已过期，请按当前设定重新生成。',
        );
      }
    }
    const existingCharacterBinding =
      characterTarget === null
        ? undefined
        : workspace.bindings
            .filter(
              (binding) =>
                binding.isPrimary &&
                binding.targetType === 'character' &&
                characterTarget.targetIds.includes(binding.targetId) &&
                characterImageRoleMatches(
                  binding.role,
                  characterTarget.prompt,
                  characterTarget.name,
                ),
            )
            .sort((a, b) => b.boundAt.localeCompare(a.boundAt))[0];
    const response = mediaGenerationAdoptCandidateResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationAdoptCandidateRequest(randomUUID(), {
          assetId: input.isPrimary ? (existingCharacterBinding?.assetId ?? null) : null,
          assetName: input.assetName ?? job.role,
          candidateId: input.candidateId,
          isPrimary: input.isPrimary,
          projectId,
          role: job.role,
          targetId: job.targetId,
          targetType: job.targetType,
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    const characterAssetReadiness =
      characterTarget === null
        ? undefined
        : characterAssetReadinessAfterAdoption(
            workspace,
            characterTarget,
            input.isPrimary ? characterTarget.role : null,
          );
    return {
      ...response.result,
      contractVersion: 1,
      ...(characterAssetReadiness ? { characterAssetReadiness } : {}),
      message:
        characterAssetReadiness === undefined
          ? '候选结果已采纳为正式素材，并绑定到原创作对象。'
          : characterAssetReadiness.complete
            ? `${characterAssetReadiness.characterName}的五类人物图片均已采用为正式素材。`
            : `${characterTarget!.role}已采用为正式素材；${characterAssetReadiness.characterName}仍缺${characterAssetReadiness.remainingRoles.join('、')}，人物资产尚未完成。`,
    };
  }

  public async presentCandidates(
    input: z.infer<typeof mediaGenerationPresentCandidatesArgumentsSchema>,
  ) {
    const workspace = await this.loadWorkspace();
    const available = new Set(
      workspace.jobs.flatMap((job) => job.candidates.map((candidate) => candidate.id)),
    );
    const missing = input.candidateIds.filter((candidateId) => !available.has(candidateId));
    if (missing.length > 0) {
      throw new ProjectAgentToolError(
        'NOT_FOUND',
        '要展示的生成候选不存在于当前项目，请重新读取任务结果。',
      );
    }
    return {
      contractVersion: 1,
      presentation: {
        candidateIds: [...input.candidateIds],
        ...(input.title === undefined ? {} : { title: input.title }),
      },
    };
  }

  private async loadWorkspace() {
    const projectId = this.requireProject();
    const response = mediaGenerationGetWorkspaceResponseSchema.parse(
      await this.kernel.request(createMediaGenerationGetWorkspaceRequest(randomUUID(), projectId)),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return response.result;
  }

  private async loadWorkflowCatalog() {
    const projectId = this.requireProject();
    const response = executionGetWorkflowCatalogResponseSchema.parse(
      await this.kernel.request(
        createExecutionGetWorkflowCatalogRequest(randomUUID(), { limit: 200, projectId }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return response.result;
  }

  private requireProject(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先打开一个项目再使用生成能力。');
    }
    return this.projectId;
  }
}

function characterAssetReadinessAfterAdoption(
  workspace: MediaGenerationWorkspace,
  target: {
    readonly context: {
      readonly lookId: string;
      readonly promptId: string;
      readonly promptRevision: number;
      readonly visualVersionId: string;
    };
    readonly name: string;
    readonly prompts: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'];
    readonly targetIds: readonly string[];
  },
  newlyAdoptedRole: string | null,
) {
  const requiredRoles = target.prompts.map((prompt) =>
    characterImagePromptGenerationRole(prompt.view),
  );
  const adoptedRoles = requiredRoles.filter((role) => {
    if (role === newlyAdoptedRole) return true;
    const prompt = target.prompts.find((candidate) =>
      characterImageRoleMatches(role, candidate, target.name),
    );
    if (!prompt) return false;
    const binding = workspace.bindings
      .filter(
        (candidate) =>
          candidate.isPrimary &&
          candidate.targetType === 'character' &&
          target.targetIds.includes(candidate.targetId) &&
          characterImageRoleMatches(candidate.role, prompt, target.name),
      )
      .sort((left, right) => right.boundAt.localeCompare(left.boundAt))[0];
    if (!binding) return false;
    const asset = workspace.assets.find((candidate) => candidate.id === binding.assetId);
    const context = asset?.current.generationSnapshot.context;
    return (
      typeof context === 'object' &&
      context !== null &&
      characterImageSourceStatus(context as Record<string, unknown>, {
        ...target.context,
        promptId: prompt.promptId,
        promptRevision: prompt.revision,
      }) !== 'outdated'
    );
  });
  const remainingRoles = requiredRoles.filter((role) => !adoptedRoles.includes(role));
  return {
    adoptedRoles,
    characterName: target.name,
    complete: remainingRoles.length === 0,
    remainingRoles,
    requiredRoles,
  };
}

function promptCapabilitiesForPreset(
  catalog: WorkflowCatalog,
  workflowProfileVersionId: string | null,
) {
  const profile = catalog.profiles.find(
    (candidate) =>
      candidate.profileVersionId === workflowProfileVersionId && candidate.status === 'published',
  );
  const availableInputSlots = profile?.manifest.inputSlots.map((slot) => slot.slotId) ?? [];
  const referenceSlot =
    profile === undefined ? undefined : characterReferenceInputSlot(profile.manifest);
  return {
    availableInputSlots,
    characterReferenceMethod:
      referenceSlot?.slotId === 'source_image'
        ? 'img2img'
        : referenceSlot === undefined
          ? null
          : 'reference_conditioning',
    inputSlots: profile?.manifest.inputSlots ?? [],
    knownLimitations: profile?.manifest.knownLimitations ?? [],
    modelDependencies:
      profile?.manifest.dependencies
        .filter((dependency) => dependency.kind === 'model')
        .map((dependency) => dependency.packageName) ?? [],
    workflowName: profile?.manifest.displayName ?? null,
  };
}

export function assertEnglishExecutionPrompt(value: string, label: string): void {
  if (value.length === 0) return;
  const withoutQuotedText = value.replace(/(["'])(?:\\.|(?!\1).)*\1/gu, '');
  if (/\p{Script=Han}/u.test(withoutQuotedText)) {
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      `${label}必须使用英文；只有需要画面准确呈现的中文文字可以放在英文引号内。`,
    );
  }
}

interface CharacterWorkflowSelection {
  readonly defaultParameters?: Record<string, string | number | boolean | null>;
  readonly presetName: string;
  readonly setupMessage: string;
}

export function selectCharacterReference(
  jobs: readonly MediaGenerationJob[],
  targetIds: readonly string[],
  target?: {
    readonly name: string;
    readonly prompt: { readonly view: string };
    readonly prompts: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'];
    readonly context: { readonly visualVersionId: string; readonly lookId: string };
  },
) {
  const viewOf = (job: MediaGenerationJob) =>
    target?.prompts.find((prompt) => characterImageRoleMatches(job.role, prompt, target.name));
  const rank = (job: MediaGenerationJob) => {
    const view = viewOf(job)?.view;
    const head =
      target?.prompt.view === 'face_closeup' || target?.prompt.view === 'expression_sheet';
    if (head && (view === 'face_closeup' || job.role === '正面脸部近景')) return 0;
    if (view === 'front_full_body' || job.role === '正面全身标准图') return 1;
    if (view === 'turnaround_sheet' || job.role === '人物三视图合图') return 2;
    return 3;
  };
  return jobs
    .filter((job) => {
      if (
        job.targetType !== 'character' ||
        !targetIds.includes(job.targetId) ||
        job.status !== 'completed'
      )
        return false;
      if (!target) return true;
      const prompt = viewOf(job);
      return (
        prompt !== undefined &&
        prompt.status !== 'review_required' &&
        characterImageSourceStatus(job.contextSnapshot, {
          ...target.context,
          promptId: prompt.promptId,
          promptRevision: prompt.revision,
        }) !== 'outdated'
      );
    })
    .flatMap((job) => job.candidates.map((candidate) => ({ candidate, job })))
    .filter(({ candidate }) => candidate.mediaKind === 'image' && candidate.status !== 'rejected')
    .sort(
      (a, b) =>
        Number(b.candidate.status === 'adopted') - Number(a.candidate.status === 'adopted') ||
        rank(a.job) - rank(b.job) ||
        b.job.createdAt.localeCompare(a.job.createdAt),
    )[0];
}

function characterWorkflowForView(view: string): CharacterWorkflowSelection {
  switch (view) {
    case 'face_closeup':
      return {
        defaultParameters: {
          candidateCount: 1,
        },
        presetName: CHARACTER_FACE_CLOSEUP_PRESET_NAME,
        setupMessage:
          '人物三视图已经存在，系统将从正面视图裁取头肩参考，并交给当前云端单图编辑工作流生成脸部近景。',
      };
    case 'expression_sheet':
      return {
        defaultParameters: {
          candidateCount: 1,
        },
        presetName: CHARACTER_EXPRESSION_PRESET_NAME,
        setupMessage:
          '人物三视图已经存在，系统将用当前云端单图编辑工作流一次生成完整六宫格表情表。',
      };
    case 'pose_sheet':
      return {
        defaultParameters: {
          candidateCount: 1,
        },
        presetName: CHARACTER_POSE_SHEET_PRESET_NAME,
        setupMessage: '人物三视图已经存在，系统将用当前云端单图编辑工作流一次生成完整动作姿态表。',
      };
    case 'costume_reference':
      return {
        defaultParameters: { candidateCount: 1 },
        presetName: CHARACTER_COSTUME_SHEET_PRESET_NAME,
        setupMessage:
          '人物三视图已经存在，系统将用当前云端单图编辑工作流一次生成完整服装拆解参考图。',
      };
    default:
      return {
        presetName: CHARACTER_REFERENCE_PRESET_NAME,
        setupMessage:
          '人物三视图已经存在，系统需要从当前 ComfyUI 工作流库导入可使用真实人物参考图的编辑流程。',
      };
  }
}

export function characterExecutionPrompt(value: string, view: string): string {
  const instruction = {
    face_closeup:
      'Edit the provided reference into one single front-facing head-and-shoulders portrait. The face and hair must fill most of the square frame. Do not output a full-body person, turnaround, collage, contact sheet, or multiple panels.',
    expression_sheet:
      'Edit the provided reference into one clean multi-panel grid of equal head-and-shoulders portraits. Follow the exact panel count, layout, and expression order specified below. Keep the same face, hair, clothing neckline, framing, camera angle, and lighting in every panel. Do not include a full-body figure or mix portrait and body panels.',
    pose_sheet:
      'Edit the provided reference into a full-body action sheet. Follow the exact panel count, layout, and actions specified below. Each panel must show a distinct body pose and the complete head, hands, legs, and footwear, with one person per panel and the same face and costume throughout. Do not substitute facial-expression changes for body actions.',
    costume_reference:
      'Edit the provided reference into a costume continuity sheet following the composition specified below. Keep the clothing fully worn on an intact figure; show requested garment details in separate insets. Preserve the actual layers, length, fabric, closures and footwear. No redesign, cutaway anatomy, measurement diagrams, detached body parts or floating clothing.',
  }[view];
  // A generated positive prompt may accidentally append its own negative section.
  // Do not feed those exclusions back as desired visual content.
  const positive = value
    .replace(/(?:\r?\n|\\n)+\s*(?:Reverse|Negative(?: prompt)?)\s*:[\s\S]*$/iu, '')
    .trim();
  return instruction === undefined ? positive : `${instruction}\n\n${positive}`;
}

export function characterExecutionNegativePrompt(
  positive: string,
  negative: string,
  protectedIdentity = '',
): string {
  const withoutIdentityDump = negative.replace(/(?:^|[,;]\s*)identity\s*:[\s\S]*$/iu, '');
  const positiveTokens = new Set(promptTokens(`${positive} ${protectedIdentity}`));
  return withoutIdentityDump
    .split(/[,;\n]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .filter((item) => {
      if (NEGATIVE_VISUAL_ERROR.test(item)) return true;
      const tokens = promptTokens(item);
      if (tokens.length < 2) return true;
      const overlap = tokens.filter((token) => positiveTokens.has(token)).length / tokens.length;
      return overlap < 0.75;
    })
    .join(', ');
}

const NEGATIVE_VISUAL_ERROR =
  /\b(?:altered|anime|blur|cgi|complex|cropped|different|distorted|excessive|extra|incorrect|inconsistent|illustration|logo|low[- ]?quality|malformed|missing|misplaced|moved|plastic|removed|replaced|swapped|text|watermark|waxy|wrong)\b/iu;

function promptTokens(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9]+/gu) ?? [];
}

export function characterVideoPrompt(identityPrompt: string, action: string): string {
  const identity = identityPrompt
    .replace(/(?:^|\n)\s*(?:Composition|Layout):[^\n]*/giu, ' ')
    .replace(/[^.]*\b(?:three-view|turnaround|reference sheet|contact sheet)\b[^.]*\./giu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return `subject_definitions:
<Subject 1> is the same adult person shown in <Picture 1>, <Picture 2>, <Picture 3>, <Picture 4>, and <Picture 5>. Pictures 1-3 define the front, profile, and back appearance; Picture 4 defines the face; Picture 5 is the complete identity and wardrobe reference. Preserve the exact identity, age, face, hairstyle, body proportions, clothing layers, colors, materials, accessories, and footwear. Formal identity notes: ${identity}
integrated_multimodal_description:
One continuous five-second cinematic live-action shot. ${action} Preserve the same person and wardrobe throughout. One person only, natural anatomy, two hands, no wardrobe change, no cut, no visible writing, no signs, no logos, no subtitles.
overall_soundscape: Natural restrained ambience matching the scene. No speech unless the action explicitly requires dialogue.
non_diegetic_music: N/A.`;
}

function characterReferencePromptStillMatches(
  sourceJob: Pick<MediaGenerationJob, 'contextSnapshot' | 'effectivePositivePrompt'>,
  currentTarget: {
    readonly context: { readonly lookId: string; readonly promptId: string };
    readonly prompt: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number];
  },
): boolean {
  return (
    typeof currentTarget.prompt.effectivePositivePrompt === 'string' &&
    sourceJob.contextSnapshot.promptId === currentTarget.context.promptId &&
    sourceJob.contextSnapshot.lookId === currentTarget.context.lookId &&
    sourceJob.effectivePositivePrompt ===
      characterExecutionPrompt(
        currentTarget.prompt.effectivePositivePrompt,
        currentTarget.prompt.view,
      )
  );
}

function stableUuid(seed: string): string {
  const hexadecimal = createHash('sha256').update(seed).digest('hex').slice(0, 32).split('');
  hexadecimal[12] = '4';
  hexadecimal[16] = ((Number.parseInt(hexadecimal[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  return `${hexadecimal.slice(0, 8).join('')}-${hexadecimal.slice(8, 12).join('')}-${hexadecimal.slice(12, 16).join('')}-${hexadecimal.slice(16, 20).join('')}-${hexadecimal.slice(20).join('')}`;
}
