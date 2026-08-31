import { describe, expect, it } from 'vitest';

import { sceneDirectingSemanticOutputSchema } from './scene-directing-output-semantic';

describe('scene directing semantic output', () => {
  it('accepts a continuous movement chain', () => {
    expect(sceneDirectingSemanticOutputSchema.safeParse(candidate('workbench')).success).toBe(true);
  });

  it('rejects a participant endpoint that contradicts the movement chain', () => {
    const result = sceneDirectingSemanticOutputSchema.safeParse(candidate('door'));

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'The last movement must end at the participant exit anchor.',
            path: ['staging', 'participants', 0, 'exitAnchorKey'],
          }),
        ]),
      );
    }
  });

  it('accepts a single-character profile whose analysis uses the same POV entity', () => {
    expect(sceneDirectingSemanticOutputSchema.safeParse(candidate('workbench')).success).toBe(true);
  });

  it('rejects multiple profile POV entities for a single-character profile', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      profile: { ...value.profile, pointOfViewEntityIndices: [0, 1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Single-character POV requires exactly one profile POV entity.',
            path: ['profile', 'pointOfViewEntityIndices'],
          }),
        ]),
      );
    }
  });

  it('rejects analysis POV entities that contradict a single-character profile', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      analysis: { pointOfViewEntityIndices: [0, 1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message:
              'Single-character profile requires analysis to use the same exactly-one POV entity.',
            path: ['analysis', 'pointOfViewEntityIndices'],
          }),
        ]),
      );
    }
  });

  it('rejects a different analysis POV entity from the single-character profile', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      analysis: { pointOfViewEntityIndices: [1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toEqual(
        expect.objectContaining({ path: ['analysis', 'pointOfViewEntityIndices'] }),
      );
    }
  });
});

function candidate(exitAnchorKey: string) {
  return {
    analysis: { pointOfViewEntityIndices: [0] },
    profile: { narrativePov: 'single_character', pointOfViewEntityIndices: [0] },
    staging: {
      movements: [
        {
          fromAnchorKey: 'door',
          order: 0,
          storyEntityIndex: 0,
          toAnchorKey: 'workbench',
        },
      ],
      participants: [{ entryAnchorKey: 'door', exitAnchorKey, storyEntityIndex: 0 }],
      spatialAnchors: [{ anchorKey: 'door' }, { anchorKey: 'workbench' }],
    },
  };
}
