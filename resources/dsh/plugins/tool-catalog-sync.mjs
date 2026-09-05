import { clearTimeout, setTimeout } from 'node:timers';

// Do not finish discovery until the advertised native definitions are present
// in the caller's actual runtime registry, including stateless MCP refreshes.
export const name = 'narrativeos-tool-catalog-sync';
export const inject = ['tools'];

export async function apply(ctx) {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    if (
      result.isError ||
      !['mcp__narrativeos__skill_activate_', 'mcp__narrativeos__tool_load_'].some((prefix) =>
        exec.name.startsWith(prefix),
      )
    )
      return next();
    const catalog = result.value?.structuredContent;
    if (!Array.isArray(catalog?.callableTools)) return next();
    const names = catalog.callableTools.map((tool) => tool.callableName);
    if (
      !names.every(
        (name) => typeof name === 'string' && /^mcp__narrativeos__[A-Za-z0-9_-]+$/u.test(name),
      )
    ) {
      return {
        kind: 'block',
        feedback: [{ type: 'text', text: '工具激活返回了无效目录，请停止操作。' }],
      };
    }
    const ready = await waitForCatalog(ctx, names, exec.agent, exec.signal);
    if (!ready) {
      return {
        kind: 'block',
        feedback: [
          {
            type: 'text',
            text: JSON.stringify({
              code: 'TOOL_CATALOG_NOT_READY',
              message: '工具目录尚未同步完成，本轮已停止，请重新发送消息。',
              retryable: false,
            }),
          },
        ],
      };
    }
    return next();
  });
}

export function waitForCatalog(ctx, names, agent, signal, timeoutMs = 5000) {
  const ready = () => names.every((name) => ctx.tools.get(name, agent) !== undefined);
  if (signal.aborted) return Promise.resolve(false);
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let dispose = () => {};
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      dispose();
      signal.removeEventListener('abort', aborted);
      resolve(value);
    };
    const aborted = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    dispose = ctx.on('tools/change', () => {
      if (ready()) finish(true);
    });
    signal.addEventListener('abort', aborted, { once: true });
    // Cover changes or cancellation that occurred while installing listeners.
    if (signal.aborted) finish(false);
    else if (ready()) finish(true);
  });
}
