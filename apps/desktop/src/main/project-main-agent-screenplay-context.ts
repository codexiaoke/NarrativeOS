import { createHash } from 'node:crypto';

import type {
  EpisodeScreenplayCreativeDocument,
  MainAgentScreenplayEpisodeDraft,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import { mainAgentScreenplayEpisodeDraftSchema } from '@narrativeos/contracts';

interface CharacterBinding {
  readonly characterKey: string;
  readonly storyEntityId: string;
}

interface EditableScreenplayEpisodeOptions {
  readonly characterBindings: readonly CharacterBinding[];
  readonly episodeNumber: number;
  readonly formalTitle: string;
  readonly storylineEventKeys: readonly string[];
  readonly script: StructuredScriptVersion;
}

export interface EditableScreenplayEpisode {
  readonly revisionTargets: ScreenplayRevisionTargets;
  readonly editableContent: MainAgentScreenplayEpisodeDraft;
  readonly formalTitle: string;
  readonly version: number;
  readonly versionId?: string;
}

type DraftScene = MainAgentScreenplayEpisodeDraft['scenes'][number];
type DraftElement = DraftScene['elements'][number];

export type ScreenplayRevisionTargets = readonly ScreenplaySceneRevisionTargets[];

export interface ScreenplaySceneRevisionTargets {
  readonly elements: readonly ScreenplayElementRevisionTarget[];
  readonly sceneKey: string;
  readonly storylineEventKeys: readonly string[];
}

export interface ScreenplayElementRevisionTarget {
  readonly currentText: string;
  readonly elementId: string;
  readonly kind: DraftElement['kind'];
}

export function createEditableScreenplayEpisode(
  options: EditableScreenplayEpisodeOptions,
): EditableScreenplayEpisode {
  const scenes = options.script.scenes.toSorted((left, right) => left.order - right.order);
  if (scenes.length !== options.storylineEventKeys.length) {
    throw new Error('现有正式剧本的场景数与当前正式故事线事件数不一致。');
  }
  const characterKeyByEntityId = new Map(
    options.characterBindings.map((binding) => [binding.storyEntityId, binding.characterKey]),
  );
  const draftScenes = scenes.map((scene, sceneIndex) => {
    const storylineEventKey = options.storylineEventKeys[sceneIndex];
    if (storylineEventKey === undefined) {
      throw new Error('现有正式剧本无法对应到当前正式故事线事件。');
    }
    const beats = options.script.scriptBeats
      .filter((beat) => beat.scriptSceneId === scene.scriptSceneId)
      .toSorted((left, right) => left.order - right.order);
    const elementsWithIds = beats.flatMap((beat) => {
      const ordered: {
        readonly element: DraftElement;
        readonly elementId: string;
        readonly order: number;
      }[] = [];
      options.script.actionBlocks
        .filter((item) => item.scriptBeatId === beat.scriptBeatId)
        .forEach((item) => {
          ordered.push({
            element: { kind: 'action', text: item.text },
            elementId: item.scriptActionBlockId,
            order: item.order,
          });
        });
      options.script.dialogueLines
        .filter((item) => item.scriptBeatId === beat.scriptBeatId)
        .forEach((item) => {
          ordered.push({
            element: {
              characterKey: requireCharacterKey(characterKeyByEntityId, item.speakerCharacterId),
              deliveryIntent: item.deliveryIntent,
              emotionalIntent: item.emotionalIntent,
              kind: 'dialogue',
              presentation: normalizePresentation(item.speechPresentationIntent),
              targetDurationMilliseconds: item.targetDurationMilliseconds,
              text: item.text,
            },
            elementId: item.dialogueLineId,
            order: item.order,
          });
        });
      options.script.performanceBeats
        .filter((item) => item.scriptBeatId === beat.scriptBeatId)
        .forEach((item) => {
          ordered.push({
            element: {
              audibility: item.audibility,
              characterKeys: item.characterIds.map((entityId) =>
                requireCharacterKey(characterKeyByEntityId, entityId),
              ),
              duration: normalizePerformanceDuration(item.durationIntent),
              kind: 'performance',
              note: item.note,
              performanceKind: item.kind,
            },
            elementId: item.scriptPerformanceBeatId,
            order: item.order,
          });
        });
      return ordered.toSorted((left, right) => left.order - right.order);
    });
    return {
      content: {
        elements: elementsWithIds.map((item) => item.element),
        entryText: scene.entryText,
        exitText: scene.exitText,
        heading: scene.heading,
        productionNotes: scene.productionNotes,
        storylineEventKey,
        summary: scene.summary,
      } satisfies DraftScene,
      revisionTargets: {
        elements: elementsWithIds.map((item) => ({
          currentText: item.element.kind === 'performance' ? item.element.note : item.element.text,
          elementId: item.elementId,
          kind: item.element.kind,
        })),
        sceneKey: storylineEventKey,
        storylineEventKeys: [storylineEventKey],
      } satisfies ScreenplaySceneRevisionTargets,
    };
  });
  const editableContent = mainAgentScreenplayEpisodeDraftSchema.parse({
    episodeNumber: options.episodeNumber,
    scenes: draftScenes.map((scene) => scene.content),
  });
  return {
    // Keep the compact exact-match index before the full draft so focused edits
    // retain their target handles even when a runtime prunes a large tool result.
    revisionTargets: draftScenes.map((scene) => scene.revisionTargets),
    editableContent,
    formalTitle: options.formalTitle,
    version: options.script.version,
  };
}

export function createEditableCreativeScreenplayEpisode(
  document: EpisodeScreenplayCreativeDocument,
): EditableScreenplayEpisode {
  const content = document.current.content;
  const revisionTargets = content.scenes.map((scene) => ({
    elements: scene.elements.map((element, index) => ({
      currentText: element.kind === 'performance' ? element.note : element.text,
      elementId:
        element.elementId ??
        stableUuid(`${document.current.versionId}:${scene.sceneKey}:element:${String(index)}`),
      kind: element.kind,
    })),
    sceneKey: scene.sceneKey,
    storylineEventKeys: scene.storylineEventKeys,
  }));
  return {
    // Keep exact-match handles ahead of the full draft. The desktop runtime may
    // prune very large tool results, but local repair must still remain possible.
    revisionTargets,
    editableContent: mainAgentScreenplayEpisodeDraftSchema.parse({
      episodeNumber: content.episodeNumber,
      scenes: content.scenes.map((scene) => ({
        elements: scene.elements.map((element) => {
          const fields = { ...element };
          delete fields.elementId;
          return fields;
        }),
        entryText: scene.entryText,
        exitText: scene.exitText,
        heading: scene.heading,
        interiorExterior: scene.interiorExterior,
        location: scene.location,
        objective: scene.objective,
        obstacle: scene.obstacle,
        outcome: scene.outcome,
        productionNotes: scene.productionNotes,
        sceneKey: scene.sceneKey,
        storylineEventKeys: scene.storylineEventKeys,
        summary: scene.summary,
        timeOfDay: scene.timeOfDay,
        turn: scene.turn,
      })),
    }),
    formalTitle: content.title,
    version: document.current.versionNumber,
    versionId: document.current.versionId,
  };
}

/** Save/check receipts identify the version; full text is read when editing. */
export function summarizeEditableScreenplayEpisode(episode: EditableScreenplayEpisode) {
  return {
    episodeNumber: episode.editableContent.episodeNumber,
    formalTitle: episode.formalTitle,
    version: episode.version,
    versionId: episode.versionId,
    scenes: episode.editableContent.scenes.map((scene, index) => ({
      sceneKey: scene.sceneKey,
      position: index + 1,
      heading: scene.heading,
      storylineEventKeys: scene.storylineEventKeys,
      elementCount: scene.elements.length,
    })),
  };
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function requireCharacterKey(
  characterKeyByEntityId: ReadonlyMap<string, string>,
  entityId: string,
): string {
  const characterKey = characterKeyByEntityId.get(entityId);
  if (characterKey === undefined) {
    throw new Error('现有正式剧本引用的人物已不在当前正式人物设计中。');
  }
  return characterKey;
}

function normalizePresentation(
  presentation: StructuredScriptVersion['dialogueLines'][number]['speechPresentationIntent'],
): 'off_screen' | 'on_screen' | 'voice_over' {
  return presentation === 'unspecified' ? 'on_screen' : presentation;
}

function normalizePerformanceDuration(
  duration: StructuredScriptVersion['performanceBeats'][number]['durationIntent'],
): 'long' | 'medium' | 'short' {
  if (duration.kind === 'qualitative') return duration.value;
  if (duration.kind === 'milliseconds') {
    if (duration.preferred > 3_000) return 'long';
    if (duration.preferred > 1_000) return 'medium';
  }
  return 'short';
}
