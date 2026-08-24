export type ProjectWorkspaceView =
  'artifacts' | 'generation' | 'overview' | 'script' | 'story' | 'storyboard' | 'versions';

export type WorkspaceRoute =
  | { readonly kind: 'project'; readonly projectId: string; readonly view: ProjectWorkspaceView }
  | { readonly kind: 'projects' }
  | { readonly kind: 'redirect' }
  | { readonly kind: 'settings' };

const PROJECT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEGMENT_TO_VIEW = {
  assets: 'artifacts',
  generation: 'generation',
  script: 'script',
  story: 'story',
  storyboard: 'storyboard',
  versions: 'versions',
} as const satisfies Readonly<Record<string, Exclude<ProjectWorkspaceView, 'overview'>>>;

const VIEW_TO_SEGMENT = {
  artifacts: 'assets',
  generation: 'generation',
  overview: null,
  script: 'script',
  story: 'story',
  storyboard: 'storyboard',
  versions: 'versions',
} as const satisfies Readonly<Record<ProjectWorkspaceView, string | null>>;

export function resolveWorkspaceRoute(pathname: string): WorkspaceRoute {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 1 && segments[0] === 'projects') return { kind: 'projects' };
  if (segments.length === 1 && segments[0] === 'settings') return { kind: 'settings' };
  if (segments[0] !== 'projects' || segments.length < 2 || segments.length > 3) {
    return { kind: 'redirect' };
  }

  const projectId = segments[1];
  if (projectId === undefined || !PROJECT_ID_PATTERN.test(projectId)) {
    return { kind: 'redirect' };
  }
  if (segments.length === 2) return { kind: 'project', projectId, view: 'overview' };

  const segment = segments[2];
  const view =
    segment === undefined ? undefined : SEGMENT_TO_VIEW[segment as keyof typeof SEGMENT_TO_VIEW];
  return view === undefined ? { kind: 'redirect' } : { kind: 'project', projectId, view };
}

export function projectWorkspacePath(
  projectId: string,
  view: ProjectWorkspaceView = 'overview',
): string {
  if (!PROJECT_ID_PATTERN.test(projectId)) throw new Error('Project route ID must be a UUID.');
  const segment = VIEW_TO_SEGMENT[view];
  return segment === null ? `/projects/${projectId}` : `/projects/${projectId}/${segment}`;
}
