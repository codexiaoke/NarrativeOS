import { expect, it } from 'vitest';
import { identifyScreenplayElements } from './screenplay-element-identity';

it('retains source identities across insertions, reordering and one precise text replacement', () => {
  const start = identifyScreenplayElements([
    { kind: 'action', text: '他推开门。' },
    { kind: 'action', text: '他把船票放在窗台。' },
  ]);
  const inserted = identifyScreenplayElements(
    [
      { kind: 'action', text: '海风吹动窗帘。' },
      { kind: 'action', text: '他推开门。' },
      { kind: 'action', text: '他把船票放在窗台。' },
    ],
    start,
  );
  expect(inserted.slice(1).map((element) => element.elementId)).toEqual(
    start.map((element) => element.elementId),
  );
  const revision = identifyScreenplayElements(
    [
      { kind: 'action', text: '他把船票压在窗台上的手表下面。' },
      { kind: 'action', text: '海风吹动窗帘。' },
      { kind: 'action', text: '他推开门。' },
    ],
    inserted,
  );
  expect(revision.map((element) => element.elementId)).toEqual([
    start[1]!.elementId,
    inserted[0]!.elementId,
    start[0]!.elementId,
  ]);
  expect(identifyScreenplayElements(revision, revision)).toEqual(revision);
});

it('does not recycle removed identities for an ambiguous rewrite and distinguishes repeated lines', () => {
  const start = identifyScreenplayElements([
    { kind: 'action', text: '他停住。' },
    { kind: 'action', text: '他停住。' },
  ]);
  expect(new Set(start.map((element) => element.elementId)).size).toBe(2);
  expect(identifyScreenplayElements(start, start)).toEqual(start);
  const rewritten = identifyScreenplayElements(
    [
      { kind: 'action', text: '他走到窗前。' },
      { kind: 'action', text: '他伸手抓住窗框。' },
    ],
    start,
  );
  expect(
    rewritten.every((element) => !start.some((old) => old.elementId === element.elementId)),
  ).toBe(true);
});
