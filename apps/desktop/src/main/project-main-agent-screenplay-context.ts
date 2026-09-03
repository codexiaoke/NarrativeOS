import type {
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
  readonly editableContent: MainAgentScreenplayEpisodeDraft;
  readonly formalTitle: string;
  readonly revisionTargets: readonly {
    readonly elements: readonly {
      readonly elementNumber: number;
      readonly expectedText: string;
      readonly kind: DraftElement['kind'];
    }[];
    readonly storylineEventKey: string;
  }[];
  readonly version: number;
}

type DraftScene = MainAgentScreenplayEpisodeDraft['scenes'][number];
type DraftElement = DraftScene['elements'][number];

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
  const editableContent = mainAgentScreenplayEpisodeDraftSchema.parse({
    episodeNumber: options.episodeNumber,
    scenes: scenes.map((scene, sceneIndex): DraftScene => {
      const storylineEventKey = options.storylineEventKeys[sceneIndex];
      if (storylineEventKey === undefined) {
        throw new Error('现有正式剧本无法对应到当前正式故事线事件。');
      }
      const beats = options.script.scriptBeats
        .filter((beat) => beat.scriptSceneId === scene.scriptSceneId)
        .toSorted((left, right) => left.order - right.order);
      const elements = beats.flatMap((beat) => {
        const ordered: { readonly element: DraftElement; readonly order: number }[] = [];
        options.script.actionBlocks
          .filter((item) => item.scriptBeatId === beat.scriptBeatId)
          .forEach((item) => {
            ordered.push({ element: { kind: 'action', text: item.text }, order: item.order });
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
              order: item.order,
            });
          });
        return ordered
          .toSorted((left, right) => left.order - right.order)
          .map((item) => item.element);
      });
      return {
        elements,
        entryText: scene.entryText,
        exitText: scene.exitText,
        heading: scene.heading,
        productionNotes: scene.productionNotes,
        storylineEventKey,
        summary: scene.summary,
      };
    }),
  });
  return {
    editableContent,
    formalTitle: options.formalTitle,
    revisionTargets: editableContent.scenes.map((scene) => ({
      elements: scene.elements.map((element, index) => ({
        elementNumber: index + 1,
        expectedText: element.kind === 'performance' ? element.note : element.text,
        kind: element.kind,
      })),
      storylineEventKey: scene.storylineEventKey,
    })),
    version: options.script.version,
  };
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
