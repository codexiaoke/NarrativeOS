import { describe, expect, it } from 'vitest';

import { withStoryValidationRemediation } from './story-validation-remediation';

describe('story validation remediation', () => {
  it.each([
    ['STORY_GRAPH_CONFLICT', 'story_graph', 'world_building'],
    ['PLOT_MISSING_SCENES', 'plot_plan', 'scene_planning'],
    ['PLOT_MISSING_BEATS', 'plot_plan', 'scene_planning'],
    ['PLOT_BASELINE_MISMATCH', 'plot_plan', 'plot_structure'],
    ['PLOT_DIAGNOSTIC', 'scene_contract', 'scene_planning'],
    ['PLOT_DIAGNOSTIC', 'plot_plan', 'plot_structure'],
  ] as const)('routes %s owned by %s to %s', (code, ownerKind, stageId) => {
    const finding = withStoryValidationRemediation({
      code,
      message: '需要修复的确定性检查结果。',
      ownerId: 'owner-1',
      ownerKind,
      severity: code === 'PLOT_DIAGNOSTIC' ? 'soft' : 'hard',
    });

    expect(finding.remediation.stageId).toBe(stageId);
    expect(finding.remediation.instruction).toContain(code);
    expect(finding.remediation.instruction).toContain('只提交');
    expect(finding.remediation.instruction).toContain('不扩大范围');
  });
});
