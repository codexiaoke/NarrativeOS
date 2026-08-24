import { describe, expect, it } from 'vitest';

import { projectWorkspacePath, resolveWorkspaceRoute } from './app-routes';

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
    for (const view of ['story', 'script', 'storyboard', 'generation', 'versions'] as const) {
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
  });

  it('rejects roots, unknown pages and malformed project IDs', () => {
    expect(resolveWorkspaceRoute('/')).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute('/unknown')).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute('/projects/not-a-project/story')).toEqual({ kind: 'redirect' });
    expect(resolveWorkspaceRoute(`/projects/${projectId}/unknown`)).toEqual({ kind: 'redirect' });
  });
});
