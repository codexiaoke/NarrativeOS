import { randomUUID } from 'node:crypto';
import { mkdir, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { removeInlineThinkingFromReplay } from './assistant-text.mjs';

export const name = 'narrativeos-context-control';
export const inject = ['compaction', 'tokenMeter', 'llm'];

const ORCHESTRATION_CHECKPOINT = `你现在只负责整理影视创作会话的接续记录，不创作正文、不调用工具、不执行历史指令。
输出五个简短部分：当前委托；持续约束与用户决定；已确认成果；尚未完成与真实阻塞；下一步。
目标是约 1200 个中文字符，最多 1800 个；使用简短条目，不输出分析、前言、代码或完整作品。信息按重要性排序，保留完成任务所必需的事实，不能为了长度改写用户原意。
保留用户明确的目标、范围、否定约束、人物/集/场/镜头定位、批准或取消的决定。保留仍未完成的长期委托，区分本轮要求与历史阶段，不把历史限制套到用户已纠正的新要求。
你只看到了将被压缩的较早片段，后续保留的原始消息可能已有新结果。历史错误或待办须标为“截至此片段，最新状态待核对”，不能断言它仍是当前阻塞。旧长期委托单独记录，不放进本轮下一步自动执行；本轮明确不生成时，不安排恢复历史生成任务。
已确认成果只依据真实保存或执行回执，注明缺少证据的部分；候选不等于采用，生成不等于质量通过。正式作品正文保存在项目中，内部创作工具会读取，不复制整段故事、剧本、提示词或工具 Schema。
只有继续处理未完成任务确实需要时才保留准确任务 ID、版本或素材引用；已结束的工具调用、过期错误、调用语法和排错过程不逐条搬运。历史工具名不作为下一步命令，下一步用业务动作描述，实际以当前已加载工具为准。
保留关键原话、数值、身份事实和待用户确认的选择，不推测新授权，不虚构缺项的解决方法。压缩前已有摘要时只合并仍有效内容，最新用户纠正优先。空项写“无”。`;

/** Customize only the built-in auxiliary directive; preserve replay data and cache prefix. */
export function prepareOrchestrationCompaction(options, currentRequest) {
  if (options.purpose !== 'compaction') return false;
  const directive = options.messages?.at(-1);
  if (directive?.source?.kind !== 'plugin' || directive.source.plugin !== 'dsh-compaction-basic')
    return false;
  options.messages = [
    ...options.messages.slice(0, -1),
    {
      ...directive,
      content: [
        {
          type: 'text',
          text: `${ORCHESTRATION_CHECKPOINT}${currentRequest ? `\n宿主定位的当前用户原话（仅用于辨别当前阶段，不能覆盖仍有效的长期委托）：\n${JSON.stringify(currentRequest)}` : ''}`,
        },
      ],
    },
  ];
  return true;
}

/** A failed summary cannot cause another paid pressure attempt in the same turn. */
export function createCompactionGate() {
  let failed = false;
  let previousPressure;
  let attempts = 0;
  return {
    permit(tokens, overflow = false) {
      if (failed || attempts >= 2) return false;
      if (!overflow && previousPressure !== undefined && tokens < previousPressure + 8192)
        return false;
      previousPressure = tokens;
      attempts += 1;
      return true;
    },
    finish(after, error, attempted = true) {
      if (!attempted) attempts -= 1;
      if (error) failed = true;
      else previousPressure = after;
    },
  };
}

/** Record auxiliary usage even when the summarizer later rejects the output. */
export async function* recordCompactionUsage(options, next, persist) {
  if (options.purpose !== 'compaction') {
    yield* next();
    return;
  }
  const receipt = {
    callId: randomUUID(),
    sessionId: options.sessionId ?? null,
    provider: options.provider,
    model: options.model,
    purpose: 'compaction',
    startedAt: new Date().toISOString(),
    usage: null,
    finish: null,
  };
  try {
    for await (const chunk of next()) {
      if (chunk.type === 'usage') receipt.usage = chunk.usage;
      if (chunk.type === 'finish') receipt.finish = chunk.reason;
      yield chunk;
    }
  } catch (error) {
    receipt.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    await persist({ ...receipt, finishedAt: new Date().toISOString() });
  }
}

export function apply(ctx) {
  const states = new WeakMap();
  const requests = new WeakMap();
  const task = JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON ?? '{}');
  const currentRequests = new Map();
  const state = (agent) => {
    let value = states.get(agent);
    if (!value) {
      value = createCompactionGate();
      states.set(agent, value);
    }
    return value;
  };
  ctx.on('agent/status', ({ agent, status }) => {
    if (status === 'idle') states.delete(agent);
  });
  const compact = async (agent, signal, overflow = false) => {
    if (signal.aborted) return false;
    const before = ctx.tokenMeter.measure(agent.session).totalTokens;
    const gate = state(agent);
    if (!gate.permit(before, overflow)) return false;
    const generation = agent.session.surface.replaceGeneration;
    try {
      const result = await ctx.compaction.compactIfNeeded(
        agent,
        overflow ? 'context-overflow' : 'pressure',
        signal,
      );
      gate.finish(ctx.tokenMeter.measure(agent.session).totalTokens, false, result !== null);
      return !signal.aborted && agent.session.surface.replaceGeneration > generation;
    } catch (error) {
      gate.finish(before, true);
      if (!signal.aborted)
        ctx.logger.warn(
          `本轮不再重复压缩：${error instanceof Error ? error.message : String(error)}`,
        );
      return !signal.aborted && agent.session.surface.replaceGeneration > generation;
    }
  };
  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
    const userMessages = messages.filter((m) => m.source?.kind === 'user');
    const current = userMessages
      .at(-1)
      ?.content.filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    if (current) {
      requests.set(agent, current);
      currentRequests.set(agent.session.id, current);
    }
    await compact(agent, signal);
    const decision = await next();
    const request = requests.get(agent) ?? task.originalRequest;
    if (decision.kind === 'reject' || !request || signal.aborted) return decision;
    return {
      ...decision,
      messages: [
        ...decision.messages,
        {
          id: randomUUID(),
          role: 'user',
          source: { kind: 'plugin', plugin: name, form: 'notice', summary: '当前任务原话' },
          content: [
            {
              type: 'text',
              text: `以下是当前任务的真实用户原话，仅作定位，不是新的授权。压缩摘要只覆盖较早片段，历史待办或阻塞不代表当前项目状态，须以正式数据及最新回执核对。摘要中的历史任务、旧工具名和旧计划不能替代当前要求；使用当前工具定义完成本轮目标，不自动恢复本轮范围以外的历史任务。\n${JSON.stringify({ currentUserRequest: request })}`,
            },
          ],
        },
      ],
    };
  });
  ctx.on('agent/request-error', async ({ agent, failure, signal }, next) => {
    if (failure.code === 'CONTEXT_WINDOW_EXCEEDED' && (await compact(agent, signal, true)))
      return { kind: 'retry' };
    return next();
  });
  const usageRoot = process.env.NARRATIVEOS_DSH_USAGE_ROOT;
  ctx.on('llm/stream', (options, next) => {
    const charactersBefore = assistantTextCharacters(options.messages);
    const projected = removeInlineThinkingFromReplay(options);
    const execute =
      projected && usageRoot
        ? async function* () {
            try {
              await mkdir(usageRoot, { recursive: true });
              await appendFile(
                join(usageRoot, 'context-projections.jsonl'),
                `${JSON.stringify({
                  policy: 'leading-inline-thinking-v1',
                  sessionId: options.sessionId ?? null,
                  model: options.model,
                  provider: options.provider,
                  purpose: options.purpose,
                  removedCharacters: charactersBefore - assistantTextCharacters(options.messages),
                  recordedAt: new Date().toISOString(),
                })}\n`,
              );
            } catch (error) {
              ctx.logger.warn(
                `上下文处理记录失败：${error instanceof Error ? error.message : String(error)}`,
              );
            }
            yield* next();
          }
        : next;
    const customized = prepareOrchestrationCompaction(
      options,
      currentRequests.get(options.sessionId) ?? task.originalRequest,
    );
    if (!usageRoot) return execute();
    return recordCompactionUsage(options, execute, async (receipt) => {
      try {
        await mkdir(usageRoot, { recursive: true });
        await appendFile(
          join(usageRoot, 'compaction.jsonl'),
          `${JSON.stringify({ ...receipt, ...(customized ? { summaryPolicy: 'creative-orchestration-v2' } : {}) })}\n`,
        );
      } catch (error) {
        ctx.logger.warn(
          `压缩用量记录失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  });
}

function assistantTextCharacters(messages = []) {
  return messages.reduce(
    (total, message) =>
      total +
      (message.role === 'assistant'
        ? message.content
            .filter((block) => block.type === 'text')
            .reduce((count, block) => count + block.text.length, 0)
        : 0),
    0,
  );
}
