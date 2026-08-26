import { describe, expect, it } from 'vitest';

import { createSceneDecisionSelectionInstruction } from './scene-planning-workbench-model';

describe('scene planning workbench model', () => {
  it('turns a decision option into a scoped revision instruction', () => {
    const instruction = createSceneDecisionSelectionInstruction(
      {
        allowCustom: true,
        context: '测试',
        decisionId: 'decision:1',
        introducedCandidateId: id(1),
        introducedRevision: 1,
        kind: 'choice',
        options: [],
        question: '证词在何处公开？',
        recommendationReason: '测试',
        recommendedOptionId: 'hall',
        resolution: null,
        resolvedCandidateId: null,
        resolvedRevision: null,
        status: 'pending',
      },
      { description: '在礼堂公开。', impact: '形成集体见证。', label: '礼堂', optionId: 'hall' },
    );
    expect(instruction).toContain('场景规划决策');
    expect(instruction).toContain('Scene/Beat ChangeSet');
  });
});

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
