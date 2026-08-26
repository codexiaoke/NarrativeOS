import { describe, expect, it } from 'vitest';

import { compactRecentCandidateContext } from './stage-context-compiler';

describe('stage context compiler', () => {
  it('keeps review history compact instead of replaying complete candidate payloads', () => {
    const largeCandidatePayload = '候选正文'.repeat(5_000);
    const history = Array.from({ length: 8 }, (_, index) => ({
      candidate: {
        candidateId: `candidate-${index}`,
        content: {
          assertions: [largeCandidatePayload],
          rationale: `理由 ${index}`,
          summary: `摘要 ${index}`,
        },
        stageId: 'world_building' as const,
        status: 'adopted' as const,
      },
      revision: index + 1,
    }));

    const compact = compactRecentCandidateContext(history);

    expect(compact).toHaveLength(5);
    expect(JSON.stringify(compact)).not.toContain(largeCandidatePayload);
    expect(compact[0]).toEqual({
      candidateId: 'candidate-0',
      rationale: '理由 0',
      revision: 1,
      stageId: 'world_building',
      status: 'adopted',
      summary: '摘要 0',
    });
  });
});
