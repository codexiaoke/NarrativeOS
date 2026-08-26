import { describe, expect, it } from 'vitest';

import {
  projectWorkspacePath,
  resolveWorkspaceRoute,
  storyWorkspacePath,
  type StoryWorkspaceSection,
} from './app-routes';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';

describe('renderer workspace routes', () => {
  it('resolves global and every project workspace route', () => {
    expect(resolveWorkspaceRoute('/projects')).toEqual({ kind: 'projects' });
    expect(resolveWorkspaceRoute('/settings')).toEqual({ kind: 'settings' });
    expect(resolveWorkspaceRoute(`/projects/${projectId}`)).toEqual({
      kind: 'project',
      projectId,
      view: 'overview',
    });
    for (const view of ['script', 'storyboard', 'generation', 'versions'] as const) {
      expect(resolveWorkspaceRoute(projectWorkspacePath(projectId, view))).toEqual({
        kind: 'project',
        projectId,
        view,
      });
    }
    expect(resolveWorkspaceRoute(projectWorkspacePath(projectId, 'artifacts'))).toEqual({
      kind: 'project',
      projectId,
      view: 'artifacts',
    });
    expect(resolveWorkspaceRoute(projectWorkspacePath(projectId, 'story'))).toEqual({
      kind: 'project',
      projectId,
      storySection: 'overview',
      view: 'story',
    });

    const sections: readonly StoryWorkspaceSection[] = [
      'overview',
      'setting',
      'core',
      'characters',
      'world',
      'relations',
      'storyline',
      'plot',
      'scenes',
      'review',
      'diagnostics',
      'history',
    ];
    for (const storySection of sections) {
      expect(resolveWorkspaceRoute(storyWorkspacePath(projectId, storySection))).toEqual({
        kind: 'project',
        projectId,
        storySection,
        view: 'story',
      });
    }
  });

  it('rejects roots, unknown pages and malformed project IDs', () => {
    expect(resolveWorkspaceRoute('/')).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute('/unknown')).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute('/projects/not-a-project/story')).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute(`/projects/${projectId}/unknown`)).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute(`/projects/${projectId}/story/unknown`)).toEqual({
      kind: 'redirect',
    });
    expect(resolveWorkspaceRoute(`/projects/${projectId}/script/core`)).toEqual({
      kind: 'redirect',
    });
  });
});
