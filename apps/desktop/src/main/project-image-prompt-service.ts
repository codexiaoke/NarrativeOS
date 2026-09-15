import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  directorGetWorkspaceRequestSchema,
  directorGetWorkspaceResponseSchema,
  PROTOCOL_VERSION,
  type DirectorWorkspace,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectProductionDesignToolService } from './project-production-design-tool-service';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import {
  ProjectMediaGenerationToolService,
  assertEnglishExecutionPrompt,
} from './project-media-generation-tool-service';
import {
  creationFingerprint,
  type InternalCreationTask,
  type InternalCreationTaskService,
} from './internal-creation-task';
import { ProjectAgentToolError } from './project-agent-query-service';

export const prepareImagePromptSchema = z
  .object({
    target: z.enum(['scene', 'prop', 'frame']),
    episodeNumber: z.number().int().min(1).optional(),
    sceneNumber: z.number().int().min(1).optional(),
    prop: z.string().trim().min(1).max(200).optional().describe('正式道具名称，仅道具图需要。'),
    shotCode: z.string().trim().min(1).max(120).optional(),
    frame: z.enum(['start', 'end']).optional(),
    preset: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('现有 ComfyUI 图片预设名称；唯一兼容预设可省略。'),
    regenerate: z.boolean().default(false),
  })
  .strict();
type Input = z.infer<typeof prepareImagePromptSchema>;
export const generateShotFramesSchema = z
  .object({
    episodeNumber: z.number().int().min(1),
    sceneNumber: z.number().int().min(1),
    shotCode: z.string().trim().min(1).max(120),
    frames: z.enum(['both', 'start', 'end']).default('both'),
    preset: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('通常省略；仅用户明确选择现有图片方案时传预设名称。'),
    characterReferenceChoice: z
      .enum(['current', 'latest'])
      .optional()
      .describe('默认使用已采用的人物图；仅用户明确说使用最新人物图时传 latest。'),
    regenerate: z.boolean().default(false),
  })
  .strict();
type GenerateShotFramesInput = z.infer<typeof generateShotFramesSchema>;
type Media = Awaited<ReturnType<ProjectMediaGenerationToolService['getWorkspace']>>;
type Production = Awaited<ReturnType<ProjectProductionDesignToolService['getContext']>>;
type Series = Awaited<ReturnType<ProjectCreativeDocumentToolService['readSeriesContext']>>;

/** Text preparation is durable and source-bound; it never queues or adopts media. */
export class ProjectImagePromptService {
  constructor(
    private readonly runner: InternalCreationTaskService,
    private readonly root: string,
    private readonly sources: {
      media(projectId: string): Promise<Media>;
      production(task: InternalCreationTask): Promise<Production>;
      series(task: InternalCreationTask): Promise<Series>;
      director(projectId: string): Promise<DirectorWorkspace>;
    },
  ) {}

  private async load(
    task: InternalCreationTask,
    input: Input,
    options: { readonly preferImageReference?: boolean } = {},
  ) {
    if (
      (input.target !== 'prop' && (!input.episodeNumber || !input.sceneNumber)) ||
      (input.target === 'prop' && !input.prop) ||
      (input.target === 'frame' && (!input.shotCode || !input.frame))
    )
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        '场景图需集号和场号，道具图需名称，首尾帧还需镜头编号和 start/end。未调用模型。',
      );
    const media = await this.sources.media(task.projectId);
    const targetType = input.target === 'frame' ? 'storyboard_panel' : input.target;
    const presets = media.presets.filter(
      (p) =>
        p.mediaKind === 'image' &&
        p.current.supportedTargetTypes.includes(targetType) &&
        p.promptCapabilities.inputSlots.some(
          (s) => s.slotId === 'positive_prompt' && s.valueType === 'text',
        ) &&
        (!input.preset || [p.name, p.id, p.current.versionId].includes(input.preset)),
    );
    const referencePresets = options.preferImageReference
      ? presets.filter((preset) =>
          preset.promptCapabilities.inputSlots.some((slot) => slot.valueType === 'artifact'),
        )
      : [];
    const choices = referencePresets.length > 0 ? referencePresets : presets;
    if (choices.length !== 1)
      throw new ProjectAgentToolError(
        'PRESET_REQUIRED',
        choices.length
          ? `请指定一个兼容的现有图片预设：${choices.map((p) => p.name).join('、')}。未调用模型。`
          : '没有与目标匹配的已发布 ComfyUI 图片预设，请先配置现有工作流。未调用模型。',
      );
    const preset = choices[0]!;
    let targetId: string;
    let label: string;
    let facts: unknown;
    let generationContext: Record<string, unknown>;
    if (input.target === 'frame') {
      const workspace = await this.sources.director(task.projectId);
      const matches = workspace.scenes
        .flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
        .filter(
          ({ scene, shot }) =>
            scene.directing.scene.episodeNumber === input.episodeNumber &&
            scene.directing.scene.sceneNumber === input.sceneNumber &&
            shot.item.productionCode === input.shotCode,
        );
      if (matches.length !== 1)
        throw new ProjectAgentToolError(
          'NOT_FOUND',
          '未唯一找到正式镜头，请核对集号、场号和镜头编号。',
        );
      const { scene, shot } = matches[0]!;
      const frame = input.frame === 'start' ? shot.start : shot.end;
      const unit = shot.units.find(
        (u) =>
          u.kind === 'panel_image' && frame && u.panelVersionIds.includes(frame.panelVersionId),
      );
      const issues = [
        ...scene.issues,
        ...shot.issues.filter((issue) => issue !== '需要当前首帧和尾帧的真实图片。'),
        ...(!frame ? ['缺少指定首帧或尾帧的正式画面定义。'] : []),
        ...(!scene.generationHandoffVersionId ? ['正式生成规格缺失或来源已过期。'] : []),
        ...(!unit?.textSpecification ? ['缺少本帧当前有效的图片文字规格。'] : []),
      ];
      if (!frame || !unit?.textSpecification || issues.length)
        throw new ProjectAgentToolError(
          'DEPENDENCY_ERROR',
          `正式镜头图片提示词准备未开始：${[...new Set(issues)].join(' ')}未调用模型。首次准备不要求已有图片或用户确认。`,
        );
      targetId = frame.panelVersionId;
      label = `${input.shotCode} ${input.frame === 'start' ? '首帧' : '尾帧'}`;
      facts = {
        directing: scene.directing,
        plan: shot.plan,
        frame,
        specification: unit.textSpecification,
      };
      generationContext = {
        scriptSceneId: scene.directing.scene.scriptSceneId,
        generationHandoffVersionId: scene.generationHandoffVersionId,
        unitId: unit.unitId,
        panelVersionId: targetId,
      };
    } else {
      const [production, series] = await Promise.all([
        this.sources.production(task),
        this.sources.series(task),
      ]);
      const document = production.document;
      if (!document)
        throw new ProjectAgentToolError(
          'DEPENDENCY_ERROR',
          '请先建立正式地点或道具制作设计。未调用模型。',
        );
      generationContext = { productionDesignVersionId: document.current.versionId };
      if (input.target === 'prop') {
        const matches = document.current.content.props.filter(
          (p) => p.propName === input.prop || p.propKey === input.prop,
        );
        if (matches.length !== 1)
          throw new ProjectAgentToolError(
            'NOT_FOUND',
            '未唯一匹配正式道具名称；请先建立或核对道具设计。',
          );
        const prop = matches[0]!;
        targetId = prop.propKey;
        label = prop.propName;
        facts = { project: series.project, prop };
      } else {
        const scene = production.scenes.find(
          (s) => s.episodeNumber === input.episodeNumber && s.sceneNumber === input.sceneNumber,
        );
        if (!scene || scene.stateFreshness !== 'current')
          throw new ProjectAgentToolError(
            'DEPENDENCY_ERROR',
            '本场制作状态缺失或已过期，请先复核正式场景设计。未调用模型。',
          );
        const state = document.current.content.sceneStates.find(
          (s) => s.episodeNumber === input.episodeNumber && s.sceneKey === scene.sceneKey,
        );
        const location = document.current.content.locations.find(
          (l) => l.locationKey === state?.locationKey,
        );
        if (!state || !location)
          throw new ProjectAgentToolError('DEPENDENCY_ERROR', '缺少正式地点布局或本场状态。');
        targetId = scene.sceneKey;
        label = scene.heading;
        facts = {
          project: series.project,
          location,
          lighting: state.lighting,
          weather: state.weather,
          setDressingChanges: state.setDressingChanges,
          unresolvedFacts: state.unresolvedFacts,
        };
        generationContext = {
          ...generationContext,
          sourceVersionId: state.sourceVersionId,
          sourceSceneFingerprint: state.sourceSceneFingerprint,
        };
      }
    }
    const workflow = {
      presetVersionId: preset.current.versionId,
      workflowProfileVersionId: preset.current.workflowProfileVersionId,
      name: preset.promptCapabilities.workflowName,
      models: preset.promptCapabilities.modelDependencies,
      limitations: preset.promptCapabilities.knownLimitations,
      slots: preset.promptCapabilities.inputSlots,
      parameters: preset.current.defaultParameters,
    };
    const context = { target: input.target, targetId, label, facts, workflow };
    return {
      context,
      preset,
      targetType,
      targetId,
      label,
      generationContext,
      // The handoff, panel and workflow version IDs are the formal concurrency boundary.
      // Director workspace receipts can contain live task/media status, which must not make
      // an unchanged frame look stale while its prompt is being compiled.
      sourceKey: creationFingerprint({
        targetType,
        targetId,
        generationContext,
        presetVersionId: preset.current.versionId,
        workflowProfileVersionId: preset.current.workflowProfileVersionId,
      }),
    };
  }

  private async prepareDetailed(
    task: InternalCreationTask,
    input: Input,
    options: { readonly preferImageReference?: boolean } = {},
  ) {
    const loaded = await this.load(task, input, options);
    const hasNegative = loaded.preset.promptCapabilities.inputSlots.some(
      (s) => s.slotId === 'negative_prompt' && s.valueType === 'text',
    );
    return this.runner.run(task, {
      kind: 'media_generation.prepare_image_prompt',
      scope: {
        target: loaded.targetType,
        targetId: loaded.targetId,
        preset: loaded.preset.current.versionId,
      },
      context: loaded.context,
      sourceKey: loaded.sourceKey,
      readSourceKey: async () => (await this.load(task, input, options)).sourceKey,
      schema: z
        .object({
          positive: z.string().trim().min(1).max(8000),
          negative: hasNegative ? z.string().trim().max(2000) : z.literal(''),
        })
        .strict(),
      systemPrompt:
        '你是图片执行提示词编译器。依据用户原话、正式 facts 和已选工作流能力，提交英文 positive/negative。场景图展示固定地点布局、天气、光线和布景，不自行加入人物动作；道具图保留正式形状、材质、标识与比例，不新增来历；首尾帧严格呈现指定帧的静态状态，复用 specification.prompts.image，不把多个时刻或整场剧情画成拼图。不改写人物身份、剧情、台词、道具状态或机位。只做适合已选模型的简洁英文执行表达；实物上的中文原字可放在英文双引号内保留。无负向端口时 negative 为空。没有发送图片像素，不声称看过或已绑定参考图片。不要把未确定事项编成事实。',
      validate: (output) => {
        assertEnglishExecutionPrompt(output.positive, '正向提示词');
        assertEnglishExecutionPrompt(output.negative, '负向提示词');
      },
      canReuse: async (receipt) => {
        if (
          typeof receipt.preparationId !== 'string' ||
          !z.uuid().safeParse(receipt.preparationId).success
        )
          return false;
        try {
          const saved = JSON.parse(
            await readFile(
              join(this.root, task.projectId, `${receipt.preparationId}.json`),
              'utf8',
            ),
          );
          return (
            saved.sourceKey === loaded.sourceKey &&
            creationFingerprint(saved.preview) === creationFingerprint(receipt.preview)
          );
        } catch {
          return false;
        }
      },
      save: async (output, runId) => {
        const preparation = {
          preparationId: runId,
          projectId: task.projectId,
          sourceKey: loaded.sourceKey,
          targetType: loaded.targetType,
          targetId: loaded.targetId,
          label: loaded.label,
          presetVersionId: loaded.preset.current.versionId,
          workflowProfileVersionId: loaded.preset.current.workflowProfileVersionId,
          generationContext: loaded.generationContext,
          source: loaded.context,
          preview: output,
          parameters: loaded.preset.current.defaultParameters,
        };
        const directory = join(this.root, task.projectId);
        await mkdir(directory, { recursive: true });
        const temporary = join(directory, `${runId}.${randomUUID()}.tmp`);
        await writeFile(temporary, JSON.stringify(preparation));
        await rename(temporary, join(directory, `${runId}.json`));
        return {
          status: 'prepared',
          preparationId: runId,
          target: loaded.label,
          preview: output,
          preset: loaded.preset.name,
          mediaGenerated: false,
          referencesBound: false,
          execution: {
            context: loaded.generationContext,
            negativePrompt: output.negative,
            parameters: loaded.preset.current.defaultParameters,
            positivePrompt: output.positive,
            presetVersionId: loaded.preset.current.versionId,
            targetId: loaded.targetId,
            targetType: loaded.targetType,
          },
          message: '图片提示词准备结果已保存；尚未绑定或上传参考图、提交图片任务或采用素材。',
        };
      },
    });
  }

  async prepare(task: InternalCreationTask, input: Input) {
    const { execution: _execution, ...receipt } = await this.prepareDetailed(task, input);
    return receipt;
  }

  /** Compile and submit requested storyboard frames in order; never adopts candidates or queues video. */
  async generateShotFrames(
    task: InternalCreationTask,
    input: GenerateShotFramesInput,
    mediaGeneration: ProjectMediaGenerationToolService,
  ) {
    const frames =
      input.frames === 'both' ? (['start', 'end'] as const) : ([input.frames] as const);
    const jobs = [];
    for (const frame of frames) {
      const prepared = await this.prepareDetailed(
        task,
        prepareImagePromptSchema.parse({
          target: 'frame',
          episodeNumber: input.episodeNumber,
          sceneNumber: input.sceneNumber,
          shotCode: input.shotCode,
          frame,
          preset: input.preset,
          regenerate: input.regenerate,
        }),
        { preferImageReference: true },
      );
      const execution = z
        .object({
          context: z.record(z.string(), z.json()),
          negativePrompt: z.string(),
          parameters: z.record(z.string(), z.json()),
          positivePrompt: z.string().min(1),
          presetVersionId: z.uuid(),
          targetId: z.string().min(1),
          targetType: z.literal('storyboard_panel'),
        })
        .parse(prepared.execution);
      const result = await mediaGeneration.createJob({
        ...execution,
        ...(input.characterReferenceChoice
          ? { characterReferenceChoice: input.characterReferenceChoice }
          : {}),
        requestKey: `frame.${creationFingerprint({ task: task.parentTaskId, target: execution.targetId }).slice(0, 48)}`,
        role: frame === 'start' ? '首帧' : '尾帧',
      });
      jobs.push({
        frame,
        jobId: result.job.id,
        status: result.job.status,
        targetId: result.job.targetId,
      });
    }
    return {
      contractVersion: 1,
      status: 'submitted',
      shotCode: input.shotCode,
      jobs,
      mediaGenerated: true,
      videoGenerated: false,
      candidatesAdopted: false,
      message: `已按顺序提交${jobs.map((job) => (job.frame === 'start' ? '首帧' : '尾帧')).join('和')}图片任务；候选完成后供用户查看选择，未生成视频、未自动采用。`,
    };
  }
}

export function createProjectImagePromptService(
  kernel: KernelClient,
  runner: InternalCreationTaskService,
  root: string,
) {
  return new ProjectImagePromptService(runner, root, {
    media: (projectId) =>
      new ProjectMediaGenerationToolService(kernel, projectId, undefined).getWorkspace({
        waitSeconds: 0,
      }),
    production: (task) =>
      new ProjectProductionDesignToolService(kernel, task.projectId, task.selection).getContext(),
    series: (task) =>
      new ProjectCreativeDocumentToolService(
        kernel,
        task.projectId,
        task.selection,
      ).readSeriesContext(),
    director: async (projectId) => {
      const response = directorGetWorkspaceResponseSchema.parse(
        await kernel.request(
          directorGetWorkspaceRequestSchema.parse({
            operation: 'director.getWorkspace',
            protocolVersion: PROTOCOL_VERSION,
            requestId: randomUUID(),
            payload: { projectId },
          }),
        ),
      );
      if (!response.ok)
        throw new ProjectAgentToolError(response.error.code, response.error.message);
      return response.result;
    },
  });
}
