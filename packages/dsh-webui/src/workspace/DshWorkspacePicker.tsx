import { useCallback, useEffect, useRef } from 'react';
import {
  IconChevronDownOutline14,
  IconFolderClose16,
  IconFolderOpen16,
  IconPlusOutline16,
  Menu,
} from '../primitives/index.ts';
import type { MenuEntry } from '../primitives/index.ts';
import heroCss from '../conversation/skeleton/HeroShell.module.css';

const ADD_WORKSPACE = '::add-workspace';

export interface DshWorkspacePickerItem {
  workspaceId: string;
  title: string;
}

export interface DshWorkspacePickerProps {
  open: boolean;
  workspaces: readonly DshWorkspacePickerItem[];
  selectedId?: string | undefined;
  onAddWorkspace(): void;
  onOpenChange(open: boolean): void;
  onSelectWorkspace(workspaceId: string): void;
}

/**
 * DSH workspace chip and pick/add flow adapted to NarrativeOS-owned workspace data.
 * The sole add action delegates directory adoption to the trusted host.
 */
export function DshWorkspacePicker({
  open,
  workspaces,
  selectedId,
  onAddWorkspace,
  onOpenChange,
  onSelectWorkspace,
}: DshWorkspacePickerProps) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const selectedWorkspace = workspaces.find((workspace) => workspace.workspaceId === selectedId);
  const getAnchorRect = useCallback(() => anchorRef.current?.getBoundingClientRect() ?? null, []);

  const addEntries: MenuEntry[] = [
    {
      id: ADD_WORKSPACE,
      label: '添加工作区',
      icon: <IconPlusOutline16 size={16} />,
    },
  ];
  const items: MenuEntry[] = workspaces.map((workspace) => ({
    id: workspace.workspaceId,
    label: workspace.title,
    icon: <IconFolderClose16 size={16} />,
  }));

  // Official DSH behavior: when add is the only possible action, the chip is
  // that action instead of opening a redundant one-row menu.
  useEffect(() => {
    if (!open || workspaces.length > 0) return;
    onOpenChange(false);
    onAddWorkspace();
  }, [onAddWorkspace, onOpenChange, open, workspaces.length]);

  const handleSelect = (id: string): void => {
    onOpenChange(false);
    if (id === ADD_WORKSPACE) {
      onAddWorkspace();
      return;
    }
    onSelectWorkspace(id);
  };

  return (
    <Menu
      open={open && workspaces.length > 0}
      anchor={
        <button
          ref={anchorRef}
          type="button"
          className={heroCss.workspace}
          aria-label="选择工作区"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => {
            onOpenChange(!open);
          }}
        >
          {selectedWorkspace === undefined ? (
            <IconFolderClose16 className={heroCss.folder} size={16} />
          ) : (
            <IconFolderOpen16 className={heroCss.folder} size={16} />
          )}
          <span className={heroCss.workspaceLabel}>{selectedWorkspace?.title ?? '选择工作区'}</span>
          <IconChevronDownOutline14 className={heroCss.chevron} size={12} />
        </button>
      }
      items={items}
      footer={addEntries}
      selectedId={selectedWorkspace?.workspaceId}
      onSelect={handleSelect}
      onClose={() => {
        onOpenChange(false);
      }}
      portal
      getAnchorRect={getAnchorRect}
    />
  );
}
