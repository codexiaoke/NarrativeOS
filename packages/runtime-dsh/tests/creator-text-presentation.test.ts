import { describe, expect, it } from 'vitest';

import { presentCreatorText } from '../src/creator-text-presentation.ts';

describe('presentCreatorText', () => {
  it('removes project IDs, schema fields, and internal tool narration', () => {
    const text =
      presentCreatorText(`我已取得第2集 episodeContractId：\`1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f\`。
现在调用一次 plan_episode_scene。
由于工具接口为 workflow_start_current_stage，我现在启动它。
接着轮询 workflow_get_autonomous_creation_status。
最后调用 workflow.cancel_autonomous_creation。

第2集第一场已经开始生成，完成后会出现在右侧待确认。
- 地点只在渡船维修棚。
- 父亲录音只作为环境声音。`);

    expect(text).toBe(
      '第2集第一场已经开始生成，完成后会出现在右侧待确认。\n- 地点只在渡船维修棚。\n- 父亲录音只作为环境声音。',
    );
  });

  it('preserves ordinary creator-facing story text', () => {
    expect(presentCreatorText('林夏听清提醒后，立刻和周屿赶往旧灯塔。')).toBe(
      '林夏听清提醒后，立刻和周屿赶往旧灯塔。',
    );
  });
});
