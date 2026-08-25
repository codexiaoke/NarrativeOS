import type { CreativeBriefCandidateHistoryEntry } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { projectCreativeBriefDecisions } from './creative-brief-workspace-projection';

const selection = {
  primaryGenreTermId: null,
  secondaryGenreTermIds: [],
  settingTermIds: [],
  storyEraTermId: 'nos.narrative.era.unspecified',
  toneTermIds: [],
  worldModeTermId: 'nos.narrative.world.unspecified',
};

describe('Creative Brief workspace projection', () => {
  it('tracks natural-language decisions across non-rejected candidate history', () => {
    const question = '父亲在故事开始时是否已经去世？';
    const decisions = projectCreativeBriefDecisions([
      historyEntry(2, [], '父亲已经去世，主角来整理遗物。'),
      historyEntry(1, [question], '先保留父亲命运作为待确认问题。'),
    ]);
    expect(decisions).toMatchObject([
      {
        introducedRevision: 1,
        question,
        resolution: '父亲已经去世，主角来整理遗物。',
        resolvedRevision: 2,
        status: 'resolved',
      },
    ]);
  });

  it('does not let a rejected candidate resolve a decision', () => {
    const question = '故事是否保持现实主义解释？';
    const decisions = projectCreativeBriefDecisions([
      historyEntry(2, [], '改成超自然解释。', 'rejected'),
      historyEntry(1, [question], '提出问题。'),
    ]);
    expect(decisions[0]).toMatchObject({ question, resolution: null, status: 'pending' });
  });
});

function historyEntry(
  revision: number,
  openQuestions: readonly string[],
  instruction: string,
  status: 'adopted' | 'pending' | 'rejected' = 'pending',
): CreativeBriefCandidateHistoryEntry {
  const suffix = String(revision).padStart(12, '0');
  return {
    candidate: {
      baseClassificationVersionId: null,
      candidateId: `11111111-1111-4111-8111-${suffix}`,
      content: {
        openQuestions: [...openQuestions],
        rationale: '测试候选。',
        selection,
        summary: `候选 ${revision}`,
      },
      createdAt: `2026-08-25T00:00:0${revision}.000Z`,
      runId: `22222222-2222-4222-8222-${suffix}`,
      status,
      targetCanonScopeId: '33333333-3333-4333-8333-333333333333',
    },
    instruction,
    revision,
  };
}
