import { describe, expect, it } from 'vitest';

import {
  createPlotDecisionSelectionInstruction,
  summarizePlotStructureDiff,
} from './plot-structure-workbench-model';

describe('plot structure workbench model', () => {
  it('creates an explicit revision instruction from a selected option', () => {
    const instruction = createPlotDecisionSelectionInstruction(
      {
        allowCustom: true,
        context: '影响高潮。',
        decisionId: `decision:${'a'.repeat(64)}`,
        introducedCandidateId: id(1),
        introducedRevision: 1,
        kind: 'choice',
        options: [
          { description: '共同完成。', impact: '兑现信任。', label: '共同', optionId: 'shared' },
          { description: '独自完成。', impact: '突出孤勇。', label: '独自', optionId: 'solo' },
        ],
        question: '高潮由谁完成？',
        recommendationReason: '更契合人物弧。',
        recommendedOptionId: 'shared',
        resolution: null,
        resolvedCandidateId: null,
        resolvedRevision: null,
        status: 'pending',
      },
      { description: '共同完成。', impact: '兑现信任。', label: '共同', optionId: 'shared' },
    );
    expect(instruction).toContain('我选择剧情结构决策“高潮由谁完成？”中的方案“共同”');
    expect(instruction).toContain('保留其他未要求改变的内容');
  });

  it('summarizes structural count changes', () => {
    const formal = {
      arcContracts: [{}],
      beatContracts: [{}],
      dramaticObligations: [{}],
      plotThreads: [{}],
      sceneContracts: [{}],
      themeStatement: '旧主题',
    } as never;
    const candidate = {
      arcContracts: [{}, {}],
      beatContracts: [{}, {}],
      dramaticObligations: [{}],
      plotThreads: [{}, {}],
      sceneContracts: [{}, {}],
      themeStatement: '新主题',
    } as never;
    expect(summarizePlotStructureDiff(formal, candidate)).toEqual({
      arcs: 1,
      beats: 1,
      obligations: 0,
      scenes: 1,
      themeChanged: true,
      threads: 1,
    });
  });
});

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
