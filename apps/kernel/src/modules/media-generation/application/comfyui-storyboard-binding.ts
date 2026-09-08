import { z } from 'zod';
import type {
  MediaGenerationCreateJobRequest,
  MediaGenerationAdoptCandidateRequest,
} from '@narrativeos/contracts';
import type { MediaGenerationService } from './media-generation-service';
import { MediaGenerationError } from '../domain/media-generation-error';
import type { SceneMediaGenerationHandoffService } from '../../production/media-generation/application/scene-media-generation-handoff-service';
import type { StoryboardPanelsService } from '../../production/storyboard/application/storyboard-panels-service';

const sourceSchema = z.object({ scriptSceneId: z.uuid(), generationHandoffVersionId: z.uuid() });
const bindingSchema = sourceSchema.extend({
  unitId: z.uuid(),
  expectedCurrentPanelVersionId: z.uuid(),
  expectedCurrentTimingPlanVersionId: z.uuid(),
});

/** Keeps ComfyUI candidates separate from formal panels until explicit adoption. */
export class ComfyUiStoryboardBinding {
  constructor(
    private readonly media: Pick<
      MediaGenerationService,
      'getWorkspace' | 'createJob' | 'adoptCandidate'
    >,
    private readonly handoffs: Pick<SceneMediaGenerationHandoffService, 'getWorkspace'>,
    private readonly panels: Pick<StoryboardPanelsService, 'bindGeneratedPanelArtifact'>,
  ) {}

  async createJob(input: MediaGenerationCreateJobRequest['payload']) {
    if (input.targetType !== 'storyboard_panel') return this.media.createJob(input);
    const source = sourceSchema.safeParse(input.contextSnapshot);
    if (!source.success)
      throw new MediaGenerationError(
        'VALIDATION_ERROR',
        '分镜生成需要当前场景与生成规格版本。请读取 generation.read_scene_specifications，将对应条目的 generationContext 原样传入 create_job 的 context，并使用该条目的 targetId；不要只在提示词中描述镜头。',
      );
    const workspace = await this.handoffs.getWorkspace({
      projectId: input.projectId,
      scriptSceneId: source.data.scriptSceneId,
    });
    const handoff = workspace.currentHandoff;
    const unit = handoff?.units.find(
      (u) => u.kind === 'panel_image' && u.panelVersionIds.includes(input.targetId),
    );
    if (
      workspace.state !== 'ready' ||
      handoff?.generationHandoffVersionId !== source.data.generationHandoffVersionId ||
      !unit ||
      !handoff.upstream.timingPlanVersionId
    )
      throw new MediaGenerationError(
        'CONFLICT',
        '分镜或生成规格已改变，请重新读取并确认当前镜头。',
      );
    return this.media.createJob({
      ...input,
      contextSnapshot: {
        ...input.contextSnapshot,
        storyboardBinding: {
          ...source.data,
          unitId: unit.unitId,
          expectedCurrentPanelVersionId: input.targetId,
          expectedCurrentTimingPlanVersionId: handoff.upstream.timingPlanVersionId,
        },
      },
    });
  }

  async adoptCandidate(input: MediaGenerationAdoptCandidateRequest['payload']) {
    const workspace = await this.media.getWorkspace(input.projectId);
    const job = workspace.jobs.find((j) => j.candidates.some((c) => c.id === input.candidateId));
    const candidate = job?.candidates.find((c) => c.id === input.candidateId);
    if (!job || !candidate) throw new MediaGenerationError('NOT_FOUND', '生成候选不存在。');
    if (
      job.targetId !== input.targetId ||
      job.targetType !== input.targetType ||
      job.role !== input.role
    )
      throw new MediaGenerationError('CONFLICT', '候选只能采用到生成时指定的创作对象。');
    if (input.assetId !== null) {
      const asset = workspace.assets.find((item) => item.id === input.assetId);
      if (!asset) throw new MediaGenerationError('NOT_FOUND', '正式素材不存在。');
      if (asset.mediaKind !== candidate.mediaKind)
        throw new MediaGenerationError('CONFLICT', '候选与正式素材媒体类型不同。');
    }
    if (job.targetType === 'storyboard_panel') {
      if (candidate.mediaKind !== 'image')
        throw new MediaGenerationError('VALIDATION_ERROR', '分镜画面只能采用图片候选。');
      if (!input.isPrimary)
        throw new MediaGenerationError('VALIDATION_ERROR', '分镜采用需要明确设为当前画面。');
      if (candidate.status !== 'pending')
        throw new MediaGenerationError('CONFLICT', '这个候选结果已经处理。');
      const binding = bindingSchema.safeParse(job.contextSnapshot.storyboardBinding);
      if (!binding.success)
        throw new MediaGenerationError(
          'CONFLICT',
          '旧任务未记录完整分镜版本，不能自动绑定；请基于当前分镜重新生成。',
        );
      // The panel command validates current sequence/panel/timing and supports replay by candidate ID.
      // If asset persistence fails after this step, retrying adoption resumes the same binding.
      await this.panels.bindGeneratedPanelArtifact({
        ...binding.data,
        projectId: input.projectId,
        artifactId: candidate.artifactId,
        expectedArtifactSha256: candidate.sha256,
        generationRunId: null,
        idempotencyKey: candidate.id,
      });
    }
    return this.media.adoptCandidate(input);
  }
}
