import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';

/** Related formal facts define the rule's terms; planned scenes are not evidence. */
export function screenplayFactReference(
  context: SeriesCreativeDocumentContext,
  episodeNumber?: number,
) {
  return {
    storyTimeAndPlace: context.story?.current.content.world?.timeAndPlace,
    governingRules: context.story?.current.content.world?.governingRules,
    characterIdentities: context.characters?.current.content.characters.map((character) => ({
      characterKey: character.characterKey,
      name: character.name,
      aliases: character.aliases,
    })),
    authorizedStateChanges: context.storylines
      .filter(
        (item) =>
          episodeNumber === undefined || item.current.content.episodeNumber === episodeNumber,
      )
      .flatMap((item) => item.current.content.events.flatMap((event) => event.stateChanges ?? [])),
  };
}

/** Copy explicit constraints, without asking a model to select or paraphrase them. */
export function screenplayReviewConstraints(
  context: SeriesCreativeDocumentContext,
  episodeNumber?: number,
) {
  const constraints: { source: string; text: string; subject: string }[] = [];
  const add = (source: string, text: string | undefined, subject: string) => {
    if (text?.trim()) constraints.push({ source, text, subject });
  };
  context.story?.current.content.world?.governingRules.forEach((rule, index) =>
    add(`story.world.governingRules[${index}]`, rule, '故事世界；按规则原文限定的对象和范围适用'),
  );
  const participants = new Set<string>();
  context.storylines
    .filter(
      (item) => episodeNumber === undefined || item.current.content.episodeNumber === episodeNumber,
    )
    .flatMap((item) => item.current.content.events)
    .flatMap((event) => event.participants ?? [])
    .forEach((participant) => participants.add(participant.characterKey));
  context.screenplays
    .filter(
      (item) => episodeNumber === undefined || item.current.content.episodeNumber === episodeNumber,
    )
    .flatMap((item) => item.current.content.scenes)
    .flatMap((scene) => scene.elements)
    .forEach((element) => {
      if (element.kind === 'dialogue') participants.add(element.characterKey);
      if (element.kind === 'performance')
        element.characterKeys?.forEach((key) => participants.add(key));
    });
  for (const character of context.characters?.current.content.characters ?? []) {
    if (!participants.has(character.characterKey)) continue;
    const source = `characters[${character.characterKey}]`;
    const subject = `${character.name ?? character.characterKey}（${character.characterKey}）`;
    // A personal principle is a dramatic motivation, not a physical invariant.
    // The literary reader receives the full profile and checks whether a change
    // is earned; explicit prohibited behaviors remain factual constraints.
    character.limitations?.forEach((text, index) =>
      add(`${source}.limitations[${index}]`, text, subject),
    );
    character.prohibitedBehaviors?.forEach((text, index) =>
      add(`${source}.prohibitedBehaviors[${index}]`, text, subject),
    );
  }
  return constraints;
}
