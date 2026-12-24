import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectCover } from '@narrativeos/contracts/projects';
import { withProjectCover, projectCoverUrl } from '../../apps/web/src/lib/project-cover.js';

test('封面同步只更新对应作品；清除后移除字段并保留其他信息', () => {
  const project = { projectRef: 'project:one', name: '一部作品', createdAt: '2026-10-21' };
  const cover: ProjectCover = { assetRef: 'cover:one', sha256: 'a'.repeat(64), mimeType: 'image/png', width: 1200, height: 1800, sizeBytes: 100,
    createdAt: '2026-10-21', selectedBy: 'test', source: { kind: 'user_import' } };
  assert.equal(withProjectCover(project, { projectRef: 'project:other', cover }), project);
  const changed = withProjectCover(project, { projectRef: project.projectRef, cover });
  assert.deepEqual(changed.cover, cover);
  assert.deepEqual(withProjectCover(changed, { projectRef: project.projectRef, cover: null }), project);
  assert.equal(projectCoverUrl('project:一/二', 'cover:a?b'), '/api/projects/project%3A%E4%B8%80%2F%E4%BA%8C/cover/cover%3Aa%3Fb');
});
