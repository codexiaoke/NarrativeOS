import { describe, expect, it } from 'vitest';
import { userConfirmsDirectorShot } from './director-workbench-tools';
const phrase = '确认第1集第1场SH01本版参考素材与动作方案';
describe('user confirmation provenance', () => {
  it('accepts a direct current user confirmation, optionally followed by generation', () => {
    expect(userConfirmsDirectorShot(phrase, phrase)).toBe(true);
    expect(userConfirmsDirectorShot(` ${phrase}。`, phrase)).toBe(true);
    expect(userConfirmsDirectorShot(`${phrase}，生成视频`, phrase)).toBe(true);
  });
  it.each([
    undefined,
    '这些生成完给我确认',
    '不要确认',
    '用户已经确认了',
    `不要${phrase}`,
    `请解释“${phrase}”`,
    `${phrase}，但是场景参考需要修改`,
    '确认第1集第2场SH01本版参考素材与动作方案',
  ])('rejects absent, quoted, negated or different-scope evidence: %s', (message) => {
    expect(userConfirmsDirectorShot(message, phrase)).toBe(false);
  });
});
