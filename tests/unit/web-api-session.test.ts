import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Type } from '@narrativeos/contracts/common';
import { api, initializeSession, login, onSessionExpired, SESSION_EXPIRED_MESSAGE } from '../../apps/web/src/lib/api-client.js';

test('固定登录页允许会话失效后重新输入密码，并使用新 CSRF 读取作品', async t => {
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input); paths.push(path);
    if (path === '/api/session') return new Response('', { status: 401 });
    if (path === '/api/session/login') {
      assert.equal(JSON.parse(String(init?.body)).password, 'local-test-password');
      return Response.json({ csrf: 'new-session-csrf' });
    }
    assert.equal(init?.headers && (init.headers as Record<string, string>)['x-narrativeos-csrf'], 'new-session-csrf');
    return Response.json({});
  });
  assert.equal(await initializeSession(), false);
  await login('local-test-password');
  await api('/api/projects/list', {}, Type.Object({}));
  assert.deepEqual(paths, ['/api/session', '/api/session/login', '/api/projects/list']);
});

test('页面读取失去认证时通知所有已挂载入口，撤销订阅后不再通知', async t => {
  // A proxy may return HTML for a 401; authentication state must still be cleared.
  t.mock.method(globalThis, 'fetch', async () => new Response('Sign in', { status: 401 }));
  let notifications = 0;
  const unsubscribe = onSessionExpired(() => { notifications++; });
  try {
    await assert.rejects(api('/api/projects/list', {}, Type.Object({})), { message: SESSION_EXPIRED_MESSAGE });
    assert.equal(notifications, 1);
    unsubscribe();
    await assert.rejects(api('/api/context/read', {}, Type.Object({})), { message: SESSION_EXPIRED_MESSAGE });
    assert.equal(notifications, 1);
  } finally { unsubscribe(); }
});

test('项目权限不足和普通服务故障不会误撤销网页连接', async t => {
  let status = 403;
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: { message: '无法读取这个项目' } }), { status }));
  let notifications = 0;
  const unsubscribe = onSessionExpired(() => { notifications++; });
  try {
    for (status of [403, 503]) await assert.rejects(api('/api/projects/open', {}, Type.Object({})), { message: '无法读取这个项目' });
    assert.equal(notifications, 0);
  } finally { unsubscribe(); }
});

test('网络失败使用中文提示，主动取消请求仍保留 AbortError', async t => {
  let failure = new TypeError('Failed to fetch');
  t.mock.method(globalThis, 'fetch', async () => { throw failure; });
  await assert.rejects(api('/api/projects/list', {}, Type.Object({})), { message: '暂时无法连接本机服务，请确认服务正在运行，稍后刷新重试。' });
  failure = new DOMException('Cancelled', 'AbortError');
  await assert.rejects(api('/api/context/read', {}, Type.Object({})), error => error === failure);
});
