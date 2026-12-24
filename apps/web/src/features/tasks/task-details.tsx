import { useState, type ReactNode } from 'react';

export function TaskDetails({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="task-row-details" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open && children}
  </details>;
}
