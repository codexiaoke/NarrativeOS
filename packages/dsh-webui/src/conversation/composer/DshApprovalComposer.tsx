import { useState } from 'react';
import type { RuntimeApprovalDecision } from '@narrativeos/runtime-contracts';
import { Button } from '../../primitives/index.ts';
import css from './ApprovalPanel.module.css';

export interface DshApprovalComposerProps {
  requestId: string;
  title: string;
  description?: string;
  input?: Record<string, unknown>;
  onDecision(requestId: string, decision: RuntimeApprovalDecision): Promise<void>;
}

/** Callback adapter over DSH's official composer-takeover approval panel. */
export function DshApprovalComposer(props: DshApprovalComposerProps) {
  const [busy, setBusy] = useState(false);
  const command = commandOf(props.input);
  const answer = (decision: RuntimeApprovalDecision): void => {
    setBusy(true);
    void props.onDecision(props.requestId, decision).catch(() => {
      setBusy(false);
    });
  };
  return (
    <div className={css.root} data-approval-key={props.requestId}>
      <div className={css.card}>
        <div className={css.strip}>
          <span className={css.dot} />
          等待授权
        </div>
        <div
          className={css.body}
          data-approval-scroll=""
          tabIndex={0}
          role="group"
          aria-label="授权详情"
        >
          <div className={css.headline}>{props.description ?? `Agent 请求调用 ${props.title}`}</div>
          {command !== undefined && <div className={css.command}>{command}</div>}
        </div>
        <div className={css.actionRow}>
          <Button
            variant="outline"
            className={css.reject}
            disabled={busy}
            onClick={() => {
              answer('rejected');
            }}
          >
            拒绝
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              answer('allowed-once');
            }}
          >
            允许本次
          </Button>
        </div>
      </div>
    </div>
  );
}

function commandOf(input: Record<string, unknown> | undefined): string | undefined {
  if (input === undefined) return undefined;
  if (typeof input.command === 'string') return input.command;
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return undefined;
  }
}
