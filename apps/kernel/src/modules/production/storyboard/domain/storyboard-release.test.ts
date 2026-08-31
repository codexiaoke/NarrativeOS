import { describe, expect, it } from 'vitest';

import { resolveContinuityConstraint } from './storyboard-release';

describe('Storyboard continuity edge contract', () => {
  it('derives a cut constraint only from the outgoing Shot intent', () => {
    expect(resolveContinuityConstraint('maintain')).toBe('must_equal');
    expect(resolveContinuityConstraint('must_change')).toBe('must_change');
    expect(resolveContinuityConstraint('unconstrained')).toBe('unconstrained');
    expect(resolveContinuityConstraint('unknown')).toBe('must_be_compatible');
    expect(resolveContinuityConstraint(undefined)).toBe('must_be_compatible');
  });
});
