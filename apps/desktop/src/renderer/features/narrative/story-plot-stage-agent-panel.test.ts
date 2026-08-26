import { describe, expect, it } from 'vitest';

import { plotStageRunFailureMessage } from './story-plot-stage-agent-presentation';

describe('plotStageRunFailureMessage', () => {
  it('turns stable Agent failure codes into actionable guidance', () => {
    expect(plotStageRunFailureMessage('MODEL_OUTPUT_TRUNCATED')).toContain('减少本轮场景或节拍');
    expect(plotStageRunFailureMessage('TOOL_ARGUMENTS_REJECTED')).toContain('没有通过校验');
    expect(plotStageRunFailureMessage('PROVIDER_STREAM_ERROR')).toBe(
      '这次没有生成候选，请重新发送。',
    );
  });
});
