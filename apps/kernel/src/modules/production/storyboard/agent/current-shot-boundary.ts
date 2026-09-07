import type { ShotPlanVersion } from '@narrativeos/contracts';

type Intent = ShotPlanVersion['continuityIntents'][number];

/** Present valid current cuts in the loaded output format; unresolved facts stay explicit. */
export function describeCurrentShotBoundary(input: {
  dimension: Intent['dimension'];
  transition: Intent['transition'];
  beforeState: string | null;
  afterState: string | null;
}) {
  const { dimension, transition, beforeState, afterState } = input;
  if (
    beforeState !== null &&
    afterState !== null &&
    beforeState.length <= 240 &&
    afterState.length <= 240
  ) {
    if (transition === 'maintain' && beforeState === afterState)
      return { dimension, transition, state: beforeState };
    if (transition === 'must_change' && beforeState !== afterState)
      return { dimension, transition, beforeState, afterState };
  }
  return {
    dimension,
    requiresExplicitChoice: true,
    observed: { transition, beforeState, afterState },
  };
}
