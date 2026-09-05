import { randomUUID } from 'node:crypto';

export const name = 'narrativeos-task-control';
export const inject = ['tools'];

/** Completion evidence belongs to the task, never to a selected writing skill. */
export function createCompletionTracker(config) {
  const expected = new Set(config.completionTools);
  let saved = false;
  let checked = false;
  let pendingFailure = false;
  let reminders = 0;
  return {
    observe(toolName, result) {
      if (expected.has(toolName)) {
        pendingFailure = result.isError;
        if (!result.isError) {
          saved = true;
          checked = false;
        }
      }
      if (toolName === config.qualityTool && !result.isError) {
        const value = result.value?.structuredContent;
        checked = saved && value?.episodeAccepted === true;
      }
    },
    reminder() {
      if (expected.size === 0 || (saved && !pendingFailure && (!config.qualityTool || checked)))
        return undefined;
      if (reminders >= config.maxRecoveries) return undefined;
      reminders += 1;
      const missing = pendingFailure
        ? '上一次目标保存失败，请依据具体错误修正同一草稿或操作。'
        : saved
          ? '目标剧本已保存，但保存后质量检查尚未通过。请检查实际版本并修复剩余问题。'
          : '当前目标尚无成功提交记录。请实际完成目标内容并保存，不能仅复述计划。';
      return {
        id: randomUUID(),
        role: 'user',
        source: { kind: 'plugin', plugin: name, form: 'notice', summary: '继续完成当前任务' },
        content: [
          {
            type: 'text',
            text: `这是宿主对同一任务的完成检查，不是新的用户要求，不扩大授权。\n当前目标：${config.objective}\n${missing}\n如果因缺少用户决定、外部服务或不可修复错误而无法继续，请准确说明实际已完成内容和具体缺项；不要编造成功。`,
          },
        ],
      };
    },
  };
}

export function apply(ctx) {
  const raw = process.env.NARRATIVEOS_TASK_CONTROL_JSON;
  if (!raw) return;
  const config = JSON.parse(raw);
  if (!Array.isArray(config.completionTools) || typeof config.objective !== 'string')
    throw new Error('Invalid NarrativeOS task completion contract.');
  const trackers = new WeakMap();
  const tracker = (agent) => {
    let value = trackers.get(agent);
    if (!value) {
      value = createCompletionTracker(config);
      trackers.set(agent, value);
    }
    return value;
  };
  ctx.on('tools/result', (exec, result) => {
    if (exec.agent) tracker(exec.agent).observe(exec.name, result);
  });
  // This hook is awaited before the turn closes. Steering carries plugin
  // provenance and continues the same user turn, including after compaction.
  ctx.on('agent/turn-stopping', ({ agent, signal }) => {
    if (signal.aborted) return;
    const reminder = tracker(agent).reminder();
    if (reminder) agent.steer(reminder);
  });
}
