import { describe, expect, it } from 'vitest';

import {
  createNarrativeCreateScriptHandoffRequest,
  createNarrativeRunStoryValidationRequest,
  storyValidationReportVersionSchema,
} from './story-finalization';

const projectId = '00000000-0000-4000-8000-000000000001';
const baselineId = '00000000-0000-4000-8000-000000000002';
const plotId = '00000000-0000-4000-8000-000000000003';

describe('story finalization contracts', () => {
  it('builds strict validation and handoff requests', () => {
    const validation = createNarrativeRunStoryValidationRequest(
      '00000000-0000-4000-8000-000000000004',
      {
        expectedCurrentValidationReportVersionId: null,
        expectedPlotPlanVersionId: plotId,
        expectedStoryBaselineId: baselineId,
        idempotencyKey: '00000000-0000-4000-8000-000000000005',
        projectId,
        reason: '锁定故事验证。',
      },
    );
    expect(validation.operation).toBe('narrative.runStoryValidation');

    const handoff = createNarrativeCreateScriptHandoffRequest(
      '00000000-0000-4000-8000-000000000006',
      {
        expectedCurrentScriptHandoffVersionId: null,
        expectedPlotPlanVersionId: plotId,
        expectedStoryBaselineId: baselineId,
        idempotencyKey: '00000000-0000-4000-8000-000000000007',
        projectId,
        reason: '交给剧本工作台。',
        validationReportVersionId: '00000000-0000-4000-8000-000000000008',
      },
    );
    expect(handoff.operation).toBe('narrative.createScriptHandoff');
  });

  it('rejects reports whose status disagrees with hard findings', () => {
    const parsed = storyValidationReportVersionSchema.safeParse({
      contentHash: 'a'.repeat(64),
      createdAt: '2026-08-25T00:00:00.000Z',
      findings: [
        {
          code: 'PLOT_MISSING_SCENES',
          message: '缺少场景。',
          ownerId: plotId,
          ownerKind: 'plot_plan',
          remediation: {
            instruction: '补全缺失场景，只提交最小场景规划候选。',
            stageId: 'scene_planning',
          },
          severity: 'hard',
        },
      ],
      ontologyReleaseId: 'core:narrative:v1',
      plotPlanVersionId: plotId,
      projectId,
      reason: '验证。',
      status: 'passing',
      storyBaselineId: baselineId,
      targetCanonScopeId: '00000000-0000-4000-8000-000000000009',
      validationReportId: '00000000-0000-4000-8000-000000000010',
      validationReportVersionId: '00000000-0000-4000-8000-000000000011',
      version: 1,
    });
    expect(parsed.success).toBe(false);
  });
});
