import type { ReactNode } from 'react';
import {
  IconNewChatOutline16,
  IconPanelLeftOutline16,
  IconPlusOutline16,
} from '@narrativeos/dsh-webui/primitives';
import css from './ProjectSidebar.module.css';

export function ProjectSidebar(props: {
  collapsed: boolean;
  topInset: number;
  children: ReactNode;
  settings: ReactNode;
  onToggle(): void;
  onNewConversation(): void;
  onNewProject(): void;
}) {
  return (
    <aside
      aria-label="项目导航"
      className={css.root}
      data-collapsed={props.collapsed || undefined}
      style={{ paddingTop: props.topInset + 8 }}
    >
      <div className={css.controls}>
        <button
          type="button"
          aria-label={props.collapsed ? '展开侧栏' : '收起侧栏'}
          title={props.collapsed ? '展开侧栏' : '收起侧栏'}
          onClick={props.onToggle}
        >
          <IconPanelLeftOutline16 size={18} />
        </button>
        {!props.collapsed && <span>NarrativeOS</span>}
      </div>
      {props.collapsed && (
        <button
          className={css.railAction}
          type="button"
          aria-label="新建项目"
          title="新建项目"
          onClick={props.onNewProject}
        >
          <IconPlusOutline16 size={18} />
        </button>
      )}
      <div className={css.projects}>{props.children}</div>
      <div className={css.footer}>
        <button
          type="button"
          className={css.newConversation}
          aria-label="新建对话"
          title="新建对话"
          onClick={props.onNewConversation}
        >
          <IconNewChatOutline16 size={18} />
          {!props.collapsed && <span>新对话</span>}
        </button>
        {props.settings}
      </div>
    </aside>
  );
}
