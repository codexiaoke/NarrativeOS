import { randomUUID, createHash } from 'node:crypto';

/** Stop repeated identical failures, not legitimate edits or successful work. */
export function createFailureTracker() {
  let previous;
  let repeats = 0;
  return (exec, result) => {
    if (!result.isError) {
      previous = undefined;
      repeats = 0;
      return false;
    }
    const normalize = (value) => {
      if (Array.isArray(value)) return value.map(normalize);
      if (!value || typeof value !== 'object') return value;
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !['changeKey', 'instruction'].includes(key))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => [key, normalize(value)]),
      );
    };
    const error =
      result.error instanceof Error ? result.error.message : (result.error ?? result.content);
    const errorText = typeof error === 'string' ? error : JSON.stringify(error);
    const connectionUnavailable =
      errorText.includes('SERVICE_UNAVAILABLE') && errorText.includes('CONNECTION_FAILED');
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          exec.name,
          connectionUnavailable ? 'any-connection' : normalize(exec.arguments),
          connectionUnavailable ? 'SERVICE_UNAVAILABLE/CONNECTION_FAILED' : error,
        ]),
      )
      .digest('hex');
    repeats = key === previous ? repeats + 1 : 1;
    previous = key;
    return repeats >= (connectionUnavailable ? 2 : 3);
  };
}

export const name = 'narrativeos-task-control';
export const inject = ['tools'];

/** Completion evidence belongs to the task, never to a selected writing skill. */
export function createCompletionTracker(config) {
  const expected = new Set(config.completionTools);
  let requiredCurrentToolInvoked = false;
  let saved = false;
  let checked = false;
  let timingReviewPending = false;
  let blockedByScope = false;
  let automaticRepairStopped = false;
  let pendingFailure = false;
  let unavailableTool;
  let researchSucceeded = false;
  let reminders = 0;
  return {
    observe(toolName, result) {
      if (toolName === config.requiredCurrentTool) requiredCurrentToolInvoked = true;
      if ((toolName === 'web_search' || toolName === 'web_fetch') && !result.isError) {
        researchSucceeded = true;
      }
      if (expected.has(toolName)) {
        pendingFailure = result.isError;
        if (!result.isError) {
          saved = true;
          checked = false;
          timingReviewPending = false;
          blockedByScope = false;
          automaticRepairStopped = false;
          unavailableTool = undefined;
        }
      }
      if (result.isError) {
        const error =
          result.error instanceof Error ? result.error.message : (result.error ?? result.content);
        const errorText = typeof error === 'string' ? error : JSON.stringify(error);
        if (/unknown tool/iu.test(errorText)) unavailableTool = toolName;
      }
      if (
        (toolName === config.qualityTool || config.integratedQualityTools?.includes(toolName)) &&
        !result.isError
      ) {
        const value = result.value?.structuredContent;
        automaticRepairStopped =
          saved &&
          config.integratedQualityTools?.includes(toolName) &&
          value?.automaticRepairStopped === true &&
          value?.episodeAccepted === false;
        blockedByScope =
          saved &&
          value?.blockedByScope === true &&
          value?.sourceReviewRequired === true &&
          value?.episodeAccepted === false;
        checked =
          saved &&
          value?.episodeAccepted === true &&
          value.acceptanceScope === 'literary_draft' &&
          value.editorial?.durationSupport === 'supported';
        timingReviewPending =
          saved &&
          value?.acceptanceScope === 'literary_draft' &&
          value.episodeAccepted === false &&
          value.timingReviewPending === true &&
          value.repairRequired === false &&
          value.editorial?.durationSupport === 'uncertain';
      }
    },
    reminder() {
      const researchSatisfied = !config.researchRequired || researchSucceeded;
      const writeSatisfied =
        expected.size === 0 ||
        (saved &&
          !pendingFailure &&
          (!config.qualityTool ||
            checked ||
            timingReviewPending ||
            blockedByScope ||
            automaticRepairStopped));
      const currentToolSatisfied =
        config.requiredCurrentTool === undefined || requiredCurrentToolInvoked;
      if (writeSatisfied && researchSatisfied && currentToolSatisfied) return undefined;
      // Direct execution requests may inherit old receipts in the conversation.
      // Never let reminder exhaustion turn that stale history into current-turn
      // completion evidence. The host step budget remains the bounded fail-safe.
      if (currentToolSatisfied && reminders >= config.maxRecoveries) return undefined;
      reminders += 1;
      const missing = !currentToolSatisfied
        ? `用户要求本轮实际执行，但尚未调用 ${config.requiredCurrentTool}。历史失败、旧回执、状态读取或其他工具都不能替代本轮调用。现在直接调用该入口一次，再只依据它的本轮最新回执继续。`
        : !researchSatisfied
          ? saved
            ? '已保存明确的项目修改，但用户询问的外部事实尚未通过 web_search 或 web_fetch 核实。请先检索可靠来源，再回答事实问题；不要用模型记忆代替检索。'
            : '用户询问的外部事实尚未通过 web_search 或 web_fetch 核实。请先检索可靠来源，再继续依赖该事实的保存或回答。'
          : pendingFailure
            ? '上一次目标保存失败，请依据具体错误修正同一草稿或操作。'
            : unavailableTool && config.preferredCompletionTool
              ? `刚才调用的 ${unavailableTool} 是本回合不存在的历史工具名，没有执行任何业务操作。当前任务的准确入口是 ${config.preferredCompletionTool}；直接调用它，不要再查询 tool.describe、猜测别名或引用旧回合状态。`
              : config.preferredCompletionTool
                ? `当前目标尚未通过 ${config.preferredCompletionTool} 成功提交。直接调用这个本回合已加载的准确入口，不要先读取状态、查询 tool.describe 或引用旧回合的 blocked、repeatedDispatch 和失败结论。`
                : saved
                  ? '目标剧本已保存，但保存后质量检查尚未通过。请检查实际版本并修复剩余问题。'
                  : '当前目标尚无成功提交记录。请实际完成目标内容并保存，不能仅复述计划。';
      const productionRecovery = config.productionStartingStage
        ? `本轮是新的制作委托，历史任务的停止状态不能替代本轮调用。调用时从当前用户原话定位集场，restartFrom 使用 ${config.productionStartingStage}，省略 instruction，让宿主保留真实原话并创建本轮任务。`
        : '';
      return {
        id: randomUUID(),
        role: 'user',
        source: { kind: 'plugin', plugin: name, form: 'notice', summary: '继续完成当前任务' },
        content: [
          {
            type: 'text',
            text: `这是宿主对同一任务的完成检查，不是新的用户要求，不扩大授权。\n当前目标：${config.objective}\n${missing}${productionRecovery ? `\n${productionRecovery}` : ''}\n只有本回合准确入口返回的最新结果才能证明当前任务阻塞；如果它因缺少用户决定、外部服务或不可修复错误而失败，请说明该最新结果中的具体缺项，不要编造成功。`,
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
  const steps = new WeakMap();
  if (Number.isInteger(config.maxModelSteps) && config.maxModelSteps > 0) {
    ctx.on('agent/pre-step', async ({ agent }, next) => {
      const count = (steps.get(agent) ?? 0) + 1;
      steps.set(agent, count);
      if (count > config.maxModelSteps) {
        agent.cancel({ kind: 'hook', reason: 'narrativeos-model-step-budget-exceeded' });
        return { kind: 'reject' };
      }
      return next();
    });
  }
  const failures = new WeakMap();
  const tracker = (agent) => {
    let value = trackers.get(agent);
    if (!value) {
      value = createCompletionTracker(config);
      trackers.set(agent, value);
    }
    return value;
  };
  ctx.on('tools/result', (exec, result) => {
    if (!exec.agent) return;
    tracker(exec.agent).observe(exec.name, result);
    let failed = failures.get(exec.agent);
    if (!failed) {
      failed = createFailureTracker();
      failures.set(exec.agent, failed);
    }
    if (failed(exec, result))
      exec.agent.cancel({ kind: 'hook', reason: 'narrativeos-repeated-identical-tool-failure' });
  });
  // This hook is awaited before the turn closes. Steering carries plugin
  // provenance and continues the same user turn, including after compaction.
  ctx.on('agent/turn-stopping', ({ agent, signal }) => {
    if (signal.aborted) return;
    const reminder = tracker(agent).reminder();
    if (reminder) agent.steer(reminder);
  });
}
