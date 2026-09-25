import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  directorConfirmationSchema,
  directorVideoPromptSchema,
  type DirectorSaveVideoPromptInput,
  directorWorkspaceSchema,
  comfyUiImageBindings,
  isComfyUiImageSlot,
  type DirectorWorkspace,
  type DirectorShot,
  type DirectorConfirmShotInput,
  type DirectorConfirmation,
  type ComfyUiWorkflowValues,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import type { ProjectScopeResolver } from '../../creative-document/application/ports';
import { canonicalJson } from '../../creative-document';
import type { DirectingPlansService } from '../../production/directing/application/directing-plans-service';
import type { ShotContractsService } from '../../production/storyboard/application/shot-contracts-service';
import type { StoryboardPanelsService } from '../../production/storyboard/application/storyboard-panels-service';
import type { SceneMediaGenerationHandoffService } from '../../production/media-generation/application/scene-media-generation-handoff-service';
import { MediaGenerationError } from '../domain/media-generation-error';

const digest = (value: unknown) =>
  createHash('sha256')
    .update(canonicalJson(z.json().parse(value)))
    .digest('hex');
function conflict(message: string): never {
  throw new MediaGenerationError('CONFLICT', message);
}

/** Reads current formal heads. Confirmation never adopts a frame or generates media. */
export class DirectorWorkbenchService {
  constructor(
    private readonly options: {
      projectScopes: ProjectScopeResolver;
      directing: Pick<DirectingPlansService, 'getWorkspace'>;
      shots: Pick<ShotContractsService, 'getWorkspace'>;
      panels: Pick<StoryboardPanelsService, 'getWorkspace'>;
      handoffs: Pick<SceneMediaGenerationHandoffService, 'getWorkspace'>;
    },
  ) {}

  async getWorkspace(projectId: string): Promise<DirectorWorkspace> {
    const db = await this.open(projectId);
    try {
      const before = this.stamp(db);
      const [directing, shotIndex] = await Promise.all([
        this.options.directing.getWorkspace({ projectId, scriptSceneId: null }),
        this.options.shots.getWorkspace({ projectId, scriptSceneId: null }),
      ]);
      const designedScenes =
        shotIndex.currentSequences === undefined
          ? null
          : new Set(
              shotIndex.currentSequences.map((sequence) => sequence.scriptSceneRef.scriptSceneId),
            );
      const scenes: DirectorWorkspace['scenes'] = [];
      // Bound simultaneous domain queries; a failed scene must not look empty or ready.
      for (let offset = 0; offset < directing.scenes.length; offset += 4) {
        const batch = await Promise.all(
          directing.scenes.slice(offset, offset + 4).map(async (scene) => {
            // No current sequence means no frame pair or video handoff can be ready.
            // Keep the formal scene visible without recursively resolving nonexistent downstream work.
            if (designedScenes && !designedScenes.has(scene.scene.scriptSceneId))
              return {
                directing: scene,
                shots: [],
                issues: ['本场尚未设计镜头。'],
                generationHandoffVersionId: null,
              };
            const input = { projectId, scriptSceneId: scene.scene.scriptSceneId };
            const [shots, panels, handoffs] = await Promise.all([
              this.options.shots.getWorkspace(input),
              this.options.panels.getWorkspace(input),
              this.options.handoffs.getWorkspace(input),
            ]);
            const sequence = shots.currentSequence;
            const timing = panels.currentTimingPlan;
            const currentPanels = new Map(panels.panelVersions.map((p) => [p.panelVersionId, p]));
            const plans = new Map(shots.planVersions.map((p) => [p.shotPlanVersionId, p]));
            const rows: DirectorShot[] = (sequence?.items ?? []).map((item) => {
              const plan = plans.get(item.shotPlanVersionId);
              if (!plan) conflict('镜头设计版本缺失，请刷新本场。');
              const issues: string[] = [];
              if (shots.state !== 'ready' || scene.freshness.freshness !== 'fresh')
                issues.push('镜头或上游设计需要检查更新。');
              if (
                panels.state !== 'ready' ||
                timing?.shotSequenceVersionId !== sequence?.shotSequenceVersionId
              )
                issues.push('分镜画面与当前镜头顺序尚未同步。');
              const timingItem = timing?.items.find(
                (t) =>
                  t.sequenceItemId === item.sequenceItemId &&
                  t.shotPlanVersionId === plan.shotPlanVersionId,
              );
              const linked = (timingItem?.panelVersionIds ?? []).flatMap(
                (id) => currentPanels.get(id) ?? [],
              );
              const starts = linked.filter(
                (p) => p.kind === 'start' && p.shotPlanVersionId === plan.shotPlanVersionId,
              );
              const ends = linked.filter(
                (p) => p.kind === 'end' && p.shotPlanVersionId === plan.shotPlanVersionId,
              );
              const start = starts.length === 1 ? starts[0]! : null;
              const end = ends.length === 1 ? ends[0]! : null;
              const units =
                handoffs.state === 'ready'
                  ? (handoffs.currentHandoff?.units.filter(
                      (u) =>
                        u.shotPlanVersionId === plan.shotPlanVersionId &&
                        u.sequenceItemId === item.sequenceItemId,
                    ) ?? [])
                  : [];
              const videoUnit = units.find((unit) => unit.kind === 'shot_video');
              const references = videoUnit?.textSpecification?.referenceSlots ?? [];
              const requiredReferences = references.filter((reference) => reference.required);
              const referenceArtifacts = references.flatMap((reference) =>
                reference.artifact ? [reference.artifact] : [],
              );
              const referencesReady =
                requiredReferences.every(
                  (reference) =>
                    reference.artifact !== null &&
                    this.artifactValid(
                      db,
                      reference.artifact.artifactId,
                      reference.artifact.sha256,
                    ),
                ) && referenceArtifacts.length >= 2;
              if (!referencesReady) issues.push('需要至少两张当前人物、场景或道具的真实参考图。');
              const baseSchemeHash = referencesReady
                ? digest({
                    plan: plan.contentHash,
                    duration: item.targetDurationFrames,
                    references: references.map((reference) => ({
                      role: reference.role,
                      sourceVersionId: reference.sourceVersionId,
                      artifact: reference.artifact,
                    })),
                    specification: videoUnit?.textSpecification ?? null,
                  })
                : null;
              const promptRow = db
                .prepare(
                  'SELECT snapshot_json FROM director_video_prompts WHERE project_id = ? AND shot_id = ? AND base_scheme_hash = ?',
                )
                .get(projectId, plan.shotId, baseSchemeHash) as
                { snapshot_json: string } | undefined;
              const videoPrompt = promptRow
                ? directorVideoPromptSchema.parse(JSON.parse(promptRow.snapshot_json))
                : null;
              const schemeHash = baseSchemeHash
                ? digest({
                    baseSchemeHash,
                    prompt: videoPrompt
                      ? {
                          positive: videoPrompt.positive,
                          negative: videoPrompt.negative,
                          ...(videoPrompt.preparedFor
                            ? { preparedFor: videoPrompt.preparedFor }
                            : {}),
                        }
                      : null,
                  })
                : null;
              const receiptRow = db
                .prepare(
                  'SELECT snapshot_json FROM director_shot_confirmations WHERE project_id = ? AND shot_id = ? ORDER BY (scheme_hash = ?) DESC, confirmed_at DESC, rowid DESC LIMIT 1',
                )
                .get(projectId, plan.shotId, schemeHash) as { snapshot_json: string } | undefined;
              const confirmation = receiptRow
                ? directorConfirmationSchema.parse(JSON.parse(receiptRow.snapshot_json))
                : null;
              return {
                plan,
                item,
                start,
                end,
                units,
                baseSchemeHash,
                videoPrompt,
                schemeHash,
                confirmation,
                confirmationValid:
                  schemeHash !== null &&
                  confirmation?.schemeHash === schemeHash &&
                  issues.length === 0,
                issues,
              };
            });
            return {
              directing: scene,
              shots: rows,
              issues: [...shots.freshness.issues.map((i) => i.message), ...panels.issues],
              generationHandoffVersionId:
                handoffs.state === 'ready'
                  ? (handoffs.currentHandoff?.generationHandoffVersionId ?? null)
                  : null,
            };
          }),
        );
        scenes.push(...batch);
      }
      if (before !== this.stamp(db)) conflict('制作内容刚刚更新，请刷新后再检查参考素材。');
      return directorWorkspaceSchema.parse({ projectId, scenes });
    } finally {
      db.close();
    }
  }

  async confirm(input: DirectorConfirmShotInput): Promise<DirectorConfirmation> {
    const db = await this.open(input.projectId);
    try {
      const before = this.stamp(db);
      const workspace = await this.getWorkspace(input.projectId);
      const shot = workspace.scenes
        .flatMap((s) => s.shots)
        .find((s) => s.plan.shotId === input.shotId && s.schemeHash === input.expectedSchemeHash);
      if (!shot || shot.schemeHash !== input.expectedSchemeHash || shot.issues.length)
        conflict('参考素材或镜头方案已变化／尚未就绪，请查看当前方案后确认。');
      return db
        .transaction(() => {
          if (before !== this.stamp(db)) conflict('方案在确认期间发生变化，请重新查看。');
          const row = db
            .prepare(
              'SELECT snapshot_json FROM director_shot_confirmations WHERE project_id = ? AND shot_id = ? AND scheme_hash = ?',
            )
            .get(input.projectId, input.shotId, input.expectedSchemeHash) as
            { snapshot_json: string } | undefined;
          if (row) return directorConfirmationSchema.parse(JSON.parse(row.snapshot_json));
          const receipt = directorConfirmationSchema.parse({
            id: randomUUID(),
            projectId: input.projectId,
            shotId: input.shotId,
            shotPlanVersionId: shot.plan.shotPlanVersionId,
            schemeHash: input.expectedSchemeHash,
            confirmedAt: new Date().toISOString(),
            source: input.source,
            evidence: input.evidence,
          });
          db.prepare('INSERT INTO director_shot_confirmations VALUES (?, ?, ?, ?, ?, ?)').run(
            receipt.id,
            receipt.projectId,
            receipt.shotId,
            receipt.schemeHash,
            JSON.stringify(receipt),
            receipt.confirmedAt,
          );
          return receipt;
        })
        .immediate();
    } finally {
      db.close();
    }
  }

  async saveVideoPrompt(input: DirectorSaveVideoPromptInput) {
    if (/[\u3400-\u9fff]/u.test(input.positive + input.negative))
      conflict('执行提示词请使用英文；中文导演意图保留在镜头方案中。');
    const db = await this.open(input.projectId);
    try {
      const before = this.stamp(db);
      const workspace = await this.getWorkspace(input.projectId);
      const shot = workspace.scenes
        .flatMap((s) => s.shots)
        .find(
          (s) =>
            s.plan.shotId === input.shotId && s.baseSchemeHash === input.expectedBaseSchemeHash,
        );
      if (!shot || shot.issues.length)
        conflict('当前参考素材与镜头方案尚未就绪或已经变化，请重新读取。');
      const previousRow = db
        .prepare(
          'SELECT snapshot_json FROM director_video_prompts WHERE project_id = ? AND shot_id = ? AND base_scheme_hash = ?',
        )
        .get(input.projectId, input.shotId, input.expectedBaseSchemeHash) as
        { snapshot_json: string } | undefined;
      const previous = previousRow
        ? directorVideoPromptSchema.parse(JSON.parse(previousRow.snapshot_json))
        : null;
      if (
        previous?.positive === input.positive &&
        previous.negative === input.negative &&
        JSON.stringify(previous.preparedFor) === JSON.stringify(input.preparedFor)
      )
        return previous;
      if (
        input.expectedPromptHash !== undefined &&
        input.expectedPromptHash !==
          (previous ? createHash('sha256').update(JSON.stringify(previous)).digest('hex') : null)
      )
        conflict('视频提示词在编写期间已被修改，请重新读取；不会覆盖新版本。');
      const result = directorVideoPromptSchema.parse({
        positive: input.positive,
        negative: input.negative,
        baseSchemeHash: input.expectedBaseSchemeHash,
        updatedAt: new Date().toISOString(),
        ...(input.preparedFor ? { preparedFor: input.preparedFor } : {}),
      });
      db.transaction(() => {
        if (before !== this.stamp(db)) conflict('镜头方案刚刚更新，请重新读取。');
        db.prepare(
          'INSERT INTO director_video_prompt_versions(project_id,shot_id,base_scheme_hash,snapshot_json,created_at) VALUES (?, ?, ?, ?, ?)',
        ).run(
          input.projectId,
          input.shotId,
          input.expectedBaseSchemeHash,
          JSON.stringify(result),
          result.updatedAt,
        );
        db.prepare(
          'INSERT INTO director_video_prompts VALUES (?, ?, ?, ?) ON CONFLICT(project_id, shot_id, base_scheme_hash) DO UPDATE SET snapshot_json = excluded.snapshot_json',
        ).run(input.projectId, input.shotId, input.expectedBaseSchemeHash, JSON.stringify(result));
      }).immediate();
      return result;
    } finally {
      db.close();
    }
  }

  async assertVideo(
    projectId: string,
    manifest: Pick<WorkflowManifest, 'inputSlots'>,
    input: ComfyUiWorkflowValues & { targetId?: string; targetType?: string },
    workflowProfileVersionId?: string,
  ): Promise<void> {
    const snapshot = input.contextSnapshot?.directorConfirmation as
      { shotId?: string; schemeHash?: string; id?: string } | undefined;
    if (!snapshot?.shotId) conflict('生成视频前，请用户确认本镜参考素材与动作方案。');
    const workspace = await this.getWorkspace(projectId);
    const scene = workspace.scenes.find((s) =>
      s.shots.some(
        (shot) => shot.plan.shotId === snapshot.shotId && shot.schemeHash === snapshot.schemeHash,
      ),
    );
    const shot = scene?.shots.find(
      (s) => s.plan.shotId === snapshot.shotId && s.schemeHash === snapshot.schemeHash,
    );
    if (
      !shot?.confirmationValid ||
      snapshot.id !== shot.confirmation?.id ||
      snapshot.schemeHash !== shot.schemeHash
    )
      conflict('本镜尚未确认，或确认已失效；请查看当前参考素材后重新确认。');
    if (input.targetType !== 'scene' || input.targetId !== scene!.directing.scene.scriptSceneId)
      conflict('视频必须提交到确认方案所属的场景。');
    const unit = shot.units.find((u) => u.kind === 'shot_video');
    if (!unit?.textSpecification) conflict('请先更新本场生成规格，核对视频动作提示词。');
    const prompts = shot.videoPrompt;
    if (!prompts) conflict('本镜尚未准备可执行视频提示词，请让 Agent 准备并展示后确认新版方案。');
    if (
      prompts.preparedFor &&
      prompts.preparedFor.workflowProfileVersionId !== workflowProfileVersionId
    )
      conflict('当前视频提示词属于另一版工作流，请重新准备并确认方案。');
    if (
      input.effectivePositivePrompt !== prompts.positive ||
      input.effectiveNegativePrompt !== prompts.negative
    )
      conflict('视频提示词与当前正式镜头方案不一致，请使用当前生成规格。');
    if (
      input.parametersSnapshot.durationFrames !== shot.item.targetDurationFrames ||
      input.parametersSnapshot.frameRate !== unit.frameRate.numerator / unit.frameRate.denominator
    )
      conflict('视频时长或帧率必须与确认方案一致。');
    const hasControl = (slotId: 'duration_frames' | 'duration_seconds' | 'frame_rate') =>
      manifest.inputSlots.some(
        (slot) =>
          slot.slotId === slotId && (slot.valueType === 'number' || slot.valueType === 'integer'),
      );
    if (
      (!hasControl('duration_frames') && !hasControl('duration_seconds')) ||
      !hasControl('frame_rate')
    )
      conflict('当前视频流程无法按本镜确认的时长和帧率执行，请选择有对应控制输入的工作流。');
    if (
      hasControl('duration_seconds') &&
      input.parametersSnapshot.durationSeconds !==
        shot.item.targetDurationFrames / (unit.frameRate.numerator / unit.frameRate.denominator)
    )
      conflict('视频生成秒数必须与当前镜头计划时长对应。');
    const referenceArtifacts = (unit.textSpecification.referenceSlots ?? []).flatMap((reference) =>
      reference.artifact ? [reference.artifact] : [],
    );
    if (
      (shot.plan.spatialAnchorIds?.length ?? 0) > 0 &&
      unit.textSpecification.referenceSlots.some((reference) => reference.role === 'object') &&
      !unit.textSpecification.referenceSlots.some(
        (reference) => reference.role === 'environment' && reference.artifact !== null,
      )
    )
      conflict('本镜有道具与空间位置关系，需先加入已确认的场景参考图。');
    const bindings = comfyUiImageBindings(input);
    const imageSlots = manifest.inputSlots.filter(isComfyUiImageSlot);
    if (referenceArtifacts.length < 2 || bindings.length < 2 || imageSlots.length < 2)
      conflict('当前视频方案需要至少两张正式参考图，并绑定到多图工作流。');
    if (referenceArtifacts.length !== bindings.length || bindings.length !== imageSlots.length)
      conflict('已确认参考图必须与工作流有效图片口一一对应，不能重复填充或遗漏。');
    if (
      new Set(imageSlots.map((slot) => `${slot.nodeId}:${slot.inputName}`)).size < 2 ||
      new Set(bindings.map((binding) => `${binding.nodeId}:${binding.inputName}`)).size < 2
    )
      conflict('多张参考图必须绑定到云端工作流的独立输入端口。');
    if (
      referenceArtifacts.some(
        (artifact) =>
          !bindings.some(
            (binding) =>
              binding.artifactId === artifact.artifactId &&
              binding.expectedSha256 === artifact.sha256,
          ),
      ) ||
      bindings.some(
        (binding) =>
          !referenceArtifacts.some(
            (artifact) =>
              binding.artifactId === artifact.artifactId &&
              binding.expectedSha256 === artifact.sha256,
          ),
      )
    )
      conflict('视频必须实际绑定用户确认的当前人物、场景与道具参考图。');
  }

  private artifactValid(db: Database.Database, artifactId: string, sha256: string) {
    return !!db
      .prepare(
        "SELECT 1 FROM artifacts WHERE artifact_id = ? AND sha256 = ? AND state = 'active' AND media_type LIKE 'image/%'",
      )
      .get(artifactId, sha256);
  }
  private stamp(db: Database.Database) {
    return digest(
      [
        'production_shots',
        'production_shot_sequences',
        'production_storyboard_timing_plans',
        'creative_documents',
        'artifacts',
        'director_video_prompts',
      ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()),
    );
  }
  private async open(projectId: string) {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const db = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    db.pragma('busy_timeout = 5000');
    return db;
  }
}
