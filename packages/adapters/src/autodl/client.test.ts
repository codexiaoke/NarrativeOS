import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutoDLClient } from './client.js';

test('AutoDL 使用独立 Token、实测 GET 查询参数及安全字段投影', async () => {
  const calls: unknown[] = [];
  const client = createAutoDLClient(async (path, method, token, body) => {
    calls.push({ path, method, token, body });
    return { code: 'Success', data: path === 'list' ? { max_page: 2, list: [{ uuid: 'pro-test', name: '测试实例', status: 'running', root_password: 'never-output', jupyter_token: 'never-output', cg_application_info: { application_name: 'ComfyUI' }, started_at: { Valid: true, Time: '2026-10-07T12:00:00Z' } }] } : path === 'status?instance_uuid=pro-test' ? 'running' : null };
  });
  const listed = await client.list('test-private-token', 2);
  assert.equal(listed.instances[0]?.instanceUuid, 'pro-test'); assert.ok(!JSON.stringify(listed).includes('never-output'));
  assert.equal(await client.status('test-private-token', 'pro-test'), 'running');
  await client.power('test-private-token', 'pro-test', 'start'); await client.power('test-private-token', 'pro-test', 'stop');
  assert.deepEqual(calls, [
    { path: 'list', method: 'POST', token: 'test-private-token', body: { page_index: 2, page_size: 20 } },
    { path: 'status?instance_uuid=pro-test', method: 'GET', token: 'test-private-token', body: {} },
    { path: 'power_on', method: 'POST', token: 'test-private-token', body: { instance_uuid: 'pro-test', payload: 'gpu' } },
    { path: 'power_off', method: 'POST', token: 'test-private-token', body: { instance_uuid: 'pro-test' } },
  ]);
  const bad = createAutoDLClient(async () => ({ code: 'Failure', msg: 'test-private-token' }));
  await assert.rejects(bad.status('token', 'pro-test'), error => error instanceof Error && !error.message.includes('test-private-token'));
  const malformed = createAutoDLClient(async () => ({ code: 'Success', data: { list: [], max_page: 'invalid' } }));
  await assert.rejects(malformed.list('token', 1));
});

test('AutoDL 固定版本创建与详情查询参数准确，详情只返回应用版本', async () => {
  const calls: unknown[] = [];
  const client = createAutoDLClient(async (path, method, _token, body) => {
    calls.push({ path, method, body });
    return { code: 'Success', data: path === 'create' ? 'pro-created' : { root_password: 'private-password', jupyter_token: 'private-jupyter', cg_application_info: { application_uuid: 'spcwDDc6XW', current_version: 'v9.43' } } };
  });
  assert.equal(await client.create!('token', { applicationUuid: 'spcwDDc6XW', applicationVersion: 'v9.43', providerName: 'name', gpuSpec: '5090-p', gpuAmount: 1, expandSystemDiskGb: 0, dataCenters: ['westDC3'] }), 'pro-created');
  const details = await client.details!('token', 'pro-created');
  assert.deepEqual(details, { instanceUuid: 'pro-created', applicationUuid: 'spcwDDc6XW', applicationVersion: 'v9.43' });
  assert.deepEqual(calls, [
    { path: 'create', method: 'POST', body: { req_gpu_amount: 1, expand_system_disk_by_gb: 0, gpu_spec_uuid: '5090-p', application_uuid: 'spcwDDc6XW', application_version: 'v9.43', instance_name: 'name', data_center_list: ['westDC3'] } },
    { path: 'snapshot?instance_uuid=pro-created', method: 'GET', body: {} },
  ]);
  assert.ok(!JSON.stringify(details).includes('private-'));
});
