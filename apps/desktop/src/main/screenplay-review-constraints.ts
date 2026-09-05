import { z } from 'zod';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';

/** Copy explicit constraints, without asking a model to select or paraphrase them. */
export function screenplayReviewConstraints(
  context: SeriesCreativeDocumentContext,
  episodeNumber?: number,
) {
  const constraints: { source: string; text: string }[] = [];
  const add = (source: string, text: string | undefined) => {
    if (text?.trim()) constraints.push({ source, text });
  };
  context.story?.current.content.world?.governingRules.forEach((rule, index) =>
    add(`story.world.governingRules[${index}]`, rule),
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
    add(`${source}.bottomLine`, character.bottomLine);
    character.limitations?.forEach((text, index) => add(`${source}.limitations[${index}]`, text));
    character.prohibitedBehaviors?.forEach((text, index) =>
      add(`${source}.prohibitedBehaviors[${index}]`, text),
    );
  }
  return constraints.map((constraint, index) => ({
    ...constraint,
    statusField: `constraint_${index + 1}_status`,
    evidenceField: `constraint_${index + 1}_evidence`,
  }));
}

export function screenplayConstraintReviewFields(
  constraints: ReturnType<typeof screenplayReviewConstraints>,
) {
  const fields: Record<string, z.ZodType> = {};
  for (const constraint of constraints) {
    fields[constraint.statusField] = z
      .enum(['consistent', 'contradicted', 'uncertain', 'not_applicable'])
      .describe(
        `逐项核对 ${constraint.source} 原文「${constraint.text}」的全部条件。consistent=正文符合；contradicted=正文有直接反证；uncertain=证据不足或多种合理解释；not_applicable=本集没有涉及。结合正式事件与结局允许的变化，不把初始状态当永久禁令。`,
      );
    fields[constraint.evidenceField] = z
      .string()
      .min(1)
      .max(1000)
      .describe(
        `为 ${constraint.statusField} 提供场号、逐字正文及判断；若未涉及或证据不足，说明缺少什么。不得自行补充规则条件或引用作者摘要。`,
      );
  }
  return fields;
}
