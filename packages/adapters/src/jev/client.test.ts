import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJevProvider } from './client.js';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const config = { ...defaultApplicationConfig().jev, apiKey: 'test-only-secret' };
const input = { state: '先讨论人物，不要写完整故事。', question: { instructions: '用户希望讨论还是成稿？', options: { discuss: '讨论', draft: '成稿' } } };
const response = { model: 'jev-test', answers: { assessment: { type: 'choice', choice: 'discuss', probabilities: { discuss: 0.98, draft: 0.02 }, confidence: 0.95 } }, usage: { input_tokens: 12, output_tokens: 8 } };
function fakeFetch(fn: (init: RequestInit | undefined) => Response | Promise<Response>): typeof fetch {
  return (async (_url, init) => fn(init)) as typeof fetch;
}
test('缺少密钥不发请求；合法报文映射返回真实模型与概率', async () => {
  let calls = 0;
  const transport = fakeFetch(init => { calls++; assert.equal(init?.redirect, 'error'); assert.equal(JSON.parse(String(init?.body)).questions.assessment.type, 'choice'); return Response.json(response); });
  assert.equal((await createJevProvider({ ...config, apiKey: '' }, { fetch: transport }).evaluate(input)).status, 'unavailable');
  assert.equal(calls, 0);
  const result = await createJevProvider(config, { fetch: transport }).evaluate(input);
  assert.equal(result.status, 'answered');
  if (result.status === 'answered') { assert.equal(result.model, 'jev-test'); assert.equal(result.answer.choice, 'discuss'); assert.equal(result.usage.inputTokens, 12); }
});
test('认证失败不重试且供应商正文和异常不暴露', async () => {
  let calls = 0;
  const result = await createJevProvider(config, { fetch: fakeFetch(() => { calls++; return new Response('test-only-secret', { status: 401 }); }) }).evaluate(input);
  assert.equal(calls, 1);
  assert.equal(result.status === 'unavailable' && result.reason, 'invalid_credentials');
  assert.ok(!JSON.stringify(result).includes('test-only-secret'));
});
test('限流有界退避后重试；过长 Retry-After 不即时重试', async () => {
  let calls = 0;
  const provider = createJevProvider(config, { fetch: fakeFetch(() => ++calls === 1 ? new Response('', { status: 429 }) : Response.json(response)) });
  const result = await provider.evaluate(input);
  assert.equal(result.attempts, 2); assert.equal(result.status, 'answered');
  const limited = await createJevProvider(config, { fetch: fakeFetch(() => new Response('', { status: 429, headers: { 'retry-after': '60' } })) }).evaluate(input);
  assert.equal(limited.attempts, 1); assert.equal(limited.status === 'unavailable' && limited.reason, 'rate_limited');
});
test('超时取消请求，不自动重发状态未知请求', async () => {
  const result = await createJevProvider(config, { timeoutMs: 20, fetch: fakeFetch(init => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('test-only-secret'))))) }).evaluate(input);
  assert.equal(result.status === 'unavailable' && result.reason, 'timeout'); assert.equal(result.attempts, 1);
});
test('拒绝缺项、越界、候选不匹配和概率不合理的供应商返回', async () => {
  for (const answer of [
    { ...response.answers.assessment, choice: 'execute_unknown_tool' },
    { ...response.answers.assessment, confidence: 2 },
    { ...response.answers.assessment, probabilities: { discuss: 0.1, draft: 0.9 } },
    { ...response.answers.assessment, probabilities: { discuss: 0.1 } },
  ]) {
    const result = await createJevProvider(config, { fetch: fakeFetch(() => Response.json({ ...response, answers: { assessment: answer } })) }).evaluate(input);
    assert.equal(result.status === 'unavailable' && result.reason, 'invalid_response');
  }
});
