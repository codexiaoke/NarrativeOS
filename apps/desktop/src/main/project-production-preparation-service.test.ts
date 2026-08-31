import { describe, expect, it } from 'vitest';

import { findCurrentVisualBibleVersion } from './project-production-preparation-service';

const id = (suffix: number): string =>
  `38000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('ProjectProductionPreparationService', () => {
  it('never reuses a historical Visual Bible version even when its upstream releases match', () => {
    const historical = version(1, 11, 21, 31);
    const current = version(2, 12, 22, 32);

    expect(
      findCurrentVisualBibleVersion(
        {
          currentVersionId: current.visualBibleVersionId,
          versions: [historical, current],
        },
        {
          deliveryBriefReleaseId: historical.deliveryBriefReleaseId,
          scriptReleaseId: historical.scriptReleaseId,
          visualClassificationVersionId: historical.visualClassificationVersionId,
        },
      ),
    ).toBeUndefined();
  });

  it('reuses the current Visual Bible version when all upstream releases match', () => {
    const current = version(2, 12, 22, 32);

    expect(
      findCurrentVisualBibleVersion(
        { currentVersionId: current.visualBibleVersionId, versions: [current] },
        {
          deliveryBriefReleaseId: current.deliveryBriefReleaseId,
          scriptReleaseId: current.scriptReleaseId,
          visualClassificationVersionId: current.visualClassificationVersionId,
        },
      ),
    ).toEqual(current);
  });
});

function version(
  versionSuffix: number,
  deliverySuffix: number,
  scriptSuffix: number,
  classificationSuffix: number,
) {
  return {
    deliveryBriefReleaseId: id(deliverySuffix),
    scriptReleaseId: id(scriptSuffix),
    visualBibleVersionId: id(versionSuffix),
    visualClassificationVersionId: id(classificationSuffix),
  };
}
