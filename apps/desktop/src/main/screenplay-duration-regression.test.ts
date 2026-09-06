import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assessScreenplayDuration,
  episodeScreenplayDocumentContentSchema,
  screenplayDurationAssessmentSchema,
} from '@narrativeos/contracts';

const tide = episodeScreenplayDocumentContentSchema.parse(
  JSON.parse(
    readFileSync(
      new URL(
        '../../../../docs/evaluations/2026-09-06/tide-project/screenplay-v1.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ).content,
);
describe('saved Tide screenplay duration regression', () => {
  it('does not certify the real Tide draft as ten minutes from 95 action descriptions', () => {
    const result = screenplayDurationAssessmentSchema.parse(assessScreenplayDuration(tide, 600));
    expect(result).toMatchObject({
      totalDurationStatus: 'unverified',
      targetDurationSeconds: 600,
      dialogueComparison: 'below_target',
      spokenCharacterCount: 840,
      spokenWordCount: 0,
      dialogueLineCount: 68,
      dialogueSecondsMin: 168,
      dialogueSecondsMax: 280,
      untimedActionCount: 95,
      untimedPerformanceCount: 14,
    });
    expect(result.scenes).toHaveLength(8);
    expect(result).not.toHaveProperty('estimatedDurationSeconds');
  });

  it('gives the same timing evidence after embellishing actions or changing pause labels', () => {
    const padded = structuredClone(tide);
    for (const scene of padded.scenes)
      for (const element of scene.elements) {
        if (element.kind === 'action') element.text += '海风与暮色缓慢掠过。'.repeat(100);
        if (element.kind === 'performance') element.duration = 'long';
      }
    expect(assessScreenplayDuration(padded, 600)).toEqual(assessScreenplayDuration(tide, 600));
  });
});
