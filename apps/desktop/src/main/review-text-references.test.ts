import { expect, test } from 'vitest';
import { createReviewTextReferences } from './review-text-references';

test('labels preserve all original text and recover exact nested paths across repeated passages', () => {
  const text = ` 他说：“没收下！”\n${'长'.repeat(520)}；再回来。`;
  const candidate = { scenes: [{ text }, { text }], empty: '', count: 2 };
  const refs = createReviewTextReferences({ text }, candidate);
  const annotated = refs.candidate as typeof candidate;
  for (const [index, scene] of annotated.scenes.entries()) {
    const ids = [...scene.text.matchAll(/\[(c\d+)\]/g)].map((match) => match[1]!);
    expect(ids.map((id) => refs.resolve(id).quote).join('')).toBe(text);
    for (const id of ids)
      expect(refs.resolve(id)).toMatchObject({
        origin: 'candidate',
        path: ['scenes', index, 'text'],
      });
  }
  expect(annotated.empty).toBe('');
  expect(annotated.count).toBe(2);
  expect(candidate.scenes[0]!.text).toBe(text);
  expect(refs.resolve('s1', 'source').path).toEqual(['text']);
});

test('rejects invented IDs and cross-origin repair targets instead of guessing evidence', () => {
  const refs = createReviewTextReferences({ text: '正式事实。' }, { text: '候选原句。' });
  expect(() => refs.resolve('c999')).toThrow('原文编号');
  expect(() => refs.resolve('s1', 'candidate')).toThrow('来源不符');
  expect(() => refs.resolve('c1', 'source')).toThrow('来源不符');
});

test('does not issue repair IDs for structural enums, IDs or key arrays', () => {
  const candidate = {
    sceneKey: 'scene-1',
    kind: 'action',
    elements: [
      { kind: 'action', text: '姐姐关掉头顶的灯。' },
      { kind: 'dialogue', characterKey: 'older_sister', text: '走吧。' },
    ],
    storylineEventKeys: ['event-1'],
  };
  const refs = createReviewTextReferences({}, candidate);

  expect(refs.candidate).toEqual({
    ...candidate,
    elements: [
      { kind: 'action', text: '[c1]姐姐关掉头顶的灯。' },
      { kind: 'dialogue', characterKey: 'older_sister', text: '[c2]走吧。' },
    ],
  });
  expect(refs.ids('candidate')).toEqual(['c1', 'c2']);
  expect(refs.resolve('c1')).toMatchObject({ path: ['elements', 0, 'text'] });
  expect(refs.resolve('c2')).toMatchObject({ path: ['elements', 1, 'text'] });
});
