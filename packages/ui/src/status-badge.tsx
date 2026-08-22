import type { ReactNode } from 'react';

export type StatusTone = 'neutral' | 'positive' | 'warning';

export interface StatusBadgeProps {
  readonly children: ReactNode;
  readonly tone?: StatusTone;
}

export function StatusBadge({ children, tone = 'neutral' }: StatusBadgeProps) {
  return <span className={`status-badge status-badge--${tone}`}>{children}</span>;
}
