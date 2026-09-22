import { z } from 'zod';
import { decodedImage, persistImageCrop } from './reference-image-crop';
import { bundledImageWorkflows, importBundledImageWorkflow } from './bundled-image-workflows';
import { createHash, randomUUID } from 'node:crypto';
import {
  PROTOCOL_VERSION,
  characterReferenceInputSlot,
  createExecutionPublishWorkflowProfileRequest,
  createExecutionReviewWorkflowDependencyRequest,
  createMediaGenerationSavePresetRequest,
  imageCropRegionSchema,
  executionGetWorkflowCatalogRequestSchema,
  executionGetWorkflowCatalogResponseSchema,
  executionAnalyzeComfyUiWorkflowRequestSchema,
  executionAnalyzeComfyUiWorkflowResponseSchema,
  executionImportWorkflowCandidateRequestSchema,
  executionImportWorkflowCandidateResponseSchema,
  executionReviewWorkflowDependencyRequestSchema,
  executionReviewWorkflowDependencyResponseSchema,
  executionPublishWorkflowProfileRequestSchema,
  executionPublishWorkflowProfileResponseSchema,
  executionRevokeWorkflowProfileRequestSchema,
  executionRevokeWorkflowProfileResponseSchema,
  mediaGenerationSavePresetRequestSchema,
  mediaGenerationSavePresetResponseSchema,
  mediaGenerationSavePromptTemplateRequestSchema,
  mediaGenerationSavePromptTemplateResponseSchema,
  artifactListRequestSchema,
  artifactListResponseSchema,
  executionValidateComfyUiWorkflowIpcPayloadSchema,
  artifactReadImagePreviewRequestSchema,
  artifactReadImagePreviewResponseSchema,
  type MediaGenerationConnection,
} from '@narrativeos/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectAgentToolError } from './project-agent-query-service';
import type { ComfyUiWorkflowValidator } from './workflow-validation';
import {
  importRemoteCharacterReferenceWorkflow,
  REMOTE_CHARACTER_REFERENCE_PROFILE_NAME,
} from './remote-comfyui-workflows';

const characterReferencePresetSetups = new Map<string, Promise<void>>();
const characterTextPresetSetups = new Map<string, Promise<void>>();

export const CHARACTER_TEXT_PRESET_NAME = '人物标准三视图 · 自动匹配';
export const CHARACTER_REFERENCE_PRESET_NAME = '人物参考图 · 云端参考编辑';
export const CHARACTER_FACE_CLOSEUP_PRESET_NAME = '人物脸部近景 · 云端参考编辑';
export const CHARACTER_EXPRESSION_PRESET_NAME = '人物表情表 · 云端参考编辑';
export const CHARACTER_POSE_SHEET_PRESET_NAME = '人物动作姿态表 · 云端参考编辑';
export const CHARACTER_COSTUME_SHEET_PRESET_NAME = '人物服装拆解 · 云端参考编辑';
export const STORYBOARD_CHARACTER_FRAME_PRESET_NAME = '分镜首尾帧 · 人物参考';
export { REMOTE_CHARACTER_REFERENCE_PROFILE_NAME };
export type BundledCharacterReferenceWorkflow =
  | 'character-img2img'
  | 'character-face-closeup'
  | 'character-expression-sheet'
  | 'character-pose-sheet'
  | 'character-costume-sheet'
  | 'storyboard-character-frame';
export type BundledCharacterTextWorkflow = 'character-text-quality-bf16' | 'text';

export const BUNDLED_CHARACTER_TEXT_WORKFLOWS = [
  'character-text-quality-bf16',
  'text',
] as const satisfies readonly BundledCharacterTextWorkflow[];

export function bundledCharacterWorkflowHash(workflow: BundledCharacterReferenceWorkflow) {
  return createHash('sha256')
    .update(JSON.stringify(bundledImageWorkflows[workflow].graph))
    .digest('hex');
}

export function bundledCharacterTextWorkflowHash(workflow: BundledCharacterTextWorkflow) {
  return createHash('sha256')
    .update(JSON.stringify(bundledImageWorkflows[workflow].graph))
    .digest('hex');
}

export function ensureBundledCharacterReferencePreset(
  kernel: KernelClient,
  validateWorkflow: ComfyUiWorkflowValidator | undefined,
  input: {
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
  },
) {
  const workflow = input.workflow ?? 'character-img2img';
  const setupKey = `${input.projectId}:${workflow}`;
  const running = characterReferencePresetSetups.get(setupKey);
  if (running) return running;
  const setup = (async () => {
    if (!validateWorkflow)
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '人物图生图试跑服务尚未就绪。');
    let profileVersionId = input.existingProfileVersionId;
    if (!profileVersionId) {
      const imported = await importBundledImageWorkflow(kernel, input.projectId, workflow);
      for (const dependency of imported.candidate.manifest.dependencies) {
        const reviewed = executionReviewWorkflowDependencyResponseSchema.parse(
          await kernel.request(
            createExecutionReviewWorkflowDependencyRequest(randomUUID(), {
              projectId: input.projectId,
              candidateId: imported.candidate.candidateId,
              dependencyId: dependency.dependencyId,
              decision: 'approved',
              idempotencyKey: randomUUID(),
              reason:
                '用户请求使用当前本机人物图片功能；依赖来自应用内置工作流并由真实试跑核对，不下载或替换模型。',
            }),
          ),
        );
        if (!reviewed.ok)
          throw new ProjectAgentToolError(reviewed.error.code, reviewed.error.message);
      }
      const slot = characterReferenceInputSlot(imported.candidate.manifest);
      if (!slot)
        throw new ProjectAgentToolError('VALIDATION_ERROR', '人物图生图工作流缺少参考图片端口。');
      const validation = await validateWorkflow({
        projectId: input.projectId,
        candidateId: imported.candidate.candidateId,
        connectionId: input.connectionId,
        referenceImages: [
          {
            nodeId: slot.nodeId,
            inputName: slot.inputName,
            artifactId: input.reference.artifactId,
            expectedSha256: input.reference.expectedSha256,
          },
        ],
      });
      if (!validation.ok)
        throw new ProjectAgentToolError(validation.error.code, validation.error.message);
      if (validation.result.status !== 'passed')
        throw new ProjectAgentToolError(
          'WORKFLOW_REQUIRED',
          '人物图生图工作流真实试跑未通过，未发布也未提交正式图片。',
        );
      const published = executionPublishWorkflowProfileResponseSchema.parse(
        await kernel.request(
          createExecutionPublishWorkflowProfileRequest(randomUUID(), {
            projectId: input.projectId,
            candidateId: imported.candidate.candidateId,
            idempotencyKey: randomUUID(),
            profileId: null,
          }),
        ),
      );
      if (!published.ok)
        throw new ProjectAgentToolError(published.error.code, published.error.message);
      profileVersionId = published.result.profileVersionId;
    }
    const preset = mediaGenerationSavePresetResponseSchema.parse(
      await kernel.request(
        createMediaGenerationSavePresetRequest(randomUUID(), {
          projectId: input.projectId,
          changeSummary: '自动准备使用当前人物图片作为真实输入的图生图预设',
          connectionId: input.connectionId,
          defaultParameters:
            input.defaultParameters ??
            ({
              candidateCount: 1,
              cfg: 1,
              denoise: 0.3,
              height: 1024,
              steps: 12,
              width: 1024,
            } as const),
          expectedCurrentVersionId: input.expectedCurrentPresetVersionId ?? null,
          ...(input.existingPresetId ? { id: input.existingPresetId } : {}),
          mediaKind: 'image',
          name: input.presetName ?? CHARACTER_REFERENCE_PRESET_NAME,
          promptTemplateVersionId: input.promptTemplateVersionId,
          supportedTargetTypes: [...(input.supportedTargetTypes ?? ['character'])],
          workflowProfileVersionId: profileVersionId,
        }),
      ),
    );
    if (!preset.ok) throw new ProjectAgentToolError(preset.error.code, preset.error.message);
  })().finally(() => characterReferencePresetSetups.delete(setupKey));
  characterReferencePresetSetups.set(setupKey, setup);
  return setup;
}

/**
 * Uses the workflow library owned by the connected ComfyUI server. The server's UI graph is
 * preserved as provenance and converted to an executable API graph before validation.
 */
export function ensureRemoteCharacterReferencePreset(
  kernel: KernelClient,
  validateWorkflow: ComfyUiWorkflowValidator | undefined,
  input: {
    readonly connection: MediaGenerationConnection;
    readonly connectionId: string;
    readonly expectedCurrentPresetVersionId?: string;
    readonly existingPresetId?: string;
    readonly existingProfileVersionId?: string;
    readonly presetName?: string;
    readonly defaultParameters?: Record<string, string | number | boolean | null>;
    readonly projectId: string;
    readonly promptTemplateVersionId: string;
    readonly reference: { readonly artifactId: string; readonly expectedSha256: string };
    readonly supportedTargetTypes?: readonly ('character' | 'storyboard_panel')[];
  },
) {
  const setupKey = `${input.projectId}:remote-character-reference`;
  const running = characterReferencePresetSetups.get(setupKey);
  if (running) return running;
  const setup = (async () => {
    if (!validateWorkflow)
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '人物参考工作流试跑服务尚未就绪。');
    let profileVersionId = input.existingProfileVersionId;
    if (!profileVersionId) {
      const imported = await importRemoteCharacterReferenceWorkflow(
        kernel,
        input.projectId,
        input.connection,
      );
      for (const dependency of imported.candidate.manifest.dependencies) {
        const reviewed = executionReviewWorkflowDependencyResponseSchema.parse(
          await kernel.request(
            createExecutionReviewWorkflowDependencyRequest(randomUUID(), {
              projectId: input.projectId,
              candidateId: imported.candidate.candidateId,
              dependencyId: dependency.dependencyId,
              decision: 'approved',
              idempotencyKey: randomUUID(),
              reason:
                '依赖来自用户当前已连接的 ComfyUI 工作流库；不下载或替换节点与模型，真实试跑后才发布。',
            }),
          ),
        );
        if (!reviewed.ok)
          throw new ProjectAgentToolError(reviewed.error.code, reviewed.error.message);
      }
      const slot = characterReferenceInputSlot(imported.candidate.manifest);
      if (!slot)
        throw new ProjectAgentToolError('VALIDATION_ERROR', '云端人物工作流缺少真实图片输入端口。');
      const validation = await validateWorkflow({
        projectId: input.projectId,
        candidateId: imported.candidate.candidateId,
        connectionId: input.connectionId,
        referenceImages: [
          {
            nodeId: slot.nodeId,
            inputName: slot.inputName,
            artifactId: input.reference.artifactId,
            expectedSha256: input.reference.expectedSha256,
          },
        ],
      });
      if (!validation.ok)
        throw new ProjectAgentToolError(validation.error.code, validation.error.message);
      if (validation.result.status !== 'passed')
        throw new ProjectAgentToolError(
          'WORKFLOW_REQUIRED',
          '当前云端人物工作流暂时无法完成真实试跑，未提交正式图片。',
        );
      const published = executionPublishWorkflowProfileResponseSchema.parse(
        await kernel.request(
          createExecutionPublishWorkflowProfileRequest(randomUUID(), {
            projectId: input.projectId,
            candidateId: imported.candidate.candidateId,
            idempotencyKey: randomUUID(),
            profileId: null,
          }),
        ),
      );
      if (!published.ok)
        throw new ProjectAgentToolError(published.error.code, published.error.message);
      profileVersionId = published.result.profileVersionId;
    }
    const preset = mediaGenerationSavePresetResponseSchema.parse(
      await kernel.request(
        createMediaGenerationSavePresetRequest(randomUUID(), {
          projectId: input.projectId,
          changeSummary: `主动使用当前 ComfyUI 的“${REMOTE_CHARACTER_REFERENCE_PROFILE_NAME}”工作流`,
          connectionId: input.connectionId,
          defaultParameters:
            input.defaultParameters ??
            ({ candidateCount: 1, cfg: 1, denoise: 1, steps: 4 } as const),
          expectedCurrentVersionId: input.expectedCurrentPresetVersionId ?? null,
          ...(input.existingPresetId ? { id: input.existingPresetId } : {}),
          mediaKind: 'image',
          name: input.presetName ?? CHARACTER_REFERENCE_PRESET_NAME,
          promptTemplateVersionId: input.promptTemplateVersionId,
          supportedTargetTypes: [...(input.supportedTargetTypes ?? ['character'])],
          workflowProfileVersionId: profileVersionId,
        }),
      ),
    );
    if (!preset.ok) throw new ProjectAgentToolError(preset.error.code, preset.error.message);
  })().finally(() => characterReferencePresetSetups.delete(setupKey));
  characterReferencePresetSetups.set(setupKey, setup);
  return setup;
}

export function ensureBundledCharacterTextPreset(
  kernel: KernelClient,
  validateWorkflow: ComfyUiWorkflowValidator | undefined,
  input: {
    readonly connectionId: string;
    readonly existingProfileVersionId?: string;
    readonly existingWorkflow?: BundledCharacterTextWorkflow;
    readonly expectedCurrentPresetVersionId?: string;
    readonly existingPresetId?: string;
    readonly projectId: string;
    readonly promptTemplateVersionId: string;
  },
) {
  const setupKey = `${input.projectId}:character-text`;
  const running = characterTextPresetSetups.get(setupKey);
  if (running) return running;
  const setup = (async () => {
    if (!validateWorkflow)
      throw new ProjectAgentToolError(
        'SERVICE_UNAVAILABLE',
        '当前图片连接暂时无法完成工作流检查，请稍后再试。',
      );
    let profileVersionId = input.existingProfileVersionId;
    if (!profileVersionId) {
      const workflows = input.existingWorkflow
        ? [input.existingWorkflow]
        : [...BUNDLED_CHARACTER_TEXT_WORKFLOWS];
      for (const workflow of workflows) {
        try {
          const imported = await importBundledImageWorkflow(kernel, input.projectId, workflow);
          const hasPositivePrompt = imported.candidate.manifest.inputSlots.some(
            (slot) => slot.slotId === 'positive_prompt' && slot.valueType === 'text',
          );
          const needsImage = imported.candidate.manifest.inputSlots.some(
            (slot) => slot.valueType === 'artifact' && slot.required,
          );
          if (!hasPositivePrompt || needsImage) continue;
          for (const dependency of imported.candidate.manifest.dependencies) {
            const reviewed = executionReviewWorkflowDependencyResponseSchema.parse(
              await kernel.request(
                createExecutionReviewWorkflowDependencyRequest(randomUUID(), {
                  projectId: input.projectId,
                  candidateId: imported.candidate.candidateId,
                  dependencyId: dependency.dependencyId,
                  decision: 'approved',
                  idempotencyKey: randomUUID(),
                  reason:
                    '用户请求生成人物图片；依赖来自应用内置候选，并由当前连接的真实试跑核对，不下载或替换模型。',
                }),
              ),
            );
            if (!reviewed.ok)
              throw new ProjectAgentToolError(reviewed.error.code, reviewed.error.message);
          }
          const validation = await validateWorkflow({
            projectId: input.projectId,
            candidateId: imported.candidate.candidateId,
            connectionId: input.connectionId,
          });
          if (!validation.ok || validation.result.status !== 'passed') continue;
          const published = executionPublishWorkflowProfileResponseSchema.parse(
            await kernel.request(
              createExecutionPublishWorkflowProfileRequest(randomUUID(), {
                projectId: input.projectId,
                candidateId: imported.candidate.candidateId,
                idempotencyKey: randomUUID(),
                profileId: null,
              }),
            ),
          );
          if (!published.ok)
            throw new ProjectAgentToolError(published.error.code, published.error.message);
          profileVersionId = published.result.profileVersionId;
          break;
        } catch {
          // A bundled candidate can be incompatible with this user's ComfyUI. Try the next one.
        }
      }
    }
    if (!profileVersionId)
      throw new ProjectAgentToolError(
        'WORKFLOW_REQUIRED',
        '当前图片连接里还没有可用的人物文生图工作流。请在工作流页选择或导入一条人物文生图工作流后再试。',
      );
    const preset = mediaGenerationSavePresetResponseSchema.parse(
      await kernel.request(
        createMediaGenerationSavePresetRequest(randomUUID(), {
          projectId: input.projectId,
          changeSummary: '按当前图片连接自动选择并试跑人物文生图工作流',
          connectionId: input.connectionId,
          defaultParameters: {
            candidateCount: 1,
            cfg: 1,
            height: 1024,
            steps: 8,
            width: 1024,
          },
          expectedCurrentVersionId: input.expectedCurrentPresetVersionId ?? null,
          ...(input.existingPresetId ? { id: input.existingPresetId } : {}),
          mediaKind: 'image',
          name: CHARACTER_TEXT_PRESET_NAME,
          promptTemplateVersionId: input.promptTemplateVersionId,
          supportedTargetTypes: ['character'],
          workflowProfileVersionId: profileVersionId,
        }),
      ),
    );
    if (!preset.ok) throw new ProjectAgentToolError(preset.error.code, preset.error.message);
  })().finally(() => characterTextPresetSetups.delete(setupKey));
  characterTextPresetSetups.set(setupKey, setup);
  return setup;
}

// Explicit operation allowlist. Project identity always comes from the active session.
export const imageConfigurationTools = {
  get_workflows: {
    request: executionGetWorkflowCatalogRequestSchema,
    response: executionGetWorkflowCatalogResponseSchema,
    description: '读取工作流候选、检查结果和已发布版本。',
  },
  analyze_workflow: {
    request: executionAnalyzeComfyUiWorkflowRequestSchema,
    response: executionAnalyzeComfyUiWorkflowResponseSchema,
    description:
      '分析已导入项目的 ComfyUI 普通界面或 API JSON，返回全部可分析入参、建议的动态运行绑定与真实节点端口。普通界面图只能保存阻断的分析草稿，取得对应 API 图后才可试跑。应审查 discoveredInputs，并在 import_workflow 的 manifest v2 中为需要由软件控制的额外参数添加 custom.* slotId、parameter runtimeSource、真实 nodeId/inputName；不要猜测端口，也不要把模型文件、凭据或工作流内部常量误设为运行参数。',
  },
  import_workflow: {
    request: executionImportWorkflowCandidateRequestSchema,
    response: executionImportWorkflowCandidateResponseSchema,
    description: '保存分析后的版本化工作流候选；尚未发布，不能直接执行生产任务。',
  },
  review_dependency: {
    request: executionReviewWorkflowDependencyRequestSchema,
    response: executionReviewWorkflowDependencyResponseSchema,
    description: '根据依赖的来源和已有审核证据记录决定及理由；未知来源不能自动批准。',
  },
  publish_workflow: {
    request: executionPublishWorkflowProfileRequestSchema,
    response: executionPublishWorkflowProfileResponseSchema,
    description: '发布已通过静态检查、依赖审核和真实试跑的候选，缺失检查会被拒绝。',
  },
  revoke_workflow: {
    request: executionRevokeWorkflowProfileRequestSchema,
    response: executionRevokeWorkflowProfileResponseSchema,
    description: '按用户要求撤销工作流版本并记录原因。',
  },
  save_preset: {
    request: mediaGenerationSavePresetRequestSchema,
    response: mediaGenerationSavePresetResponseSchema,
    description:
      '保存关联已发布工作流、连接和提示词模板的版本化生成预设。新建时省略 id 和 expectedCurrentVersionId，由宿主创建标识和空的前一版本。修改已有预设必须传其 id 和当前 versionId；不得使用其他预设、模板或工作流的版本 ID。',
  },
  save_prompt_template: {
    request: mediaGenerationSavePromptTemplateRequestSchema,
    response: mediaGenerationSavePromptTemplateResponseSchema,
    description: '保存可复用的版本化提示词模板，保留剧情事实和中文导演意图。',
  },
  list_artifacts: {
    request: artifactListRequestSchema,
    response: artifactListResponseSchema,
    description: '列出项目素材及真实哈希，用于选择工作流和图片输入。',
  },
} as const;

export function registerProjectImageTools(
  server: McpServer,
  kernel: KernelClient,
  projectId: string | null,
  validateWorkflow?: ComfyUiWorkflowValidator,
) {
  const requireProject = () => {
    if (projectId === null) throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先打开项目。');
    return projectId;
  };
  server.registerTool(
    'media_generation.list_image_workflows',
    {
      description:
        '列出应用自带图片工作流和已知限制；未安装权重的流程仍需要检查，不能直接认为可用。',
      inputSchema: {},
    },
    async () =>
      imageToolResult(async () => {
        requireProject();
        return Object.entries(bundledImageWorkflows).map(([id, { name, limitations }]) => ({
          id,
          name,
          limitations,
        }));
      }),
  );
  server.registerTool(
    'media_generation.import_image_workflow',
    {
      description:
        '将应用自带图片工作流导入本项目，返回真实候选和端口，不要求用户操作文件选择器。仍需检查依赖、试跑和发布。',
      inputSchema: {
        workflow: z.enum(
          Object.keys(bundledImageWorkflows) as [
            keyof typeof bundledImageWorkflows,
            ...(keyof typeof bundledImageWorkflows)[],
          ],
        ),
      },
    },
    async ({ workflow }) =>
      imageToolResult(() => importBundledImageWorkflow(kernel, requireProject(), workflow)),
  );
  for (const [name, definition] of Object.entries(imageConfigurationTools)) {
    const shape: Record<string, z.ZodType> = { ...definition.request.shape.payload.shape };
    delete shape.projectId;
    if (name === 'save_preset' || name === 'save_prompt_template') {
      shape.expectedCurrentVersionId = z
        .uuid()
        .nullable()
        .default(null)
        .describe('新建时省略或传 null；修改时必须传这个对象当前的 versionId。');
    }
    const argumentsSchema = z.object(shape).strict();
    server.registerTool(
      `media_generation.${name}`,
      {
        description: definition.description,
        inputSchema: shape,
      },
      async (input) =>
        imageToolResult(async () => {
          const request = definition.request.parse({
            operation: definition.request.shape.operation.value,
            protocolVersion: PROTOCOL_VERSION,
            requestId: randomUUID(),
            payload: { ...argumentsSchema.parse(input), projectId: requireProject() },
          });
          const response = definition.response.parse(await kernel.request(request));
          if (!response.ok)
            throw new ProjectAgentToolError(response.error.code, response.error.message);
          return response.result;
        }),
    );
  }
  server.registerTool(
    'media_generation.validate_workflow',
    {
      description:
        '检查当前 ComfyUI 的节点与模型并真实试跑候选工作流。用户已授权接入或生成测试后执行；图片工作流须绑定全部图片端口。试跑成功只证明能够生成，不代表作品质量通过。',
      inputSchema: executionValidateComfyUiWorkflowIpcPayloadSchema.omit({ projectId: true }).shape,
    },
    async (input) =>
      imageToolResult(async () => {
        const scopedProjectId = requireProject();
        if (!validateWorkflow)
          throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '工作流试跑执行器尚未就绪。');
        const response = await validateWorkflow({ ...input, projectId: scopedProjectId });
        if (!response.ok)
          throw new ProjectAgentToolError(response.error.code, response.error.message);
        return response.result;
      }),
  );
  server.registerTool(
    'media_generation.crop_reference_image',
    {
      description:
        '按已查看原图的像素坐标裁切人物参考，保存可查看的 PNG 素材，返回原图哈希与裁切记录。此操作不调用生成模型，不改变人物姿态或机位。先 inspect_image 获取原图尺寸。生成时将返回的 crop 原样传入 characterReferenceCrop，仍选择原始人物候选。',
      inputSchema: {
        artifactId: z.uuid(),
        expectedSha256: z.string().regex(/^[a-f0-9]{64}$/u),
        region: imageCropRegionSchema,
      },
    },
    async ({ artifactId, expectedSha256, region }) => {
      try {
        const { bytes, ...receipt } = await persistImageCrop(
          kernel,
          requireProject(),
          artifactId,
          expectedSha256,
          region,
        );
        return {
          content: [
            { type: 'text' as const, text: JSON.stringify(receipt) },
            {
              type: 'image' as const,
              data: Buffer.from(bytes).toString('base64'),
              mimeType: 'image/png',
            },
          ],
        };
      } catch (error) {
        return imageToolFailure(error);
      }
    },
  );
  server.registerTool(
    'media_generation.inspect_image',
    {
      description:
        '查看同项目图片的实际像素和 SHA256；用于视觉审读、候选比较以及取得参考图绑定哈希。应查看图片后再评价内容与质量。',
      inputSchema: artifactReadImagePreviewRequestSchema.shape.payload.omit({ projectId: true })
        .shape,
    },
    async (input) => {
      try {
        const request = artifactReadImagePreviewRequestSchema.parse({
          operation: artifactReadImagePreviewRequestSchema.shape.operation.value,
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          payload: { ...input, projectId: requireProject() },
        });
        const response = artifactReadImagePreviewResponseSchema.parse(
          await kernel.request(request),
        );
        if (!response.ok)
          throw new ProjectAgentToolError(response.error.code, response.error.message);
        const { bytes, mediaType, sha256 } = response.result;
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                artifactId: input.artifactId,
                sha256,
                mediaType,
                ...(await decodedImage(bytes)).getSize(),
              }),
            },
            {
              type: 'image' as const,
              data: Buffer.from(bytes).toString('base64'),
              mimeType: mediaType,
            },
          ],
        };
      } catch (error) {
        return imageToolFailure(error);
      }
    },
  );
}

async function imageToolResult(operation: () => Promise<unknown>) {
  try {
    const result = await operation();
    return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
  } catch (error) {
    return imageToolFailure(error);
  }
}
function imageToolFailure(error: unknown) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({
          code: error instanceof ProjectAgentToolError ? error.code : 'SERVICE_UNAVAILABLE',
          message: error instanceof Error ? error.message : '图片工具执行失败。',
        }),
      },
    ],
  };
}
