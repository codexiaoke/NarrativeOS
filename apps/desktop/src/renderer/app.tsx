import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import type { ProjectCreateRequest, ProjectDetails } from '@narrativeos/contracts';

import type { ProjectCreationDraft } from './features/projects/create-project-dialog';
import type { ProjectWorkspaceState } from './features/projects/project-state';
import { projectWorkspacePath, resolveWorkspaceRoute, storyWorkspacePath } from './app-routes';
import { AppLayout, type AppLayoutStatus } from './layout/app-layout';

type KernelState =
  { readonly kind: 'checking' } | { readonly kind: 'error' } | { readonly kind: 'ready' };

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const route = resolveWorkspaceRoute(location.pathname);
  const visibleRoute = route.kind === 'redirect' ? { kind: 'projects' as const } : route;
  const routeProjectId = route.kind === 'project' ? route.projectId : undefined;
  const [kernelState, setKernelState] = useState<KernelState>({ kind: 'checking' });
  const [projectState, setProjectState] = useState<ProjectWorkspaceState>({
    items: [],
    phase: 'loading',
  });
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const failedCreateRef = useRef<ProjectCreateRequest['payload'] | undefined>(undefined);
  const mountedRef = useRef(true);
  const openRequestSequence = useRef(0);

  const loadProjects = useCallback(async (): Promise<void> => {
    failedCreateRef.current = undefined;
    setProjectsLoaded(false);
    setProjectState((state) => ({ ...state, phase: 'loading' }));

    try {
      const items = await window.narrativeOS.projects.list();

      if (!mountedRef.current) {
        return;
      }

      if (items.length === 0) {
        setProjectState({ items: [], phase: 'empty' });
        setProjectsLoaded(true);
        return;
      }
      setProjectState({ items, phase: 'ready' });
      setProjectsLoaded(true);
    } catch {
      if (mountedRef.current) {
        setProjectState((state) => ({ ...state, phase: 'error' }));
      }
    }
  }, []);

  const runCreate = useCallback(
    async (input: ProjectCreateRequest['payload']): Promise<void> => {
      setProjectState((state) => ({ ...state, phase: 'creating' }));

      try {
        const currentProject = await window.narrativeOS.projects.create(input);

        if (!mountedRef.current) {
          return;
        }

        failedCreateRef.current = undefined;
        setProjectsLoaded(true);
        setProjectState((state) => ({
          currentProject,
          items: [
            toProjectSummary(currentProject),
            ...state.items.filter((project) => project.projectId !== currentProject.projectId),
          ],
          phase: 'ready',
        }));
        void navigate(projectWorkspacePath(currentProject.projectId), { replace: false });
      } catch {
        if (mountedRef.current) {
          failedCreateRef.current = input;
          setProjectState((state) => ({ ...state, phase: 'error' }));
        }
      }
    },
    [navigate],
  );

  const createProject = useCallback(
    (draft: ProjectCreationDraft): void => {
      void runCreate({ ...draft, idempotencyKey: crypto.randomUUID() });
    },
    [runCreate],
  );

  const selectProject = useCallback(
    (projectId: string): void => {
      const nextPath =
        route.kind === 'project' && route.view === 'story'
          ? storyWorkspacePath(projectId, route.storySection ?? 'overview')
          : projectWorkspacePath(projectId, route.kind === 'project' ? route.view : 'overview');
      void navigate(nextPath);
    },
    [navigate, route],
  );

  const retryProjects = useCallback((): void => {
    const failedCreate = failedCreateRef.current;

    if (failedCreate !== undefined) {
      void runCreate(failedCreate);
      return;
    }

    void Promise.resolve().then(loadProjects);
  }, [loadProjects, runCreate]);

  useEffect(() => {
    mountedRef.current = true;

    void window.narrativeOS.system
      .getHealth()
      .then(() => {
        if (mountedRef.current) {
          setKernelState({ kind: 'ready' });
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          setKernelState({ kind: 'error' });
        }
      });
    void Promise.resolve().then(loadProjects);

    return () => {
      mountedRef.current = false;
    };
  }, [loadProjects]);

  useEffect(() => {
    if (route.kind !== 'redirect') return;
    void navigate('/projects', { replace: true });
  }, [navigate, route.kind]);

  useEffect(() => {
    if (!projectsLoaded) return;
    const requestSequence = ++openRequestSequence.current;
    if (routeProjectId === undefined) {
      void Promise.resolve().then(() => {
        if (!mountedRef.current || requestSequence !== openRequestSequence.current) return;
        setProjectState((state) => {
          if (state.currentProject === undefined) return state;
          return {
            items: state.items,
            phase: state.items.length === 0 ? 'empty' : 'ready',
          };
        });
      });
      return;
    }
    if (projectState.currentProject?.projectId === routeProjectId) return;

    void Promise.resolve()
      .then(() => {
        if (!mountedRef.current || requestSequence !== openRequestSequence.current)
          return undefined;
        setProjectState((state) => ({ items: state.items, phase: 'loading' }));
        return window.narrativeOS.projects.open(routeProjectId);
      })
      .then((currentProject) => {
        if (
          currentProject !== undefined &&
          mountedRef.current &&
          requestSequence === openRequestSequence.current
        ) {
          setProjectState((state) => ({
            currentProject,
            items: state.items,
            phase: 'ready',
          }));
        }
      })
      .catch(() => {
        if (mountedRef.current && requestSequence === openRequestSequence.current) {
          setProjectState((state) => ({ items: state.items, phase: 'error' }));
        }
      });
  }, [projectState.currentProject?.projectId, projectsLoaded, routeProjectId]);

  const presentation = getKernelPresentation(kernelState);

  return (
    <AppLayout
      onCreateProject={createProject}
      onNavigate={(path) => {
        void navigate(path);
      }}
      onOpenProject={selectProject}
      onRetryProjects={retryProjects}
      projectState={projectState}
      route={visibleRoute}
      systemStatus={presentation}
    />
  );
}

function toProjectSummary(project: ProjectDetails) {
  return {
    createdAt: project.createdAt,
    formatVersion: project.formatVersion,
    name: project.name,
    projectId: project.projectId,
    status: project.status,
  };
}

type KernelPresentation = AppLayoutStatus;

function getKernelPresentation(state: KernelState): KernelPresentation {
  if (state.kind === 'ready') {
    return {
      label: '系统就绪',
    };
  }

  if (state.kind === 'error') {
    return {
      label: '需要处理',
    };
  }

  return {
    label: '检查中',
  };
}
