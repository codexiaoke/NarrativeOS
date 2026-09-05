import { describe, expect, it } from 'vitest';
import { parseSceneText } from './screenplay-scene-text';

describe('readable scene text', () => {
  const characters = [{ name: '林钟', characterKey: 'lin' }];
  it('preserves colon-containing action prose and multi-line dialogue', () => {
    expect(
      parseSceneText('动作：表盘上写着：午夜。\n\n对白 lin：第一句。\n第二句。', characters),
    ).toMatchObject([
      { kind: 'action', text: '表盘上写着：午夜。' },
      {
        kind: 'dialogue',
        characterKey: 'lin',
        text: '第一句。\n第二句。',
        presentation: 'on_screen',
        targetDurationMilliseconds: null,
      },
    ]);
  });
  it('rejects ambiguous names, broken dialogue and JSON instead of silently treating them as action', () => {
    expect(() =>
      parseSceneText('对白 林钟：等等。', [...characters, { name: '林钟', characterKey: 'lin2' }]),
    ).toThrow(/唯一正式人物/u);
    expect(() => parseSceneText('对白 林钟 等等。', characters)).toThrow(/对白格式/u);
    expect(() => parseSceneText('{"elements":[]}', characters)).toThrow(/不能传入 JSON/u);
  });
  it('recognizes conventional dialogue by exact formal name, including performance cues', () => {
    expect(parseSceneText('林钟（压低声音）：别碰它。\n\n林钟：等等。', characters)).toMatchObject([
      { kind: 'dialogue', characterKey: 'lin', deliveryIntent: '压低声音', text: '别碰它。' },
      { kind: 'dialogue', characterKey: 'lin', text: '等等。' },
    ]);
  });
});
