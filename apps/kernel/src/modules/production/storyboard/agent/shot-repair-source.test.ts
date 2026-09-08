import { describe, expect, it } from 'vitest';
import { fullShotRepairSource } from './shot-repair-source';
describe('full-candidate repair context', () => {
  it('removes only historical shots and retains exact formal source and user request', () => {
    const context = {
      currentShots: [{ purpose: '旧版走位' }],
      scene: {
        scriptElements: [{ text: '原台词「别走」。', index: 0 }],
        note: 'currentShots 是资料中的普通文字',
      },
      subjects: [{ name: '梅姨' }],
      delivery: { frameRate: 24 },
    };
    const suffix =
      '</scene_context>\n<creator_request>保留导演方案，重新设计镜头。</creator_request>';
    const prompt = `<scene_context>${JSON.stringify(context)}${suffix}`;
    const result = fullShotRepairSource(prompt);
    expect(result).toBe(
      `<scene_context>${JSON.stringify({ scene: context.scene, subjects: context.subjects, delivery: context.delivery })}${suffix}`,
    );
    expect(context.currentShots).toHaveLength(1);
  });
  it.each([
    '普通正式上下文',
    '<scene_context>{bad}</scene_context>',
    '<scene_context>[]</scene_context>',
    '<scene_context>null</scene_context>',
    '<scene_context>{"currentShots":[]}',
  ])('preserves unrecognized source envelopes: %s', (source) => {
    expect(fullShotRepairSource(source)).toBe(source);
  });
});
