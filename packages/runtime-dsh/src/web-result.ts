import { runtimeWebResultSchema, type RuntimeWebResult } from '@narrativeos/runtime-contracts';

/** DSH persists tool presentation metadata separately from the model-facing text. */
export function projectWebResult(
  name: string | undefined,
  meta: unknown,
): RuntimeWebResult | undefined {
  if (
    !['web_search', 'web_fetch'].includes(name ?? '') ||
    !meta ||
    typeof meta !== 'object' ||
    Array.isArray(meta)
  )
    return undefined;
  const result = runtimeWebResultSchema.safeParse({
    ...meta,
    kind: name === 'web_search' ? 'search' : 'fetch',
  });
  return result.success ? result.data : undefined;
}
