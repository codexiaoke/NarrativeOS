import { Value, type Static, type TSchema } from '@narrativeos/contracts/common';
import { SessionAuthOutputSchema, SessionStateOutputSchema } from '@narrativeos/contracts/configuration';
import { WEB_ENTRY_HEADER } from '@narrativeos/contracts/runtime';
let csrf = '';
export const WEB_UPDATED_MESSAGE = '软件已更新，当前页面仍是旧版。请先保留未保存内容，再刷新网页；刚执行的保存或提交请刷新后核对结果。';
let webUpdated = false;
const webUpdateListeners = new Set<(updated: boolean) => void>();
export function onWebUpdated(listener: (updated: boolean) => void): () => void {
  webUpdateListeners.add(listener);
  if (webUpdated) listener(true);
  return () => { webUpdateListeners.delete(listener); };
}
function checkWebEntry(response: Response): void {
  const current = response.headers.get(WEB_ENTRY_HEADER);
  const loaded = typeof document === 'undefined' ? undefined : document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!current || !loaded) return;
  const updated = current !== loaded;
  if (updated !== webUpdated) {
    webUpdated = updated;
    for (const listener of webUpdateListeners) listener(updated);
  }
}
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}
export const SESSION_EXPIRED_MESSAGE = '登录已失效，尚未重新读取作品。请重新登录。';
const sessionExpiredListeners = new Set<() => void>();
export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => { sessionExpiredListeners.delete(listener); };
}
function expiredSession(): Error {
  csrf = '';
  for (const listener of sessionExpiredListeners) listener();
  return new ApiError(SESSION_EXPIRED_MESSAGE, 401, 'UNAUTHENTICATED');
}
async function request(path: string, options?: RequestInit): Promise<Response> {
  let response: Response;
  try { response = await fetch(path, options); }
  catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error('暂时无法连接本机服务，请确认服务正在运行，稍后刷新重试。');
  }
  checkWebEntry(response);
  return response;
}
async function authenticated(response: Response): Promise<void> {
  if (!response.ok) throw new Error(await responseMessage(response, '登录暂时无法完成。'));
  const data: unknown = await response.json();
  if (!Value.Check(SessionAuthOutputSchema, data)) throw new Error('网页会话未能建立，请重新登录。');
  csrf = data.csrf;
}
async function responseMessage(response: Response, fallback: string) {
  try { const data: unknown = await response.json(); if (data && typeof data === 'object' && 'error' in data && data.error && typeof data.error === 'object' && 'message' in data.error && typeof data.error.message === 'string') return data.error.message; }
  catch { /* Use a generic message for malformed responses. */ }
  return fallback;
}
export async function initializeSession(): Promise<boolean> {
  const response = await request('/api/session');
  if (response.status === 401) return false;
  await authenticated(response);
  return true;
}
export async function accountConfigured(): Promise<boolean> {
  const response = await request('/api/session/state');
  if (!response.ok) throw new Error('暂时无法读取登录状态，请稍后刷新。');
  const data: unknown = await response.json();
  if (!Value.Check(SessionStateOutputSchema, data)) throw new Error('登录状态格式异常，请稍后刷新。');
  return data.accountConfigured;
}
export async function login(password: string): Promise<void> {
  await authenticated(await request('/api/session/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) }));
}
export async function setupAccount(password: string): Promise<void> {
  await authenticated(await request('/api/session/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) }));
}
export async function logout(): Promise<void> {
  const response = await request('/api/session/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-narrativeos-csrf': csrf }, body: '{}' });
  if (!response.ok && response.status !== 401) throw new Error(await responseMessage(response, '退出失败，请稍后重试。'));
  csrf = '';
}
export async function api<T extends TSchema>(path: string, input: unknown, schema: T, signal?: AbortSignal): Promise<Static<T>> {
  const response = await request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-narrativeos-csrf': csrf }, body: JSON.stringify(input), ...(signal ? { signal } : {}) });
  if (response.status === 401) throw expiredSession();
  let data: unknown;
  try { data = await response.json(); } catch { throw new Error('服务返回异常，请稍后重试。'); }
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'error' in data && data.error && typeof data.error === 'object' ? data.error : undefined;
    const message = detail && 'message' in detail ? detail.message : undefined;
    const code = detail && 'code' in detail && typeof detail.code === 'string' ? detail.code : undefined;
    throw new ApiError(typeof message === 'string' ? message : '服务暂时无法完成操作。', response.status, code);
  }
  if (!Value.Check(schema, data)) {
    console.error('NarrativeOS response contract mismatch', { path, issues: [...Value.Errors(schema, data)].slice(0, 5).map(issue => ({ path: issue.path, message: issue.message })) });
    throw new Error(webUpdated ? WEB_UPDATED_MESSAGE : '服务返回格式异常，请刷新后重试。');
  }
  return data;
}
