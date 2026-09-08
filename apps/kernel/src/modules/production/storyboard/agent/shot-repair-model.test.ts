import { describe, expect, it } from 'vitest';
import { modelForShotStateRepair } from './shot-repair-model';
describe('state repair reasoning selection', () => {
  it('enables reasoning only for tested native M3 defaults', () => {
    for (const host of ['api.minimax.cn', 'api.minimaxi.com', 'api.minimax.io']) {
      const model = {
        id: 'MiniMax-M3',
        baseUrl: `https://${host}/v1/`,
        providerId: 'configured-profile',
      };
      expect(modelForShotStateRepair(model)).toEqual({ ...model, reasoningEffort: 'low' });
      expect(model).not.toHaveProperty('reasoningEffort');
    }
  });
  it('retains explicit effort and unrelated model/provider contracts', () => {
    for (const model of [
      { id: 'MiniMax-M3', baseUrl: 'https://api.minimax.cn/v1', reasoningEffort: 'off' },
      { id: 'MiniMax-M3', baseUrl: 'https://api.minimax.cn/v1', reasoningEffort: 'medium' },
      { id: 'MiniMax-M3', baseUrl: 'https://proxy.example/v1' },
      { id: 'MiniMax-M3', baseUrl: 'https://api.minimax.cn/anthropic' },
      { id: 'MiniMax-M2.7', baseUrl: 'https://api.minimax.cn/v1' },
      { id: 'MiniMax-M3', baseUrl: 'http://api.minimax.cn/v1' },
    ])
      expect(modelForShotStateRepair(model)).toBe(model);
  });
});
