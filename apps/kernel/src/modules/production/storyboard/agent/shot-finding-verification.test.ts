import { describe, expect, it } from 'vitest';

import { isNegativeGazeAddition } from './shot-finding-verification';

describe('shot finding verification', () => {
  it('rejects an eyeline addition inferred only from an explicit negative gaze', () => {
    expect(
      isNegativeGazeAddition({
        dimension: 'spatial_eyeline',
        verdict: 'blocking',
        resolutionStage: 'shots',
        explanation: '人物没往柜台上的收音机看。',
        evidence: [
          {
            shotIndex: 1,
            fieldPath: 'sourceActions.0.text',
            quote: '她眼睛始终没抬，也没往收音机看一眼。',
            purpose: 'support',
          },
          {
            shotIndex: 1,
            fieldPath: 'plan.eyelines',
            quote: '[]',
            purpose: 'repair_target',
          },
        ],
        correction: '新增一条从人物指向收音机的 eyeline。',
      }),
    ).toBe(true);
  });

  it('keeps a finding that removes a contradictory positive eyeline', () => {
    expect(
      isNegativeGazeAddition({
        dimension: 'spatial_eyeline',
        verdict: 'blocking',
        resolutionStage: 'shots',
        explanation: '候选绑定与未看原文冲突。',
        evidence: [
          {
            shotIndex: 1,
            fieldPath: 'sourceActions.0.text',
            quote: '她没往收音机看。',
            purpose: 'support',
          },
          {
            shotIndex: 1,
            fieldPath: 'plan.eyelines',
            quote: '[{"target":"收音机"}]',
            purpose: 'repair_target',
          },
        ],
        correction: '删除指向收音机的视线绑定。',
      }),
    ).toBe(false);
  });
});
