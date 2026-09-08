export interface ExecutionItem {
  readonly kind: string;
  readonly status?: 'complete' | 'error' | 'running' | undefined;
}

/** Keep the final answer visible and preserve earlier narration with its operations. */
export function splitExecutionItems<T extends ExecutionItem>(items: readonly T[]) {
  const lastOperation = items.findLastIndex((item) => item.kind !== 'content');
  return {
    process: items.slice(0, lastOperation + 1),
    answer: items.slice(lastOperation + 1),
    operations: items.filter((item) => item.kind !== 'content'),
  };
}
