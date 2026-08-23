import type { ProjectSummary } from '@narrativeos/contracts';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface ProjectSwitcherProps {
  readonly currentProjectId: string | undefined;
  readonly items: readonly ProjectSummary[];
  readonly onOpenProject: (projectId: string) => void;
  readonly onRequestCreate: () => void;
  readonly visibleProjectName: string;
}

export function ProjectSwitcher({
  currentProjectId,
  items,
  onOpenProject,
  onRequestCreate,
  visibleProjectName,
}: ProjectSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function closeOnOutsidePointer(event: PointerEvent): void {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    }

    function closeOnEscape(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);

    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  function openProject(projectId: string): void {
    setIsOpen(false);

    if (projectId !== currentProjectId) {
      onOpenProject(projectId);
    }
  }

  function requestCreate(): void {
    setIsOpen(false);
    onRequestCreate();
  }

  return (
    <div className="project-switcher-shell" ref={containerRef}>
      <button
        aria-controls="project-switcher-list"
        aria-expanded={isOpen}
        aria-label="切换项目"
        className="project-switcher"
        onClick={() => setIsOpen((open) => !open)}
        ref={triggerRef}
        type="button"
      >
        <span className="project-switcher__cover" aria-hidden="true">
          {Array.from(visibleProjectName)[0] ?? '项'}
        </span>
        <span className="project-switcher__copy">
          <strong>{visibleProjectName}</strong>
          <span>本地</span>
        </span>
        <span className="project-switcher__chevron" aria-hidden="true">
          <ChevronDown size={14} />
        </span>
      </button>

      {isOpen ? (
        <div className="project-switcher-menu" id="project-switcher-list">
          <p className="project-switcher-menu__label">项目列表</p>
          {items.length > 0 ? (
            <ul className="project-switcher-menu__list">
              {items.map((project) => {
                const isCurrent = project.projectId === currentProjectId;

                return (
                  <li key={project.projectId}>
                    <button
                      aria-current={isCurrent ? 'true' : undefined}
                      aria-label={isCurrent ? `${project.name}，当前项目` : `切换到${project.name}`}
                      className={`project-switcher-menu__item${isCurrent ? ' is-current' : ''}`}
                      onClick={() => openProject(project.projectId)}
                      type="button"
                    >
                      <span className="project-switcher-menu__cover" aria-hidden="true">
                        {Array.from(project.name)[0] ?? '项'}
                      </span>
                      <span className="project-switcher-menu__copy">
                        <strong>{project.name}</strong>
                        <span>{isCurrent ? '当前项目' : '本地项目'}</span>
                      </span>
                      {isCurrent ? <Check aria-hidden="true" size={14} /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="project-switcher-menu__empty">暂无项目</p>
          )}
          <button className="project-switcher-menu__create" onClick={requestCreate} type="button">
            <Plus aria-hidden="true" size={14} />
            <span>新建项目</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
