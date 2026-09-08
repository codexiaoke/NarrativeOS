import type { ReactNode } from 'react';
import styles from './ConversationExecution.module.css';

import { splitExecutionItems, type ExecutionItem } from './conversation-execution';

export function ConversationExecution<T extends ExecutionItem>({
  items,
  running,
  renderItem,
  operationLabel,
}: {
  readonly items: readonly T[];
  readonly running: boolean;
  readonly renderItem: (item: T, index: number) => ReactNode;
  readonly operationLabel: (item: T) => string;
}) {
  const { process, answer, operations } = splitExecutionItems(items);
  const errors = operations.filter((item) => item.status === 'error').length;
  const active = operations.findLast((item) => item.status === 'running');
  return (
    <>
      {process.length > 0 && (
        <details className={styles.execution}>
          <summary>
            <span>{running && active ? operationLabel(active) : '执行过程'}</span>
            <span className={styles.count}>{operations.length} 步</span>
            {errors > 0 && <span className={styles.errors}>{errors} 次操作失败</span>}
          </summary>
          <div className={styles.details}>{process.map(renderItem)}</div>
        </details>
      )}
      {answer.map((item, index) => renderItem(item, process.length + index))}
    </>
  );
}
