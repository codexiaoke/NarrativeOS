import { randomUUID } from 'node:crypto';
import { mkdir, appendFile } from 'node:fs/promises';
import { join } from 'node:path';

export const name = 'narrativeos-context-control';
export const inject = ['compaction', 'tokenMeter', 'llm'];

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
    if (current) requests.set(agent, current);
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
              text: `以下是当前任务的真实用户原话，仅作定位，不是新的授权。压缩摘要中的历史任务、旧工具名和旧计划不能替代它；使用当前工具定义完成本轮目标。\n${JSON.stringify({ currentUserRequest: request })}`,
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
  if (usageRoot)
    ctx.on('llm/stream', (options, next) =>
      recordCompactionUsage(options, next, async (receipt) => {
        try {
          await mkdir(usageRoot, { recursive: true });
          await appendFile(join(usageRoot, 'compaction.jsonl'), `${JSON.stringify(receipt)}\n`);
        } catch (error) {
          ctx.logger.warn(
            `压缩用量记录失败：${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );
}
