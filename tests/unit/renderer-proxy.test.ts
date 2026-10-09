import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rendererProxyEnvironment } from '../../apps/cli/src/runtime/network.js';

test('FFmpeg 下载继承显式代理并处理 macOS 系统 HTTP 代理，不修改全局环境', () => {
  const configured = { HTTPS_PROXY: 'http://user:pass@proxy.example:8080', marker: 'retained' };
  assert.deepEqual(rendererProxyEnvironment(configured, 'HTTPSEnable : 1\nHTTPSProxy : elsewhere\nHTTPSPort : 9999'), { ...configured, https_proxy: configured.HTTPS_PROXY });
  assert.equal(configured.HTTPS_PROXY, 'http://user:pass@proxy.example:8080');
  assert.equal(rendererProxyEnvironment({}, '<dictionary> {\n HTTPSEnable : 1\n HTTPSProxy : 127.0.0.1\n HTTPSPort : 7897\n}').https_proxy, 'http://127.0.0.1:7897');
  assert.equal(rendererProxyEnvironment({}, 'HTTPEnable : 1\nHTTPProxy : ::1\nHTTPPort : 8080').https_proxy, 'http://[::1]:8080');
});
test('不执行 PAC，未启用、非法地址和端口保留原环境', () => {
  for (const state of ['HTTPSEnable : 0\nHTTPSProxy : host\nHTTPSPort : 7897', 'ProxyAutoConfigEnable : 1\nProxyAutoConfigURLString : https://example.com/x.pac', 'HTTPSEnable : 1\nHTTPSProxy : user@host\nHTTPSPort : 80', 'HTTPSEnable : 1\nHTTPSProxy : host\nHTTPSPort : 99999'])
    assert.deepEqual(rendererProxyEnvironment({ marker: 'original' }, state), { marker: 'original' });
});
