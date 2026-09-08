import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { narrativeCallableToolName } from '@narrativeos/runtime-dsh';
import { characterReferenceSnapshotSchema } from '@narrativeos/contracts';
import type { evaluateImageFollowup } from './image-followup';
import { ProjectMediaGenerationToolService } from '../project-media-generation-tool-service';
import { verifyImageCrop } from '../reference-image-crop';

/** Real Agent tools, actual existing-model GPU execution, and adoption in an isolated replay. */
export async function evaluateCharacterImg2img(
  options: Parameters<typeof evaluateImageFollowup>[0],
) {
  const service = new ProjectMediaGenerationToolService(
    options.kernel,
    options.projectId,
    options.executor,
  );
  const before = await service.getWorkspace({ waitSeconds: 0 });
  const sessionId = options.runtime.startSession(
    `character-img2img-${randomUUID()}`,
    options.projectId,
  );
  const alreadyConfigured = before.presets.some(
    (preset) => preset.promptCapabilities.characterReferenceMethod === 'img2img',
  );
  const message =
    '这是隔离项目的图生图链路验收。请读取正式人物视觉资料与图片工作区，选择小林已有的正面全身候选作为固定来源。查看原图像素和尺寸，裁切包含完整头发、脸和肩部的近景参考，查看裁切结果。沿用现有 ComfyUI 连接和旧 Z-Image 模型，将内置 character-img2img 导入本项目，核对已有依赖（本次授权使用这些已安装节点和权重），绑定裁切参考真实试跑一次，成功后发布并保存预设。然后使用原始人物候选及裁切记录生成一张面部特写，保留脸、发型和服装，表情轻微放松，denoise 0.30，12步，CFG 1，一张候选。查看候选，具体说明保留和偏差。本次明确授权将这张候选采用为此隔离验收项目的小林面部特写，用于验证采用记录，不代表成片质量通过。最多一次试跑和一张正式生成，不下载模型，不修改人物文字设定。人物图片用途必须原样使用正式资料返回的 roles，不能用我描述用途时的自然语言自行命名。' +
    (alreadyConfigured ? '当前已有通过试跑的图生图预设，直接复用它，不重复导入、试跑或发布。' : '');
  const { runId } = await options.runtime.sendMessage(sessionId, message);
  const deadline = Date.now() + 900_000;
  while (
    !options.events.some(
      (event) =>
        'runId' in event &&
        event.runId === runId &&
        ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
    )
  ) {
    options.assertAvailable();
    if (Date.now() > deadline) {
      await options.runtime.cancel(sessionId);
      break;
    }
    await delay(200);
  }
  const after = await service.getWorkspace({ waitSeconds: 0 });
  const events = options.events.filter((event) => 'runId' in event && event.runId === runId);
  const newJobs = after.jobs.filter((job) => !before.jobs.some((old) => old.id === job.id));
  let cropPixelsVerified = false;
  for (const job of newJobs) {
    const reference = characterReferenceSnapshotSchema.safeParse(
      job.contextSnapshot.characterReference,
    );
    if (reference.success && reference.data.crop) {
      await verifyImageCrop(
        options.kernel,
        options.projectId,
        reference.data.artifactId,
        reference.data.sha256,
        reference.data.crop,
      );
      cropPixelsVerified = true;
    }
  }
  const checks = {
    completed: events.some((event) => event.type === 'run.completed'),
    cropToolUsed: events.some(
      (event) =>
        event.type === 'tool.started' &&
        event.toolName === narrativeCallableToolName('media_generation.crop_reference_image'),
    ),
    inspectedBeforeAndAfter:
      events.filter(
        (event) => event.type === 'tool.started' && event.toolName.includes('inspect_image'),
      ).length >= 2,
    oneCompletedJob:
      newJobs.length === 1 &&
      newJobs[0]?.status === 'completed' &&
      newJobs[0].candidates.length === 1,
    cropPixelsVerified,
    actualCroppedUpload: newJobs.some((job) => {
      const ref = characterReferenceSnapshotSchema.safeParse(
        job.contextSnapshot.characterReference,
      );
      return (
        ref.success &&
        ref.data.crop !== undefined &&
        job.attempts.some(
          (attempt) =>
            Array.isArray(attempt.externalMetadata.imageBindings) &&
            attempt.externalMetadata.imageBindings.some(
              (item) =>
                typeof item === 'object' &&
                item !== null &&
                'artifactId' in item &&
                item.artifactId === ref.data.crop!.artifactId &&
                'sha256' in item &&
                item.sha256 === ref.data.crop!.sha256,
            ),
        )
      );
    }),
    adoptedAndBound: newJobs.some((job) =>
      job.candidates.some(
        (candidate) =>
          candidate.status === 'adopted' &&
          after.assets.some(
            (asset) =>
              asset.current.candidateId === candidate.id &&
              after.bindings.some(
                (binding) =>
                  binding.assetId === asset.id &&
                  binding.targetId === job.targetId &&
                  binding.role === job.role,
              ),
          ),
      ),
    ),
  };
  const result = {
    projectId: options.projectId,
    sessionId,
    runId,
    message,
    checks,
    passed: Object.values(checks).every(Boolean),
  };
  await writeFile(
    path.join(options.evidenceRoot, 'character-img2img.json'),
    JSON.stringify(
      {
        ...result,
        before,
        after,
        events: events.filter(
          (event) => !['reasoning.delta', 'message.delta', 'message.updated'].includes(event.type),
        ),
      },
      null,
      2,
    ),
  );
  return result;
}
