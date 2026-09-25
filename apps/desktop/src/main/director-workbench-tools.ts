import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KernelClient } from '@narrativeos/kernel-client';
import {
  PROTOCOL_VERSION,
  directorGetWorkspaceRequestSchema,
  directorGetWorkspaceResponseSchema,
  directorConfirmShotRequestSchema,
  directorConfirmShotResponseSchema,
  directorSaveVideoPromptRequestSchema,
  directorSaveVideoPromptResponseSchema,
  createExecutionGetWorkflowCatalogRequest,
  executionGetWorkflowCatalogResponseSchema,
  type ComfyUiImageBinding,
  type DirectorScene,
  type DirectorShot,
  type ProductionReferenceSlot,
  type WorkflowManifest,
  isComfyUiImageSlot,
} from '@narrativeos/contracts';
import type { ProjectMediaGenerationToolService } from './project-media-generation-tool-service';
import { mediaGenerationCreateJobArgumentsSchema } from './project-media-generation-tool-service';
import { ProjectAgentToolError } from './project-agent-query-service';

export function directorConfirmationPhrase(scene: DirectorScene, shot: DirectorShot) {
  const s = scene.directing.scene;
  return `确认第${s.episodeNumber ?? 1}集第${s.sceneNumber ?? s.order + 1}场${shot.item.productionCode}本版参考素材与动作方案`;
}
// Only an exact current user command authorizes a conversational receipt. The model
// cannot supply evidence, and quotations/negations inside a longer request do not qualify.
export function userConfirmsDirectorShot(message: string | undefined, phrase: string) {
  const normalized = message
    ?.trim()
    .replace(/\s+/gu, '')
    .replace(/[。！!]+$/u, '');
  return (
    normalized === phrase.replace(/\s+/gu, '') ||
    normalized === `${phrase.replace(/\s+/gu, '')}，生成视频`
  );
}

const directorReferenceAssignmentSchema = z
  .object({
    role: z.enum(['character_look', 'environment', 'object', 'start_frame', 'end_frame']),
    sourceVersionId: z.uuid(),
    nodeId: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/u),
    inputName: z.string().regex(/^[A-Za-z_][A-Za-z0-9_.]{0,119}$/u),
  })
  .strict();
type DirectorReferenceAssignment = z.infer<typeof directorReferenceAssignmentSchema>;

/** Bind the confirmed images to the exported API graph without inventing or repeating references. */
export function bindDirectorVideoReferences(
  references: readonly ProductionReferenceSlot[],
  imageSlots: readonly WorkflowManifest['inputSlots'][number][],
  assignments: readonly DirectorReferenceAssignment[],
): ComfyUiImageBinding[] {
  if (references.some((reference) => reference.required && reference.artifact === null))
    throw new ProjectAgentToolError('CONFLICT', '当前镜头还有未完成的必需参考图。');
  const available = references.filter((reference) => reference.artifact !== null);
  if (available.length < 2 || imageSlots.length < 2)
    throw new ProjectAgentToolError('CONFLICT', '当前镜头或视频工作流缺少多图参考。');
  if (available.length !== imageSlots.length || assignments.length !== imageSlots.length)
    throw new ProjectAgentToolError(
      'CONFLICT',
      `当前镜头有${available.length}张已确认参考图，导出工作流有${imageSlots.length}个有效图片口；请先调整参考集或重新从 ComfyUI 导出对应 API 图，不能重复或遗漏图片。`,
    );
  const referenceByKey = new Map(
    available.map((reference) => [`${reference.role}:${reference.sourceVersionId}`, reference]),
  );
  const assignmentByPort = new Map<string, DirectorReferenceAssignment>();
  const assignedReferences = new Set<string>();
  for (const assignment of assignments) {
    const port = `${assignment.nodeId}:${assignment.inputName}`;
    const key = `${assignment.role}:${assignment.sourceVersionId}`;
    if (assignmentByPort.has(port) || assignedReferences.has(key))
      throw new ProjectAgentToolError('CONFLICT', '每张正式参考图和每个图片口只能对应一次。');
    if (!referenceByKey.has(key))
      throw new ProjectAgentToolError('CONFLICT', '图片映射包含未确认的角色、场景或道具素材。');
    assignmentByPort.set(port, assignment);
    assignedReferences.add(key);
  }
  return imageSlots.map((slot) => {
    const assignment = assignmentByPort.get(`${slot.nodeId}:${slot.inputName}`);
    if (!assignment || !isComfyUiImageSlot(slot))
      throw new ProjectAgentToolError(
        'CONFLICT',
        '图片映射包含工作流未使用的端口，或遗漏有效图片口。',
      );
    const expectedRole = {
      character_reference: 'character_look',
      location_reference: 'environment',
      layout: 'environment',
      object_reference: 'object',
      start_frame: 'start_frame',
      end_frame: 'end_frame',
    }[slot.slotId];
    if (expectedRole && assignment.role !== expectedRole)
      throw new ProjectAgentToolError(
        'CONFLICT',
        '人物、场景、道具或关键帧图片不能绑定到不同用途的端口。',
      );
    const artifact = referenceByKey.get(
      `${assignment.role}:${assignment.sourceVersionId}`,
    )?.artifact;
    if (!artifact) throw new ProjectAgentToolError('CONFLICT', '图片映射的正式素材已失效。');
    return {
      nodeId: slot.nodeId,
      inputName: slot.inputName,
      artifactId: artifact.artifactId,
      expectedSha256: artifact.sha256,
    };
  });
}

export function registerDirectorWorkbenchTools(
  server: McpServer,
  kernel: KernelClient,
  projectId: string | null,
  media: ProjectMediaGenerationToolService,
  userMessage: () => string | undefined,
) {
  const requireProject = () => {
    if (!projectId) throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先打开项目。');
    return projectId;
  };
  const run = async (action: () => Promise<unknown>) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await action()) }] };
    } catch (error) {
      return {
        isError: true,
        content: [
          { type: 'text' as const, text: error instanceof Error ? error.message : String(error) },
        ],
      };
    }
  };
  const workspace = async () => {
    const response = directorGetWorkspaceResponseSchema.parse(
      await kernel.request(
        directorGetWorkspaceRequestSchema.parse({
          operation: 'director.getWorkspace',
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          payload: { projectId: requireProject() },
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return response.result;
  };
  const locator = {
    episodeNumber: z.number().int().min(1),
    sceneNumber: z.number().int().min(1),
    shotCode: z.string().trim().min(1).max(120),
  };
  const matches = (
    scene: DirectorScene,
    shot: DirectorShot,
    input: {
      episodeNumber?: number | undefined;
      sceneNumber?: number | undefined;
      shotCode?: string | undefined;
    },
  ) =>
    (input.episodeNumber === undefined ||
      (scene.directing.scene.episodeNumber ?? 1) === input.episodeNumber) &&
    (input.sceneNumber === undefined ||
      (scene.directing.scene.sceneNumber ?? scene.directing.scene.order + 1) ===
        input.sceneNumber) &&
    (input.shotCode === undefined || shot.item.productionCode === input.shotCode);
  server.registerTool(
    'director.get_workspace',
    {
      description:
        '读取导演工作台同一套场景、镜头、多图参考、确认版本与缺项。只读。指定集、场、shotCode 时返回该镜头完整正式规格与执行提示词，否则返回整集聚合。生成视频前必须有用户对当前完整方案的确认，不能替用户确认。',
      inputSchema: z.object(locator).partial().shape,
    },
    (input) =>
      run(async () => {
        const current = await workspace();
        return {
          projectId: current.projectId,
          scenes: current.scenes
            .map((scene) => ({
              scene: scene.directing.scene,
              generationHandoffVersionId: scene.generationHandoffVersionId,
              shots: scene.shots
                .filter((shot) => matches(scene, shot, input))
                .map((shot) => ({
                  shotId: shot.plan.shotId,
                  productionCode: shot.item.productionCode,
                  schemeHash: shot.schemeHash,
                  baseSchemeHash: shot.baseSchemeHash,
                  start: shot.start
                    ? {
                        panelVersionId: shot.start.panelVersionId,
                        artifact: shot.start.artifact,
                        actionState: shot.start.actionState,
                      }
                    : null,
                  end: shot.end
                    ? {
                        panelVersionId: shot.end.panelVersionId,
                        artifact: shot.end.artifact,
                        actionState: shot.end.actionState,
                      }
                    : null,
                  confirmationValid: shot.confirmationValid,
                  confirmation: shot.confirmation,
                  videoPrompt: shot.videoPrompt,
                  issues: shot.issues,
                  confirmationPhrase: directorConfirmationPhrase(scene, shot),
                  ...(input.shotCode
                    ? { plan: shot.plan, item: shot.item, units: shot.units }
                    : {}),
                })),
            }))
            .filter((s) => s.shots.length || !input.shotCode),
        };
      }),
  );
  server.registerTool(
    'director.save_video_prompt',
    {
      description:
        '把当前正式中文镜头规格编译为适配已选工作流的英文视频执行提示词并保存，供用户在镜头弹框核对。先读取本镜完整规格，不得加入新动作或改动人物、空间、声音事实。工作流不支持负向输入时 negative 为空。保存不是确认，提示词变化会让已有确认失效，必须展示新版给用户。',
      inputSchema: directorSaveVideoPromptRequestSchema.shape.payload
        .omit({ projectId: true, shotId: true, expectedPromptHash: true, preparedFor: true })
        .extend(locator).shape,
    },
    (input) =>
      run(async () => {
        const current = await workspace();
        const entry = current.scenes
          .flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
          .find(
            (e) =>
              matches(e.scene, e.shot, input) &&
              e.shot.baseSchemeHash === input.expectedBaseSchemeHash,
          );
        if (!entry)
          throw new ProjectAgentToolError(
            'CONFLICT',
            '镜头不存在或方案已变化，请重新读取当前工作台。',
          );
        const response = directorSaveVideoPromptResponseSchema.parse(
          await kernel.request(
            directorSaveVideoPromptRequestSchema.parse({
              operation: 'director.saveVideoPrompt',
              protocolVersion: PROTOCOL_VERSION,
              requestId: randomUUID(),
              payload: {
                positive: input.positive,
                negative: input.negative,
                expectedBaseSchemeHash: input.expectedBaseSchemeHash,
                shotId: entry.shot.plan.shotId,
                projectId: requireProject(),
              },
            }),
          ),
        );
        if (!response.ok)
          throw new ProjectAgentToolError(response.error.code, response.error.message);
        return response.result;
      }),
  );
  server.registerTool(
    'director.confirm_shot',
    {
      description:
        '仅记录本轮用户明确确认的一个镜头版本，不生成视频。优先让用户点击镜头弹框确认按钮；对话确认必须是 get_workspace 返回的 confirmationPhrase 完整原句（可追加“，生成视频”）。证据来自宿主当前用户消息，不能由 Agent 传入或伪造；不明确时保留待确认状态。',
      inputSchema: { ...locator, expectedSchemeHash: z.string().regex(/^[a-f0-9]{64}$/u) },
    },
    (input) =>
      run(async () => {
        const current = await workspace();
        const entry = current.scenes
          .flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
          .find(
            (e) =>
              matches(e.scene, e.shot, input) && e.shot.schemeHash === input.expectedSchemeHash,
          );
        if (
          !entry ||
          !userConfirmsDirectorShot(
            userMessage(),
            directorConfirmationPhrase(entry.scene, entry.shot),
          )
        )
          throw new ProjectAgentToolError(
            'CONFLICT',
            '没有收到用户对当前镜头的明确确认，请用户在镜头弹框确认或发送该镜头完整确认原句。',
          );
        const response = directorConfirmShotResponseSchema.parse(
          await kernel.request(
            directorConfirmShotRequestSchema.parse({
              operation: 'director.confirmShot',
              protocolVersion: PROTOCOL_VERSION,
              requestId: randomUUID(),
              payload: {
                shotId: entry.shot.plan.shotId,
                expectedSchemeHash: input.expectedSchemeHash,
                projectId: requireProject(),
                source: 'user_message',
                evidence: userMessage(),
              },
            }),
          ),
        );
        if (!response.ok)
          throw new ProjectAgentToolError(response.error.code, response.error.message);
        return response.result;
      }),
  );
  server.registerTool(
    'director.generate_video',
    {
      description:
        '实际生成已由用户确认的当前镜头视频。先用 director.get_workspace 的正式 referenceSlots 和 media.get_workspace 中该预设的 promptCapabilities.inputSlots，逐张填写 referenceAssignments，明确人物、场景、道具图对应导出 API 图的真实图片口；用户无需提供内部编号。不能重复素材填口或替换已确认参考集。镜头提示词、动作、时长固定；本轮须有实际生成委托。只支持至少两个图片输入的已发布 ComfyUI API 工作流，条件不足不提交。候选不自动采用。',
      inputSchema: {
        ...locator,
        expectedSchemeHash: z.string().regex(/^[a-f0-9]{64}$/u),
        presetVersionId: z.uuid(),
        referenceAssignments: z.array(directorReferenceAssignmentSchema).min(2).max(32),
        requestKey: mediaGenerationCreateJobArgumentsSchema.shape.requestKey,
      },
    },
    (input) =>
      run(async () => {
        const [current, mediaWorkspace, catalogResponse] = await Promise.all([
          workspace(),
          media.getWorkspace({}),
          kernel.request(
            createExecutionGetWorkflowCatalogRequest(randomUUID(), {
              projectId: requireProject(),
              limit: 200,
            }),
          ),
        ]);
        const entry = current.scenes
          .flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
          .find(
            (e) =>
              matches(e.scene, e.shot, input) && e.shot.schemeHash === input.expectedSchemeHash,
          );
        if (!entry?.shot.confirmationValid || !entry.shot.confirmation || !entry.shot.videoPrompt)
          throw new ProjectAgentToolError(
            'CONFLICT',
            '请先准备视频执行提示词，并由用户确认当前参考素材与动作方案。',
          );
        const preset = mediaWorkspace.presets.find(
          (p) => p.current.versionId === input.presetVersionId && p.mediaKind === 'video',
        );
        const catalog = executionGetWorkflowCatalogResponseSchema.parse(catalogResponse);
        if (!catalog.ok) throw new ProjectAgentToolError(catalog.error.code, catalog.error.message);
        const profile = catalog.result.profiles.find(
          (p) =>
            p.profileVersionId === preset?.current.workflowProfileVersionId &&
            p.status === 'published',
        );
        if (!preset || !profile)
          throw new ProjectAgentToolError('CONFLICT', '请选择已发布的视频预设。');
        const { shot, scene } = entry;
        if (
          shot.videoPrompt?.preparedFor &&
          (shot.videoPrompt.preparedFor.presetVersionId !== preset.current.versionId ||
            shot.videoPrompt.preparedFor.workflowProfileVersionId !== profile.profileVersionId)
        )
          throw new ProjectAgentToolError(
            'CONFLICT',
            '当前提示词按另一版工作流编写，请重新准备提示词并由用户确认后生成。',
          );
        const unit = shot.units.find((u) => u.kind === 'shot_video');
        if (!unit) throw new ProjectAgentToolError('CONFLICT', '请先更新本镜生成规格。');
        const referenceImages = bindDirectorVideoReferences(
          unit.textSpecification?.referenceSlots ?? [],
          profile.manifest.inputSlots.filter(isComfyUiImageSlot),
          input.referenceAssignments,
        );
        return media.createJob(
          mediaGenerationCreateJobArgumentsSchema.parse({
            presetVersionId: input.presetVersionId,
            requestKey: input.requestKey,
            targetType: 'scene',
            targetId: scene.directing.scene.scriptSceneId,
            role: `${shot.item.productionCode} 视频`,
            positivePrompt: shot.videoPrompt!.positive,
            negativePrompt: shot.videoPrompt!.negative,
            parameters: {
              durationFrames: shot.item.targetDurationFrames,
              durationSeconds:
                shot.item.targetDurationFrames /
                (unit.frameRate.numerator / unit.frameRate.denominator),
              frameRate: unit.frameRate.numerator / unit.frameRate.denominator,
            },
            referenceImages,
            context: {
              scriptSceneId: scene.directing.scene.scriptSceneId,
              directorConfirmation: {
                id: shot.confirmation!.id,
                shotId: shot.plan.shotId,
                schemeHash: shot.schemeHash,
              },
            },
          }),
        );
      }),
  );
}
