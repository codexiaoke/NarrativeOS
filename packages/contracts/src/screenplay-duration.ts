import { z } from 'zod';

import type { MainAgentScreenplayEpisodeDraft } from './main-agent-screenplay';

const count = z.number().int().nonnegative();
const durationEvidenceShape = {
  dialogueLineCount: count,
  spokenCharacterCount: count,
  spokenWordCount: count,
  dialogueSecondsMin: count,
  dialogueSecondsMax: count,
  untimedActionCount: count,
  untimedPerformanceCount: count,
  unverifiedDialogueTimingCount: count,
};

export const screenplayDurationAssessmentSchema = z
  .object({
    ...durationEvidenceShape,
    method: z.literal('dialogue_range_v2'),
    totalDurationStatus: z.literal('unverified'),
    targetDurationSeconds: z.number().int().positive().nullable(),
    dialogueComparison: z.enum([
      'not_requested',
      'no_dialogue',
      'below_target',
      'overlaps_target',
      'overrun_risk',
    ]),
    assumptions: z.string(),
    scenes: z.array(
      z.object({ ...durationEvidenceShape, sceneKey: z.string().nullable() }).strict(),
    ),
  })
  .strict();

export type ScreenplayDurationAssessment = z.infer<typeof screenplayDurationAssessmentSchema>;
type Elements = MainAgentScreenplayEpisodeDraft['scenes'][number]['elements'];
type DurationEvidence = Pick<ScreenplayDurationAssessment, keyof typeof durationEvidenceShape>;

/**
 * A text-only reading range, not a measurement or a lower bound for the film.
 * Actions, performance labels and writer-assigned durations have no measured
 * timing provenance. They must never turn a sparse draft into a timed screenplay.
 * Aggregate spoken units before rounding so paragraph/line splitting adds no time.
 */
export function assessScreenplayDuration(
  content: {
    readonly scenes: readonly {
      readonly sceneKey?: string;
      readonly elements: readonly Elements[number][];
    }[];
  },
  targetDurationSeconds: number | null = null,
): ScreenplayDurationAssessment {
  const scenes = content.scenes.map((scene) => ({
    sceneKey: scene.sceneKey ?? null,
    ...countEvidence(scene.elements),
  }));
  const total = countEvidence(content.scenes.flatMap((scene) => scene.elements));
  return {
    ...total,
    method: 'dialogue_range_v2',
    totalDurationStatus: 'unverified',
    targetDurationSeconds,
    dialogueComparison:
      total.dialogueSecondsMax === 0
        ? 'no_dialogue'
        : targetDurationSeconds === null
          ? 'not_requested'
          : total.dialogueSecondsMax < targetDurationSeconds * 0.85
            ? 'below_target'
            : total.dialogueSecondsMin > targetDurationSeconds * 1.15
              ? 'overrun_risk'
              : 'overlaps_target',
    assumptions:
      '对白仅按每秒3–5个中日韩文字/数字、2–3个其他语言词的粗略速度范围推算，忽略标点；未测量语速、情绪停顿、叠话或动作并行。动作描述字数、表演长短标签和作者填写的目标秒数均不作为时长证据。对白范围不代表全片时长，也不能证明剧情容量达标。',
    scenes,
  };
}

/** Exact spoken-unit counts with the same rough reading range used by screenplay review. */
export function assessSpokenDialogueDuration(texts: readonly string[]): DurationEvidence {
  return countEvidence(texts.map((text) => ({ kind: 'dialogue' as const, text })));
}

function countEvidence(
  elements: readonly (
    | { readonly kind: 'action' }
    | { readonly kind: 'performance' }
    | {
        readonly kind: 'dialogue';
        readonly text: string;
        readonly targetDurationMilliseconds?: number | null;
      }
  )[],
): DurationEvidence {
  let spokenCharacterCount = 0;
  let spokenWordCount = 0;
  let dialogueLineCount = 0;
  let untimedActionCount = 0;
  let untimedPerformanceCount = 0;
  let unverifiedDialogueTimingCount = 0;
  for (const element of elements) {
    if (element.kind === 'action') untimedActionCount++;
    else if (element.kind === 'performance') untimedPerformanceCount++;
    else {
      dialogueLineCount++;
      if (typeof element.targetDurationMilliseconds === 'number') unverifiedDialogueTimingCount++;
      const characters =
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Number}]/gu;
      spokenCharacterCount += [...element.text.matchAll(characters)].length;
      const otherText = element.text.replace(characters, ' ');
      spokenWordCount += [
        ...otherText.matchAll(/[\p{Letter}\p{Mark}]+(?:['’][\p{Letter}\p{Mark}]+)*/gu),
      ].length;
    }
  }
  return {
    dialogueLineCount,
    spokenCharacterCount,
    spokenWordCount,
    dialogueSecondsMin: Math.floor(spokenCharacterCount / 5 + spokenWordCount / 3),
    dialogueSecondsMax: Math.ceil(spokenCharacterCount / 3 + spokenWordCount / 2),
    untimedActionCount,
    untimedPerformanceCount,
    unverifiedDialogueTimingCount,
  };
}
