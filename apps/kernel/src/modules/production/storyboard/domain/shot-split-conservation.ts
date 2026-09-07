import type { ShotPlanDraft } from '@narrativeos/contracts';
import { ProductionShotError } from './shot-contracts';

/** A scoped split redistributes an existing shot; unrelated retiming or rewriting is a revision. */
export function assertShotSplitConservation(
  source: Pick<ShotPlanDraft, 'anchors' | 'sound' | 'continuityIntents'>,
  sourceFrames: number,
  children: readonly ShotPlanDraft[],
): void {
  const first = children[0];
  const last = children[1];
  if (children.length !== 2 || first === undefined || last === undefined)
    invalid('Split requires exactly two children.');
  for (const intent of source.continuityIntents) {
    const start = first.continuityIntents.find((item) => item.dimension === intent.dimension);
    const end = last.continuityIntents.find((item) => item.dimension === intent.dimension);
    if (
      normalize(start?.entryState ?? '') !== normalize(intent.entryState ?? '') ||
      normalize(end?.exitState ?? '') !== normalize(intent.exitState ?? '') ||
      end?.transition !== intent.transition
    )
      invalid(
        `Split must preserve source ${intent.dimension} entry, exit and outgoing transition; revise the source separately if those must change.`,
      );
  }
  for (const key of ['scriptActionBlockIds', 'scriptDialogueLineIds', 'coverageUnitIds'] as const)
    sameMembers(
      source.anchors[key],
      children.flatMap((child) => child.anchors[key]),
      key,
    );
  sameMembers(
    source.sound.dialogueLineIds,
    children.flatMap((child) => child.sound.dialogueLineIds),
    'spoken dialogue',
  );
  if (
    children.reduce((total, child) => total + child.timing.targetDurationFrames, 0) !== sourceFrames
  )
    invalid(
      'Split must preserve the source total frames; change timing explicitly in a separate revision.',
    );
}

function sameMembers(expected: readonly string[], actual: readonly string[], label: string) {
  const left = new Set(expected);
  const right = new Set(actual);
  if (left.size !== right.size || [...left].some((id) => !right.has(id)))
    invalid(
      `Split must distribute exactly the source ${label}; do not omit or introduce screenplay content.`,
    );
}
function normalize(value: string) {
  return value.trim().replaceAll(/\s+/gu, ' ').toLocaleLowerCase();
}
function invalid(message: string): never {
  throw new ProductionShotError('VALIDATION_ERROR', message);
}
