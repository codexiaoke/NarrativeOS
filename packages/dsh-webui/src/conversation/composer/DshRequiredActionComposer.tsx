import { useState } from 'react';
import { Button } from '../../primitives/index.ts';
import { requiredActionErrorMessage } from './required-action-error.ts';
import css from './ApprovalPanel.module.css';

export interface DshRequiredActionComposerAction {
  actionKey: string;
  label: string;
  emphasis: 'primary' | 'secondary' | 'danger';
  disabled: boolean;
  disabledReason?: string;
}

export interface DshRequiredActionComposerProps {
  gateKey: string;
  title: string;
  description?: string;
  actions: readonly DshRequiredActionComposerAction[];
  busy: boolean;
  onAction(actionKey: string): Promise<void>;
}

/** Native composer takeover for a trusted Surface that requires one explicit button decision. */
export function DshRequiredActionComposer(props: DshRequiredActionComposerProps) {
  const [localBusyAction, setLocalBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const busy = props.busy || localBusyAction !== null;
  const answer = (actionKey: string): void => {
    if (busy) return;
    setActionError(null);
    setLocalBusyAction(actionKey);
    void props
      .onAction(actionKey)
      .catch((error: unknown) => {
        setActionError(requiredActionErrorMessage(error));
      })
      .finally(() => {
        setLocalBusyAction(null);
      });
  };
  return (
    <div className={css.root} data-required-action-key={props.gateKey}>
      <div className={css.card}>
        <div className={css.strip}>
          <span className={css.dot} />
          等待你的决定
        </div>
        <div className={css.body} tabIndex={0} role="group" aria-label="必要操作">
          <div className={css.headline}>{props.title}</div>
          {props.description !== undefined && (
            <div className={css.description}>{props.description}</div>
          )}
          {actionError !== null && (
            <div className={css.actionError} role="alert" aria-live="assertive">
              {actionError}
            </div>
          )}
        </div>
        <div className={css.actionRow}>
          {props.actions.map((action) => (
            <Button
              className={action.emphasis === 'danger' ? css.danger : undefined}
              disabled={busy || action.disabled}
              key={action.actionKey}
              title={action.disabledReason}
              variant={action.emphasis === 'primary' ? 'primary' : 'outline'}
              onClick={() => {
                answer(action.actionKey);
              }}
            >
              {localBusyAction === action.actionKey ? '正在处理' : action.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
