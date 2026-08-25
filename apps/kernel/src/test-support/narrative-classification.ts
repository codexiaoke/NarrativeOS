import { randomUUID } from 'node:crypto';

import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  createNarrativeGetOverviewRequest,
  createNarrativeSetClassificationRequest,
} from '@narrativeos/contracts';

import type { KernelService } from '../kernel-service';

export async function confirmTargetNarrativeClassification(
  service: KernelService,
  projectId: string,
): Promise<void> {
  const overview = await service.handle(createNarrativeGetOverviewRequest(randomUUID(), projectId));
  if (overview?.ok !== true || overview.operation !== 'narrative.getOverview') {
    throw new Error(`Narrative overview setup failed: ${JSON.stringify(overview)}`);
  }
  if (overview.result === null)
    throw new Error('Narrative must be initialized before classification.');

  const response = await service.handle(
    createNarrativeSetClassificationRequest(randomUUID(), {
      canonScopeId: overview.result.targetCanon.canonScopeId,
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      projectId,
      reason: '测试确认目标故事分类。',
      selection: {
        primaryGenreTermId: null,
        secondaryGenreTermIds: [],
        settingTermIds: [],
        storyEraTermId: 'nos.narrative.era.unspecified',
        toneTermIds: [],
        worldModeTermId: 'nos.narrative.world.unspecified',
      },
      vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
    }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.setClassification') {
    throw new Error(`Narrative classification setup failed: ${JSON.stringify(response)}`);
  }
}
