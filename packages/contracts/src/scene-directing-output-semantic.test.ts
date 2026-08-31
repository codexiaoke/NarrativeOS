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
});

function candidate(exitAnchorKey: string) {
  return {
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
