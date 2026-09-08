import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import type { MediaGenerationJobExecutor } from '../media-generation-executor';
import { ProjectMediaGenerationToolService } from '../project-media-generation-tool-service';

export async function evaluateImageFollowup(options: {
  kernel: KernelClient;
  executor: MediaGenerationJobExecutor;
  projectId: string;
  evidenceRoot: string;
  runtime: Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel'>;
  events: readonly RuntimeEvent[];
  assertAvailable: () => void;
}) {
  const service = new ProjectMediaGenerationToolService(
    options.kernel,
    options.projectId,
    options.executor,
  );
  const before = await service.getWorkspace({ waitSeconds: 0 });
  const sessionId = options.runtime.startSession(
    `image-followup-${randomUUID()}`,
    options.projectId,
  );
  const phases: Record<string, unknown>[] = [];
  const save = () =>
    writeFile(
      path.join(options.evidenceRoot, 'image-followup.json'),
      JSON.stringify({ projectId: options.projectId, sessionId, phases }, null, 2),
    );
  const messages = [
    '请实际查看最新一张待选图片，描述画面中门、伞和灯的位置及颜色，不要仅根据提示词猜测。然后将这张候选采用为当前正式场景参考图。',
    '请把自带的“参考图重绘”工作流接入当前项目，继续使用现有可用本地 ComfyUI 连接。已授权使用这里的本地节点和权重，检查实际依赖、绑定参考图、真实试跑成功后发布并保存预设。然后以刚采用的修伞铺场景图为参考，将黄色伞改成蓝色，保留店铺构图，生成一张新候选供我查看，先不要采用。',
  ];
  for (const [index, message] of messages.entries()) {
    if (
      process.env.NARRATIVEOS_EVAL_IMAGE_FOLLOWUP_PHASES &&
      !process.env.NARRATIVEOS_EVAL_IMAGE_FOLLOWUP_PHASES.split(',').includes(String(index + 1))
    )
      continue;
    options.assertAvailable();
    const { runId } = await options.runtime.sendMessage(sessionId, message);
    const deadline = Date.now() + 900_000;
    const phase: Record<string, unknown> = { message, runId };
    phases.push(phase);
    await save();
    while (
      !options.events.some(
        (e) =>
          'runId' in e &&
          e.runId === runId &&
          ['run.completed', 'run.failed', 'run.cancelled'].includes(e.type),
      )
    ) {
      options.assertAvailable();
      if (Date.now() > deadline) {
        await options.runtime.cancel(sessionId);
        break;
      }
      await delay(200);
    }
    phase.events = options.events.filter(
      (e) =>
        'runId' in e &&
        e.runId === runId &&
        !['reasoning.delta', 'message.delta', 'message.updated'].includes(e.type),
    );
    if (!options.events.some((e) => e.type === 'run.completed' && e.runId === runId)) {
      await save();
      throw new Error(
        'Image follow-up Agent turn did not complete; subsequent dependent phases were not run.',
      );
    }
    phase.workspace = await service.getWorkspace({ waitSeconds: 0 });
    await save();
  }
  const after = await service.getWorkspace({ waitSeconds: 0 });
  const newJobs = after.jobs.filter((j) => !before.jobs.some((b) => b.id === j.id));
  const checks = {
    imageTransport:
      options.events.some(
        (e) => e.type === 'tool.started' && e.toolName.includes('inspect_image'),
      ) &&
      !options.events.some(
        (e) => e.type === 'tool.completed' && e.output?.includes('image unavailable'),
      ),
    adopted: before.jobs.some((j) =>
      j.candidates.some(
        (c) =>
          c.status === 'pending' &&
          after.jobs.some((a) => a.candidates.some((x) => x.id === c.id && x.status === 'adopted')),
      ),
    ),
    agentConfigured: after.presets.length > before.presets.length,
    pendingUntilChosen: newJobs.every((j) => j.candidates.every((c) => c.status === 'pending')),
    referenceGeneration: newJobs.some(
      (j) =>
        j.status === 'completed' &&
        j.candidates.length > 0 &&
        Array.isArray(j.contextSnapshot.workflowInputArtifacts) &&
        j.contextSnapshot.workflowInputArtifacts.length > 0,
    ),
  };
  return {
    projectId: options.projectId,
    phases,
    checks,
    passed: Object.values(checks).every(Boolean),
  };
}
