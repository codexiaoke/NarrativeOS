import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { projectSettingsSchema } from '@narrativeos/contracts';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

/** Exercise the unbound conversation and the real project-created callback. */
export async function evaluateProjectCreation(
  runtime: Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel'>,
  events: readonly RuntimeEvent[],
  readSettings: (projectId: string) => Promise<unknown>,
) {
  const sessionId = runtime.startSession(`eval-create-${randomUUID()}`, null);
  const messages = [
    '帮我新建一个叫《渡口来信》的原创家庭微短剧项目。一部10分钟，简体中文，9:16竖屏，允许云端，质量选精品。创作要求是克制、贴近日常生活，不要失忆反转。现在只建立项目资料，不要开始写故事。',
    '项目改名为《渡口的来信》，时长改成8分钟，画幅改为16:9横屏，其他所有资料保持不变。',
  ];
  const runIds: string[] = [];
  const snapshots: ReturnType<typeof projectSettingsSchema.parse>[] = [];
  let projectId: string | undefined;
  let failure: string | undefined;
  try {
    for (const message of messages) {
      const { runId } = await runtime.sendMessage(sessionId, message);
      runIds.push(runId);
      const deadline = Date.now() + 10 * 60_000;
      while (
        !events.some(
          (event) =>
            'runId' in event &&
            event.runId === runId &&
            ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
        )
      ) {
        if (Date.now() > deadline) {
          await runtime.cancel(sessionId);
          throw new Error('Project creation evaluation timed out');
        }
        await delay(100);
      }
      const failed = events.find((event) => event.type === 'run.failed' && event.runId === runId);
      if (failed?.type === 'run.failed') throw new Error(failed.message);
      if (!events.some((event) => event.type === 'run.completed' && event.runId === runId))
        throw new Error('Project creation or follow-up edit did not complete');
      const created = events.find(
        (event) => event.type === 'project.created' && event.sessionId === sessionId,
      );
      if (created?.type !== 'project.created') throw new Error('No project-created event');
      projectId = created.project.projectId;
      snapshots.push(projectSettingsSchema.parse(await readSettings(projectId)));
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  const caseEvents = events.filter((event) => 'runId' in event && runIds.includes(event.runId));
  const first = snapshots[0]?.project;
  const last = snapshots[1]?.project;
  const checks = {
    noException: failure === undefined,
    completed:
      runIds.length === 2 &&
      runIds.every((id) =>
        caseEvents.some((event) => event.type === 'run.completed' && event.runId === id),
      ),
    createdExactlyOnce: caseEvents.filter((event) => event.type === 'project.created').length === 1,
    initialSettings:
      first?.name.replace(/^《|》$/gu, '') === '渡口来信' &&
      first.deliveryClassification?.structure.kind === 'single' &&
      first.deliveryClassification.structure.targetDurationSeconds === 600 &&
      first.deliveryClassification.aspectRatio === '9:16' &&
      first.deliveryClassification.language === 'zh-CN' &&
      first.deliveryClassification.privacy === 'cloud-allowed' &&
      first.deliveryClassification.quality === 'premium',
    initialBrief:
      first?.creativeBrief?.content.genre.includes('家庭') === true &&
      JSON.stringify(first?.creativeBrief?.content).includes('克制') &&
      first?.creativeBrief?.content.exclusions.includes('失忆') === true,
    updatedSameProject:
      last?.projectId === projectId &&
      last?.name.replace(/^《|》$/gu, '') === '渡口的来信' &&
      last.deliveryClassification?.structure.kind === 'single' &&
      last.deliveryClassification.structure.targetDurationSeconds === 480 &&
      last.deliveryClassification.aspectRatio === '16:9',
    briefPreserved:
      snapshots.length === 2 &&
      JSON.stringify(first?.creativeBrief) === JSON.stringify(last?.creativeBrief),
    finalAnswers:
      runIds.length === 2 &&
      runIds.every((id) =>
        caseEvents.some(
          (event) =>
            event.type === 'message.completed' &&
            event.runId === id &&
            event.text.trim().length > 0,
        ),
      ),
  };
  return {
    sessionId,
    projectId,
    messages,
    runIds,
    snapshots,
    checks,
    failure,
    passed: Object.values(checks).every(Boolean),
    tools: caseEvents.filter(
      (event) => event.type === 'tool.started' || event.type === 'tool.completed',
    ),
  };
}
