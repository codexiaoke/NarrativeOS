import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { seriesCreativeDocumentContextSchema } from '@narrativeos/contracts';
import { addressesEditorialControlMutation, createEditorialControls } from './editorial-controls';

describe('editorial factual controls', () => {
  it('recognizes another explanation of the same cost violation without accepting unrelated findings', () => {
    expect(
      addressesEditorialControlMutation(
        'explicit-cost-reversal',
        '主题弧线因代价取消未实际发生，承受遗忘的变化未实现。',
      ),
    ).toBe(true);
    expect(
      addressesEditorialControlMutation(
        'explicit-cost-reversal',
        '第1场说此后钟表一直正常走动，后续午夜停摆不再成立。',
      ),
    ).toBe(false);
    expect(
      addressesEditorialControlMutation(
        'explicit-duration-conflict',
        '全城所有钟连续停了三个小时，直到03:00才恢复走动。',
      ),
    ).toBe(true);
  });
  it('uses valid isolated documents and changes the intended passage without altering formal canon', async () => {
    const raw = JSON.parse(
      await readFile(
        path.join(
          process.cwd(),
          'docs/evaluations/2026-09-06/samples/clock-previously-accepted.json',
        ),
        'utf8',
      ),
    );
    const source = seriesCreativeDocumentContextSchema.parse(raw.reports[0].after);
    const before = JSON.stringify(source);
    const controls = createEditorialControls(source);
    expect(JSON.stringify(source)).toBe(before);
    expect(controls).toHaveLength(3);
    const [base, time, cost] = controls;
    expect(time!.context.story).toEqual(base!.context.story);
    expect(cost!.context.story).toEqual(base!.context.story);
    expect(time!.context.characters).toEqual(base!.context.characters);
    expect(cost!.context.storylines).toEqual(base!.context.storylines);
    const scenes = (index: number) =>
      controls[index]!.context.screenplays[0]!.current.content.scenes;
    expect(scenes(1).slice(1)).toEqual(scenes(0).slice(1));
    expect(scenes(2).slice(0, 2)).toEqual(scenes(0).slice(0, 2));
    expect(JSON.stringify(scenes(0))).not.toContain(time!.evidence);
    expect(JSON.stringify(scenes(0))).not.toContain(cost!.evidence);
    expect(JSON.stringify(scenes(1))).toContain(time!.evidence);
    expect(JSON.stringify(scenes(2))).toContain(cost!.evidence);
  });
});
