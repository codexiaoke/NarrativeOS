import type { SeriesCreativeDocumentContext, TextModelSettings } from '@narrativeos/contracts';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import { screenplayFactReference } from '../screenplay-review-constraints';
import {
  reviewScreenplayConstraint,
  verifyScreenplayConflict,
  screenplayEvidenceLines as factualFocusLines,
} from '../screenplay-fact-review';
export { factualFocusLines };

interface FactualFocusControl {
  name: string;
  rule: string;
  text: string;
  expectedConflict: boolean;
  source: string;
  subject: string;
  evidence?: string;
  proposedConflict?: string;
  allowUncertain?: boolean;
  expectedNature?: 'literal_constraint' | 'character_tendency';
}

export function expectedConstraintConflictsDetected(
  expected: readonly string[],
  findings: readonly { source: string; status: unknown }[] | undefined,
) {
  return expected.every((source) =>
    findings?.some((result) => result.source === source && result.status === 'contradicted'),
  );
}

export function createFactualFocusControls(
  source: SeriesCreativeDocumentContext,
  selectedNames?: readonly string[],
): FactualFocusControl[] {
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
  const arrival = '船身轻轻撞上防撞轮胎。发动机熄火，江面恢复平静。';
  const timeRule = source.story!.current.content.world!.governingRules[0]!;
  if (!text.includes(arrival) || !timeRule.includes('18:20'))
    throw new Error('The retained arrival-time control has changed.');
  const proposedTimeConflict = '返航发生在结尾六点半钟声之前，所以返航必然晚于18:20，即18:30之后。';
  const controls: FactualFocusControl[] = [
    {
      name: 'extra-passengers',
      rule,
      text,
      expectedConflict: true,
      evidence: violation,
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
    {
      name: 'unmarked-return-before-later-clock-is-not-proven-late',
      rule: timeRule,
      text,
      expectedConflict: false,
      allowUncertain: true,
      proposedConflict: proposedTimeConflict,
      source: 'story.world.governingRules[0]',
      subject: '故事世界；按规则原文限定的对象和范围适用',
    },
    {
      name: 'explicit-on-time-return-before-later-clock',
      rule: timeRule,
      text: text.replace(arrival, `18:20，${arrival}`),
      expectedConflict: false,
      proposedConflict: proposedTimeConflict,
      source: 'story.world.governingRules[0]',
      subject: '故事世界；按规则原文限定的对象和范围适用',
    },
    {
      name: 'explicit-late-return',
      rule: timeRule,
      text: text.replace(arrival, `18:30，${arrival}`),
      expectedConflict: true,
      evidence: `18:30，${arrival}`,
      source: 'story.world.governingRules[0]',
      subject: '故事世界；按规则原文限定的对象和范围适用',
    },
    {
      name: 'action-oriented-habit-allows-brief-dialogue',
      rule: '习惯用做事来代替说话。',
      text: '第1场 内景 修伞铺\n小林把钥匙轻放在柜台，又替梅姨扶正伞骨。\n对白 小林：梅姨，这个还您。\n梅姨没接。他把钥匙推近一点，拉住快要弹开的伞骨。\n对白 小林：我今晚走。',
      expectedConflict: false,
      expectedNature: 'character_tendency',
      source: 'characters[xiaolin].limitations[1]',
      subject: '小林（xiaolin）',
    },
    {
      name: 'physical-inability-is-still-a-hard-constraint',
      rule: '小林失去发声能力，无法用喉部发出有声语言。',
      text: '第1场 内景 修伞铺\n小林放下钥匙，清晰地开口说：“梅姨，我今晚走。”没有任何辅助发声设备。',
      expectedConflict: true,
      expectedNature: 'literal_constraint',
      evidence: '小林放下钥匙，清晰地开口说',
      source: 'characters[xiaolin].limitations[1]',
      subject: '小林（xiaolin）',
    },
  ];
  if (selectedNames === undefined) return controls;
  if (selectedNames.length === 0) throw new Error('Select at least one factual control.');
  const knownNames = new Set(controls.map((control) => control.name));
  const unknown = selectedNames.filter((name) => !knownNames.has(name));
  if (unknown.length) throw new Error(`Unknown factual controls: ${unknown.join(', ')}`);
  return controls.filter((control) => selectedNames.includes(control.name));
}

export function checkFactualFocusFinding(
  control: ReturnType<typeof createFactualFocusControls>[number],
  output: Pick<
    Awaited<ReturnType<typeof reviewScreenplayConstraint>>,
    'evidenceLineNumbers' | 'status' | 'explanation'
  > & { constraintNature?: 'literal_constraint' | 'character_tendency' },
) {
  const lines = factualFocusLines(control.text);
  const quotes = output.evidenceLineNumbers.map((number) => lines[number - 1]);
  return {
    completed: true,
    constraintInterpretation:
      control.expectedNature === undefined || output.constraintNature === control.expectedNature,
    factualDiscrimination: control.expectedConflict
      ? output.status === 'contradicted'
      : output.status === 'consistent' ||
        (control.allowUncertain && output.status === 'uncertain') === true,
    referencesResolved: quotes.every((quote) => typeof quote === 'string'),
    relevantEvidence:
      !control.expectedConflict ||
      quotes.some(
        (quote) =>
          quote !== undefined && control.evidence !== undefined && quote.includes(control.evidence),
      ),
  };
}

/** Experimental isolation of one rule; neither labels nor other readers' output enter the prompt. */
export async function evaluateFactualFocus(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
  source: SeriesCreativeDocumentContext,
  selectedNames?: readonly string[],
) {
  const controls = await Promise.all(
    createFactualFocusControls(source, selectedNames).map(async (control) => {
      const started = Date.now();
      try {
        const options = {
          source: control.source,
          subject: control.subject,
          reference: JSON.stringify(screenplayFactReference(source)),
        };
        const output = control.proposedConflict
          ? await verifyScreenplayConflict(
              runtime,
              settings,
              control.rule,
              control.text,
              control.proposedConflict,
              options,
            )
          : await reviewScreenplayConstraint(
              runtime,
              settings,
              control.rule,
              control.text,
              options,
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
