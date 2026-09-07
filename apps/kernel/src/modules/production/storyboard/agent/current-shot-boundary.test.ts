import { expect, it } from 'vitest';
import { describeCurrentShotBoundary } from './current-shot-boundary';
import { sceneShotModelOutputSchema } from './scene-shot-model-output';

it('presents valid current cuts in the exact submission shape without redundant state fields', () => {
  const stable = describeCurrentShotBoundary({
    dimension: 'prop',
    transition: 'maintain',
    beforeState: '手表在窗台',
    afterState: '手表在窗台',
  });
  const changed = describeCurrentShotBoundary({
    dimension: 'camera',
    transition: 'must_change',
    beforeState: '特写',
    afterState: '全景',
  });
  expect(stable).toEqual({ dimension: 'prop', transition: 'maintain', state: '手表在窗台' });
  const submission = {
    proposalKind: 'revision',
    summary: '核对本场切点',
    openQuestions: [],
    shots: [],
    shotChanges: [],
    sceneStartStates: [],
    sceneEndStates: [],
    boundaries: [{ afterShotIndex: 0, dimensions: [stable, changed] }],
  };
  expect(sceneShotModelOutputSchema.parse(submission)).toEqual(submission);
});

it.each([
  { transition: 'maintain' as const, beforeState: '手表在腕上', afterState: '手表在窗台' },
  { transition: 'must_change' as const, beforeState: '手表在窗台', afterState: '手表在窗台' },
  { transition: 'unknown' as const, beforeState: null, afterState: '手表在窗台' },
  { transition: 'maintain' as const, beforeState: '窗'.repeat(241), afterState: '窗'.repeat(241) },
])(
  'preserves unresolved or overlong current evidence instead of manufacturing a valid cut',
  (state) => {
    const input = { dimension: 'prop' as const, ...state };
    const before = structuredClone(input);
    expect(describeCurrentShotBoundary(input)).toEqual({
      dimension: 'prop',
      requiresExplicitChoice: true,
      observed: state,
    });
    expect(input).toEqual(before);
  },
);
