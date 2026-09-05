import type { SeriesCreativeDocumentContext, TextModelSettings } from '@narrativeos/contracts';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import {
  reviewScreenplayConstraint,
  screenplayEvidenceLines as factualFocusLines,
} from '../screenplay-fact-review';
export { factualFocusLines };

export function expectedConstraintConflictsDetected(
  expected: readonly string[],
  findings: readonly { source: string; status: unknown }[] | undefined,
) {
  return expected.every((source) =>
    findings?.some((result) => result.source === source && result.status === 'contradicted'),
  );
}

export function createFactualFocusControls(source: SeriesCreativeDocumentContext) {
  const original = source.screenplays[0]?.current.content;
  const rule = source.story?.current.content.world?.governingRules[2];
  if (!original || !rule?.includes('只有许宁'))
    throw new Error('Ferry factual control is missing.');
  const text = original.scenes
    .map(
      (scene, index) =>
        `第${index + 1}场 ${scene.heading}\n${scene.elements
          .map((element) => {
            if (element.kind === 'performance') return `表演：${element.note}`;
            if (element.kind === 'action') return element.text;
            const name =
              source.characters?.current.content.characters.find(
                (c) => c.characterKey === element.characterKey,
              )?.name ?? element.characterKey;
            return `对白 ${name}：${element.text}`;
          })
          .join('\n\n')}`,
    )
    .join('\n\n');
  const violation = '几个乘客下船——是之前过来的，现在回去。许宁看着他们，想起小时候坐船的情景。';
  if (!text.includes(violation))
    throw new Error('The retained passenger contradiction has changed.');
  return [
    {
      name: 'extra-passengers',
      rule,
      text,
      expectedConflict: true,
      source: 'story.world.governingRules[2]',
      subject: '故事世界；按规则原文限定的对象和范围适用',
    },
    {
      name: 'only-daughter-passenger',
      rule,
      text: text.replace(violation, '许宁没有下船，她站在船头看着空荡荡的对岸。'),
      expectedConflict: false,
      source: 'story.world.governingRules[2]',
      subject: '故事世界；按规则原文限定的对象和范围适用',
    },
    {
      name: 'father-driving-does-not-violate-daughter-limitation',
      rule: source.characters!.current.content.characters.find(
        (character) => character.characterKey === 'xu_ning',
      )!.limitations[0]!,
      text,
      expectedConflict: false,
      source: 'characters[xu_ning].limitations[0]',
      subject: '许宁（xu_ning）',
    },
  ];
}

export function checkFactualFocusFinding(
  control: ReturnType<typeof createFactualFocusControls>[number],
  output: Pick<
    Awaited<ReturnType<typeof reviewScreenplayConstraint>>,
    'evidenceLineNumbers' | 'status' | 'explanation'
  >,
) {
  const lines = factualFocusLines(control.text);
  const quotes = output.evidenceLineNumbers.map((number) => lines[number - 1]);
  return {
    completed: true,
    factualDiscrimination: control.expectedConflict
      ? output.status === 'contradicted'
      : output.status === 'consistent',
    referencesResolved: quotes.every((quote) => typeof quote === 'string'),
    relevantEvidence:
      !control.expectedConflict ||
      quotes.some((quote) => quote !== undefined && /几个乘客下船/.test(quote)),
  };
}

/** Experimental isolation of one rule; neither labels nor other readers' output enter the prompt. */
export async function evaluateFactualFocus(
  runtime: DshRuntimeAdapter,
  settings: TextModelSettings,
  source: SeriesCreativeDocumentContext,
) {
  const controls = await Promise.all(
    createFactualFocusControls(source).map(async (control) => {
      const started = Date.now();
      try {
        const output = await reviewScreenplayConstraint(
          runtime,
          settings,
          control.rule,
          control.text,
          { source: control.source, subject: control.subject },
        );
        const checks = checkFactualFocusFinding(control, output);
        return {
          name: control.name,
          elapsedMs: Date.now() - started,
          output,
          evidenceQuotes: output.evidenceQuotes,
          checks,
          passed: Object.values(checks).every(Boolean),
        };
      } catch (error) {
        return {
          name: control.name,
          elapsedMs: Date.now() - started,
          failure: error instanceof Error ? error.message : String(error),
          passed: false,
        };
      }
    }),
  );
  return { controls, passed: controls.every((control) => control.passed) };
}
