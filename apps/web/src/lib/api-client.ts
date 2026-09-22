import { Value, type Static, type TSchema } from '@narrativeos/contracts/common';
let csrf = '';
export const SESSION_EXPIRED_MESSAGE = '网页连接已失效，尚未重新读取作品。请通过 NarrativeOS 的 open 命令重新打开网页。';
const sessionExpiredListeners = new Set<() => void>();
export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => { sessionExpiredListeners.delete(listener); };
}
function expiredSession(): Error {
  csrf = '';
  for (const listener of sessionExpiredListeners) listener();
  return new Error(SESSION_EXPIRED_MESSAGE);
}
async function request(path: string, options?: RequestInit): Promise<Response> {
  try { return await fetch(path, options); }
  catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error('暂时无法连接本机服务，请确认服务正在运行，稍后刷新重试。');
  }
}
export async function initializeSession(): Promise<void> {
  const params = new URLSearchParams(location.hash.slice(1));
  const code = params.get('bootstrap');
  if (code) history.replaceState(null, '', location.pathname + location.search);
  const response = code ? await request('/api/session/exchange', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }) : await request('/api/session');
  if (!response.ok) throw new Error('请通过 NarrativeOS 的 open 命令重新打开网页。登录链接只能使用一次。');
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('csrf' in data) || typeof data.csrf !== 'string') throw new Error('网页会话未能建立，请重新打开。');
  csrf = data.csrf;
}
export async function api<T extends TSchema>(path: string, input: unknown, schema: T, signal?: AbortSignal): Promise<Static<T>> {
  const response = await request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-narrativeos-csrf': csrf }, body: JSON.stringify(input), ...(signal ? { signal } : {}) });
  if (response.status === 401) throw expiredSession();
  let data: unknown;
  try { data = await response.json(); } catch { throw new Error('服务返回异常，请稍后重试。'); }
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data && data.error && typeof data.error === 'object' && 'message' in data.error ? data.error.message : undefined;
    throw new Error(typeof message === 'string' ? message : '服务暂时无法完成操作。');
  }
  if (!Value.Check(schema, data)) throw new Error('服务返回格式异常，请刷新后重试。');
  return data;
}
