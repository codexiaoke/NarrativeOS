import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginAgentPlist, usesLoginAgent } from '../../apps/cli/src/runtime/login-agent.js';

test('登录启动项只适用于默认实例，参数保留路径边界并定时检查服务', () => {
  const xml = loginAgentPlist('/path with spaces/node', '/a&b/launcher.mjs', '/logs/<agent>.log');
  assert.match(xml, /<key>RunAtLoad<\/key><true\/>/);
  assert.match(xml, /<key>StartInterval<\/key><integer>60<\/integer>/);
  assert.match(xml, /<string>\/a&amp;b\/launcher\.mjs<\/string>/);
  assert.match(xml, /<string>\/logs\/&lt;agent&gt;\.log<\/string>/);
  assert.equal(usesLoginAgent('/tmp/isolated-acceptance'), false);
});
