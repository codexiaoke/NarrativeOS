/**
 * The M3 state-repair comparison requires reasoning for cut semantics. "low"
 * uses the official endpoint's adaptive thinking; it is not a token limit.
 * Keep explicit caller choices and all untested models/endpoints unchanged.
 */
export function modelForShotStateRepair<
  T extends {
    readonly id: string;
    readonly baseUrl: string;
    readonly reasoningEffort?: string;
  },
>(model: T): T | (T & { readonly reasoningEffort: 'low' }) {
  if (model.id !== 'MiniMax-M3' || model.reasoningEffort !== undefined) return model;
  const url = new URL(model.baseUrl);
  if (
    url.protocol !== 'https:' ||
    !['api.minimax.cn', 'api.minimaxi.com', 'api.minimax.io'].includes(url.hostname) ||
    url.pathname.replace(/\/$/u, '') !== '/v1'
  )
    return model;
  return { ...model, reasoningEffort: 'low' };
}
