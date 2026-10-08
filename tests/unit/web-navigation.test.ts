import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navigationUrl, readNavigation } from '../../apps/web/src/app/navigation.js';

test('所有导航页可从地址恢复，设置和任务保留作品上下文，旧作品链接仍可阅读', () => {
  for (const page of ['projects', 'reading', 'assets', 'production', 'tasks', 'settings'] as const) {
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
