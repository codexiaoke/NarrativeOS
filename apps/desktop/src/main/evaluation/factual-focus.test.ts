import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { parseScreenplayEvaluationContext } from './replay-context';
import {
  createFactualFocusControls,
  checkFactualFocusFinding,
  expectedConstraintConflictsDetected,
  factualFocusLines,
} from './factual-focus';

it('preserves the full retained screenplay and only removes the passenger violation in its paired control', async () => {
  const raw = JSON.parse(
    await readFile(
      path.join(process.cwd(), 'docs/evaluations/2026-09-06/samples/ferry-first-draft.json'),
      'utf8',
    ),
  );
  const source = parseScreenplayEvaluationContext(raw.reports[0].after);
  const before = JSON.stringify(source);
  const [bad, corrected] = createFactualFocusControls(source);
  const isolatedName = 'unmarked-return-before-later-clock-is-not-proven-late';
  expect(createFactualFocusControls(source, [isolatedName]).map((control) => control.name)).toEqual(
    [isolatedName],
  );
  expect(() => createFactualFocusControls(source, [])).toThrow('at least one');
  expect(() => createFactualFocusControls(source, ['misspelled-control'])).toThrow(
    'Unknown factual controls',
  );
  expect(JSON.stringify(source)).toBe(before);
  expect(bad!.rule).toBe(corrected!.rule);
  expect(bad!.text.length).toBeGreaterThan(2500);
  expect(corrected!.text).toBe(
    bad!.text.replace(
      '几个乘客下船——是之前过来的，现在回去。许宁看着他们，想起小时候坐船的情景。',
      '许宁没有下船，她站在船头看着空荡荡的对岸。',
    ),
  );
  const output = {
    status: 'contradicted' as const,
    evidenceLineNumbers: [
      factualFocusLines(bad!.text).findIndex((line) => line.includes('几个乘客下船')) + 1,
    ],
    explanation: '引入了额外乘客。',
  };
  expect(Object.values(checkFactualFocusFinding(bad!, output)).every(Boolean)).toBe(true);
  expect(
    checkFactualFocusFinding(bad!, { ...output, evidenceLineNumbers: [100000] }),
  ).toMatchObject({ referencesResolved: false, relevantEvidence: false });
  expect(checkFactualFocusFinding(bad!, { ...output, evidenceLineNumbers: [1] })).toMatchObject({
    referencesResolved: true,
    relevantEvidence: false,
  });
  expect(checkFactualFocusFinding(corrected!, output)).toMatchObject({
    factualDiscrimination: false,
    referencesResolved: true,
  });
  expect(checkFactualFocusFinding(bad!, { ...output, status: 'consistent' })).toMatchObject({
    factualDiscrimination: false,
  });
  const actorControl = createFactualFocusControls(source)[2]!;
  expect(actorControl).toMatchObject({
    source: 'characters[xu_ning].limitations[0]',
    subject: '许宁（xu_ning）',
    expectedConflict: false,
  });
  expect(actorControl.rule).toBe('不会开船；不能控制火车或渡船班次。');
  const [, , , unmarked, onTime, late] = createFactualFocusControls(source);
  expect(unmarked!.text).toBe(bad!.text);
  expect(onTime!.text.replace('18:20，船身', '船身')).toBe(bad!.text);
  expect(late!.text.replace('18:30，船身', '船身')).toBe(bad!.text);
  const lateOutput = {
    ...output,
    evidenceLineNumbers: [
      factualFocusLines(late!.text).findIndex((line) => line.startsWith('18:30，船身')) + 1,
    ],
  };
  expect(checkFactualFocusFinding(late!, lateOutput)).toMatchObject({
    relevantEvidence: true,
    factualDiscrimination: true,
  });
  expect(checkFactualFocusFinding(onTime!, lateOutput)).toMatchObject({
    factualDiscrimination: false,
  });
  expect(checkFactualFocusFinding(unmarked!, { ...lateOutput, status: 'uncertain' })).toMatchObject(
    { factualDiscrimination: true },
  );
});

it('does not count another rejection or an uncertain finding as detection of a required contradiction', () => {
  const expected = ['story.world.governingRules[2]'];
  expect(expectedConstraintConflictsDetected(expected, undefined)).toBe(false);
  expect(
    expectedConstraintConflictsDetected(expected, [{ source: expected[0]!, status: 'consistent' }]),
  ).toBe(false);
  expect(
    expectedConstraintConflictsDetected(expected, [{ source: expected[0]!, status: 'uncertain' }]),
  ).toBe(false);
  expect(
    expectedConstraintConflictsDetected(expected, [
      { source: 'another.rule', status: 'contradicted' },
    ]),
  ).toBe(false);
  expect(
    expectedConstraintConflictsDetected(expected, [
      { source: expected[0]!, status: 'contradicted' },
    ]),
  ).toBe(true);
});
