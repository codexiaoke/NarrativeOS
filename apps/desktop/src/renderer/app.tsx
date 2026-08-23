import { useCallback, useEffect, useRef, useState } from 'react';

import type { ProjectWorkspaceState } from './features/projects/project-state';
import { AppLayout, type AppLayoutStatus } from './layout/app-layout';

type KernelState =
  { readonly kind: 'checking' } | { readonly kind: 'error' } | { readonly kind: 'ready' };

export function App() {
  const [kernelState, setKernelState] = useState<KernelState>({ kind: 'checking' });
  const [projectState, setProjectState] = useState<ProjectWorkspaceState>({
    items: [],
    phase: 'loading',
  });
  const failedCreateRef = useRef<
    { readonly idempotencyKey: string; readonly name: string } | undefined
  >(undefined);
  const mountedRef = useRef(true);

  const loadProjects = useCallback(async (): Promise<void> => {
    failedCreateRef.current = undefined;
    setProjectState((state) => ({ ...state, phase: 'loading' }));

    try {
      const items = await window.narrativeOS.projects.list();

      if (!mountedRef.current) {
        return;
      }

      if (items.length === 0) {
        setProjectState({ items: [], phase: 'empty' });
        return;
      }

      const firstProject = items[0];

      if (firstProject === undefined) {
        setProjectState({ items: [], phase: 'empty' });
        return;
      }

      const currentProject = await window.narrativeOS.projects.open(firstProject.projectId);

      if (mountedRef.current) {
        setProjectState({ currentProject, items, phase: 'ready' });
      }
    } catch {
      if (mountedRef.current) {
        setProjectState((state) => ({ ...state, phase: 'error' }));
      }
    }
  }, []);

  const runCreate = useCallback(
    async (input: { readonly idempotencyKey: string; readonly name: string }): Promise<void> => {
      setProjectState((state) => ({ ...state, phase: 'creating' }));

      try {
        const currentProject = await window.narrativeOS.projects.create(input);

        if (!mountedRef.current) {
          return;
        }

        failedCreateRef.current = undefined;
        setProjectState((state) => ({
          currentProject,
          items: [
            currentProject,
            ...state.items.filter((project) => project.projectId !== currentProject.projectId),
          ],
          phase: 'ready',
        }));
      } catch {
        if (mountedRef.current) {
          failedCreateRef.current = input;
          setProjectState((state) => ({ ...state, phase: 'error' }));
        }
      }
    },
    [],
  );

  const createProject = useCallback(
    (name: string): void => {
      void runCreate({ idempotencyKey: crypto.randomUUID(), name });
    },
    [runCreate],
  );

  const openProject = useCallback(async (projectId: string): Promise<void> => {
    setProjectState((state) => ({ ...state, phase: 'loading' }));

    try {
      const currentProject = await window.narrativeOS.projects.open(projectId);

      if (mountedRef.current) {
        setProjectState((state) => ({ ...state, currentProject, phase: 'ready' }));
      }
    } catch {
      if (mountedRef.current) {
        setProjectState((state) => ({ ...state, phase: 'error' }));
      }
    }
  }, []);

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

  const presentation = getKernelPresentation(kernelState);

  return (
    <AppLayout
      onCreateProject={createProject}
      onOpenProject={(projectId) => void openProject(projectId)}
      onRetryProjects={retryProjects}
      projectState={projectState}
      systemStatus={presentation}
    />
  );
}

type KernelPresentation = AppLayoutStatus;

function getKernelPresentation(state: KernelState): KernelPresentation {
  if (state.kind === 'ready') {
    return {
      label: 'SYSTEM READY',
    };
  }

  if (state.kind === 'error') {
    return {
      label: 'ACTION REQUIRED',
    };
  }

  return {
    label: 'CHECKING',
  };
}
