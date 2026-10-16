import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navigationUrl, readNavigation } from '../../apps/web/src/app/navigation.js';

test('所有导航页可从地址恢复，设置和任务保留作品上下文，旧作品链接仍可阅读', () => {
  for (const page of ['projects', 'overview', 'reading', 'world', 'assets', 'production', 'sequences', 'tasks', 'settings'] as const) {
    const target = navigationUrl('http://127.0.0.1:43123/?page=settings&project=old#autodl-settings', page, 'chosen');
    assert.deepEqual(readNavigation(new URL(target, 'http://127.0.0.1:43123').search), { page, projectRef: 'chosen' });
    assert.ok(target.endsWith('#autodl-settings'));
  }
  assert.deepEqual(readNavigation('?project=legacy'), { page: 'reading', projectRef: 'legacy' });
  assert.deepEqual(readNavigation('?page=tasks'), { page: 'tasks' });
  assert.deepEqual(readNavigation('?page=settings'), { page: 'settings' });
  assert.deepEqual(readNavigation('?page=production'), { page: 'projects' }, '没有作品时不能进入空白制作页');
  assert.deepEqual(readNavigation('?page=invalid'), { page: 'projects' });
  assert.equal(navigationUrl('http://127.0.0.1:43123/?project=old', 'projects'), '/?page=projects');
});

test('作品导航保留准确分支，退出作品时移除分支参数', () => {
  const url = navigationUrl('https://example.test/?page=reading&project=old&branch=old&other=keep', 'production', 'project:一', 'branch:二');
  assert.deepEqual(readNavigation(new URL(url, 'https://example.test').search), { page: 'production', projectRef: 'project:一', branchRef: 'branch:二' });
  assert.equal(new URL(url, 'https://example.test').searchParams.get('other'), 'keep');
  assert.equal(navigationUrl('https://example.test/?project=old&branch=old', 'projects'), '/?page=projects');
  assert.deepEqual(readNavigation('?page=world&branch=orphan'), { page: 'projects' });
  assert.deepEqual(readNavigation('?page=sequences'), { page: 'projects' });
});

test('最近结果链接定位到准确候选，离开制作页后不沿用旧候选', () => {
  const url = navigationUrl('https://example.test/?page=projects', 'production', 'project', 'branch', 'job:chosen');
  assert.equal(new URL(url, 'https://example.test').searchParams.get('job'), 'job:chosen');
  assert.equal(new URL(navigationUrl('https://example.test' + url, 'reading', 'project', 'branch'), 'https://example.test').searchParams.has('job'), false);
});
