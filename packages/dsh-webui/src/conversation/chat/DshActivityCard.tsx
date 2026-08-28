import { useState } from 'react';

import { DisclosureRow, IconApiOutline14, StateDot } from '../../primitives/index.ts';
import css from './DshActivityCard.module.css';

export interface DshActivityCardProps {
  readonly details?: readonly { readonly label: string; readonly value: string }[];
  readonly status: 'complete' | 'error' | 'running';
  readonly summary?: string | undefined;
  readonly title: string;
}

/** Compact DSH execution row with expandable, bounded input/output details. */
export function DshActivityCard({ details = [], status, summary, title }: DshActivityCardProps) {
  const [open, setOpen] = useState(false);
  const expandable = details.some((detail) => detail.value.trim() !== '');
  return (
    <div className={css.root} data-dsh-activity="" data-state={status}>
      <DisclosureRow
        collapsedContent={
          summary === undefined ? null : (
            <>
              <span aria-hidden className={css.separator} data-activity-separator="" />
              <span className={css.summary}>{summary}</span>
            </>
          )
        }
        expandable={expandable}
        expandOnRowClick
        icon={status === 'error' ? <StateDot state="error" /> : <IconApiOutline14 size={14} />}
        keepContentWhenOpen
        leadingClassName={css.leading}
        onToggle={() => {
          setOpen((value) => !value);
        }}
        open={open && expandable}
        rowClassName={css.row}
        title={title}
        titleClassName={css.title}
      >
        <div className={css.details}>
          {details.map((detail) =>
            detail.value.trim() === '' ? null : (
              <section className={css.detail} key={detail.label}>
                <div className={css.detailLabel}>{detail.label}</div>
                <pre>{detail.value}</pre>
              </section>
            ),
          )}
        </div>
      </DisclosureRow>
    </div>
  );
}
