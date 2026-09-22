import { Value, type Static, type TSchema } from '@narrativeos/contracts/common';
let csrf = '';
export async function initializeSession(): Promise<void> {
  const params = new URLSearchParams(location.hash.slice(1));
  const code = params.get('bootstrap');
  if (code) history.replaceState(null, '', location.pathname + location.search);
  const response = code ? await fetch('/api/session/exchange', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }) : await fetch('/api/session');
  if (!response.ok) throw new Error('请通过 NarrativeOS 的 open 命令重新打开网页。登录链接只能使用一次。');
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('csrf' in data) || typeof data.csrf !== 'string') throw new Error('网页会话未能建立，请重新打开。');
  csrf = data.csrf;
}
export async function api<T extends TSchema>(path: string, input: unknown, schema: T, signal?: AbortSignal): Promise<Static<T>> {
  const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-narrativeos-csrf': csrf }, body: JSON.stringify(input), ...(signal ? { signal } : {}) });
  let data: unknown;
  try { data = await response.json(); } catch { throw new Error('服务返回异常，请稍后重试。'); }
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data && data.error && typeof data.error === 'object' && 'message' in data.error ? data.error.message : undefined;
    throw new Error(typeof message === 'string' ? message : '服务暂时无法完成操作。');
  }
  if (!Value.Check(schema, data)) throw new Error('服务返回格式异常，请刷新后重试。');
  return data;
}
