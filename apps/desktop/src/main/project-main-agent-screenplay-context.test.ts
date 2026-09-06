import { randomUUID } from 'node:crypto';
import { episodeScreenplayCreativeDocumentSchema } from '@narrativeos/contracts';
import { expect, it } from 'vitest';

import { createEditableCreativeScreenplayEpisode } from './project-main-agent-screenplay-context';

it('copies authored scene design into the editable draft without changing the saved scene', () => {
  const documentId = randomUUID();
  const now = '2026-09-07T00:00:00.000Z';
  const scene = {
    sceneKey: 'pier',
    storylineEventKeys: ['farewell'],
    heading: '外景 渡口 黄昏',
    interiorExterior: 'exterior',
    location: '渡口',
    timeOfDay: '黄昏',
    objective: '让父亲说清留下的原因。',
    obstacle: '父亲只说船还没开。',
    turn: '父亲递出退票回执。',
    outcome: '她知道父亲主动留下。',
    summary: '退票回执暴露了父亲的决定。',
    entryText: '她等着父亲回答。',
    exitText: '她放下行李。',
    productionNotes: '回执留在栏杆上。',
    elements: [{ kind: 'action', text: '父亲将退票回执放在她面前。' }],
  };
  const document = episodeScreenplayCreativeDocumentSchema.parse({
    createdAt: now,
    updatedAt: now,
    projectId: randomUUID(),
    documentId,
    documentKey: 'episode:0001',
    documentType: 'episode_screenplay',
    current: {
      documentId,
      versionId: randomUUID(),
      versionNumber: 1,
      parentVersionId: null,
      createdAt: now,
      authorType: 'agent',
      changeSummary: '初稿',
      changeSet: {},
      dependencies: [],
      modelId: null,
      providerId: null,
      skillName: null,
      skillVersion: null,
      content: {
        episodeNumber: 1,
        seasonNumber: 1,
        title: '末班船',
        audiencePromise: '谁会留下',
        entryState: '等船',
        exitState: '告别',
        episodeObjective: '理解父亲的决定',
        nextQuestion: '她将去哪里',
        status: 'formal',
        targetDurationSeconds: 600,
        scenes: [scene],
      },
    },
  });
  const persistedElementId = randomUUID();
  document.current.content.scenes[0]!.elements[0]!.elementId = persistedElementId;
  const editable = createEditableCreativeScreenplayEpisode(document);
  expect(editable.revisionTargets[0]!.elements[0]!.elementId).toBe(persistedElementId);
  expect(editable.editableContent.scenes).toEqual([scene]);
  editable.editableContent.scenes[0]!.objective = '问父亲是否后悔。';
  expect(document.current.content.scenes[0]!.objective).toBe(scene.objective);
});
