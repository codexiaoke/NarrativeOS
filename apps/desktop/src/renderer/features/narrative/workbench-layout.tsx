import { PanelLeftClose, PanelLeftOpen, Sparkles, X } from 'lucide-react';
import type { ReactNode } from 'react';

interface WorkbenchPanelToggleProps {
  readonly attentionCount?: number;
  readonly controls: string;
  readonly label: string;
  readonly onToggle: () => void;
  readonly open: boolean;
  readonly panel: 'assistant' | 'outline';
}

interface WorkbenchAssistantDockProps {
  readonly ariaLabel: string;
  readonly children: ReactNode;
  readonly className: string;
  readonly contextLabel: string;
  readonly id: string;
  readonly onClose: () => void;
}

export function WorkbenchPanelToggle({
  attentionCount = 0,
  controls,
  label,
  onToggle,
  open,
  panel,
}: WorkbenchPanelToggleProps) {
  const Icon = panel === 'outline' ? (open ? PanelLeftClose : PanelLeftOpen) : Sparkles;
  const action = open ? '收起' : '打开';
  const actionLabel = `${action}${panel === 'assistant' ? ' ' : ''}${label}`;
  return (
    <button
      aria-controls={controls}
      aria-expanded={open}
      aria-label={actionLabel}
      className={`secondary-button workbench-panel-toggle workbench-panel-toggle--${panel}${open ? ' is-open' : ''}`}
      onClick={onToggle}
      title={actionLabel}
      type="button"
    >
      <Icon aria-hidden="true" size={14} />
      <span>{label}</span>
      {attentionCount > 0 ? (
        <small aria-label={`${attentionCount} 项待处理`}>{attentionCount}</small>
      ) : null}
    </button>
  );
}

export function WorkbenchAssistantDock({
  ariaLabel,
  children,
  className,
  contextLabel,
  id,
  onClose,
}: WorkbenchAssistantDockProps) {
  return (
    <aside aria-label={ariaLabel} className={`${className} workbench-assistant-dock`} id={id}>
      <header className="workbench-assistant-dock__header">
        <span className="workbench-assistant-dock__icon">
          <Sparkles aria-hidden="true" size={15} />
        </span>
        <div>
          <strong>AI 创作伙伴</strong>
          <small>{contextLabel}</small>
        </div>
        <button aria-label="收起 AI 创作伙伴" onClick={onClose} title="收起" type="button">
          <X aria-hidden="true" size={15} />
        </button>
      </header>
      <div className="workbench-assistant-dock__body">{children}</div>
    </aside>
  );
}

export function WorkbenchPanelBackdrop({
  onDismiss,
  panel,
}: {
  readonly onDismiss: () => void;
  readonly panel: 'assistant' | 'outline';
}) {
  return (
    <button
      aria-label={panel === 'assistant' ? '关闭 AI 创作伙伴' : '关闭内容目录'}
      className="workbench-panel-backdrop"
      data-panel={panel}
      onClick={onDismiss}
      type="button"
    />
  );
}
