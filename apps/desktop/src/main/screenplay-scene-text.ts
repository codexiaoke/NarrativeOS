import { mainAgentScreenplayElementSchema } from '@narrativeos/contracts';
import { ProjectAgentToolError } from './project-agent-query-service';

interface Character {
  readonly characterKey: string;
  readonly name: string;
}

export const DEFAULT_DIALOGUE_INTENT = '按本场情境自然表达';

/** Parse literary screenplay paragraphs, not JSON or an internal document tree. */
export function parseSceneText(body: string, characters: readonly Character[]) {
  const bindings = new Map<string, string[]>();
  for (const character of characters)
    for (const label of new Set([character.characterKey, character.name]))
      bindings.set(label, [...(bindings.get(label) ?? []), character.characterKey]);
  const resolve = (name: string) => {
    const matches = bindings.get(name.trim());
    if (matches?.length !== 1)
      throw new ProjectAgentToolError(
        'SCENE_SPEAKER_UNKNOWN',
        `对白人物“${name}”不对应唯一正式人物。请使用正式人物名称或 characterKey。`,
      );
    return matches[0]!;
  };
  return body
    .trim()
    .split(/\n\s*\n/u)
    .map((block, index) => {
      const paragraph = block.trim();
      const labelledDialogue =
        /^对白[：:\s]+([^（(：:\n]+)(?:[（(]([^）)]*)[）)])?[：:]\s*([\s\S]+)$/u.exec(paragraph);
      const conventionalDialogue =
        /^([^（(：:\n]+)(?:[（(]([^）)]*)[）)])?[：:]\s*([\s\S]+)$/u.exec(paragraph);
      // A formal character's exact name is an unambiguous screenplay speaker.
      // Other colon-containing prose remains action rather than inventing IDs.
      const dialogue =
        labelledDialogue ??
        (conventionalDialogue && bindings.has(conventionalDialogue[1]!.trim())
          ? conventionalDialogue
          : null);
      const performance = /^表演[：:]\s*([\s\S]+)$/u.exec(paragraph);
      if (paragraph.startsWith('[') || paragraph.startsWith('{'))
        throw new ProjectAgentToolError(
          'SCENE_TEXT_FORMAT',
          `第 ${index + 1} 段需要剧本文本，不能传入 JSON。`,
        );
      if (dialogue) {
        const cue = dialogue[2]?.trim() || DEFAULT_DIALOGUE_INTENT;
        return mainAgentScreenplayElementSchema.parse({
          kind: 'dialogue',
          characterKey: resolve(dialogue[1]!),
          text: dialogue[3],
          deliveryIntent: cue,
          emotionalIntent: cue,
        });
      }
      if (/^对白/u.test(paragraph))
        throw new ProjectAgentToolError(
          'SCENE_TEXT_FORMAT',
          `第 ${index + 1} 段对白格式：对白 人物名（表演提示，可省略）：台词。段落之间空一行。`,
        );
      if (performance) {
        const note = performance[1]!;
        return mainAgentScreenplayElementSchema.parse({
          kind: 'performance',
          note,
          characterKeys: characters.filter((c) => note.includes(c.name)).map((c) => c.characterKey),
          performanceKind: /沉默|无言/u.test(note)
            ? 'silence'
            : /停顿|停了/u.test(note)
              ? 'pause'
              : /呼吸|喘/u.test(note)
                ? 'breath'
                : 'reaction',
          duration: /良久|许久|长久/u.test(note) ? 'long' : 'medium',
        });
      }
      return mainAgentScreenplayElementSchema.parse({
        kind: 'action',
        text: paragraph.replace(/^动作[：:]\s*/u, ''),
      });
    });
}
