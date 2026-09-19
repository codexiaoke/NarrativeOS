import { describe, expect, it } from 'vitest';

import { presentCreatorText } from '../src/creator-text-presentation.ts';

describe('presentCreatorText', () => {
  it('preserves research links, URL query IDs, and source tables through internal filtering', () => {
    const citations =
      '参考：[机构原文](https://example.org/a?articleId=1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f&field=report.title)、[技术资料](https://docs.example.org/Radio_(receiver))。';
    expect(presentCreatorText(citations)).toBe(citations);
    const table = '| 来源 | 说明 |\n| --- | --- |\n| [原文](https://example.org/a) | 原始资料 |';
    expect(presentCreatorText(table)).toBe(table);
    expect(presentCreatorText(`核对完成（schema field）。${citations}`)).toBe(
      `核对完成。${citations}`,
    );
    expect(presentCreatorText(`内部 sceneId 在这里。${citations}`)).toBe(citations);
  });
  it('never exposes partial or complete leading think blocks during streaming', () => {
    const reasoning = '  <think>私有过程<think>内部嵌套</think>继续分析</think>\n';
    for (let i = 0; i <= reasoning.length; i++)
      expect(presentCreatorText(reasoning.slice(0, i))).toBe('');
    expect(presentCreatorText(`${reasoning}来源存在门内与门外的矛盾，本次未生成候选。`)).toBe(
      '来源存在门内与门外的矛盾，本次未生成候选。',
    );
    expect(presentCreatorText('<think>未完成的思考')).toBe('');
    expect(presentCreatorText('<think>第一段</think>\n<THINK>第二段</THINK>\n镜头尚未生成。')).toBe(
      '镜头尚未生成。',
    );
  });

  it('preserves literal tags in a fenced example and ordinary creative dialogue', () => {
    expect(presentCreatorText('```xml\n<think>示例</think>\n```')).toBe(
      '```xml\n<think>示例</think>\n```',
    );
    expect(presentCreatorText('小林写下“<think>回家</think>”，随后合上本子。')).toBe(
      '小林写下“<think>回家</think>”，随后合上本子。',
    );
  });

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

  it('keeps the creator-facing result while removing a trailing schema aside', () => {
    expect(
      presentCreatorText(
        '故事、人物与关系一致，可以进入下一步。现在我知道参数格式了——需要 content 包裹，且使用 characterKey 字段。让我正确构建：',
      ),
    ).toBe('故事、人物与关系一致，可以进入下一步。');
  });

  it('keeps the retry count and plain reason while removing a technical field aside', () => {
    expect(
      presentCreatorText(
        '第3场“馆里的告密”停在镜头设计阶段：系统已自动尝试3次，模型生成的镜头机位（如 camera.angleTechniqueIndex 等字段）始终不符合拍摄规则，达到本阶段重试上限后停止。导演方案已就绪，但镜头、分镜与时间轴未能落地。',
      ),
    ).toBe(
      '第3场“馆里的告密”停在镜头设计阶段：系统已自动尝试3次，模型生成的镜头机位始终不符合拍摄规则，达到本阶段重试上限后停止。导演方案已就绪，但镜头、分镜与时间轴未能落地。',
    );
  });

  it('removes prose that exposes formal story schema keys', () => {
    expect(
      presentCreatorText(
        '剧情、人物和结局保持不变。故事真理（storyTruth）保留原文，这是内部精确字段。',
      ),
    ).toBe('剧情、人物和结局保持不变。');
  });

  it('removes internal schema tables without hiding a valid creative result', () => {
    expect(
      presentCreatorText(`作品立场已更新：
| 字段 | 原文 | 修改后 |
| --- | --- | --- |
| thematicArgument.position | 旧立场 | 新立场 |

当前作品立场已更新为“有些告别不是失败”，其余内容保持不变。`),
    ).toBe('作品立场已更新：\n\n当前作品立场已更新为“有些告别不是失败”，其余内容保持不变。');
  });

  it('removes leaked English runtime deliberation while preserving the creator-facing receipt', () => {
    expect(
      presentCreatorText(
        'Got repeatedDispatch=true, which means the dispatch was throttled. I need to wait/check the existing task. Let me use get_scene_task to check progress.',
      ),
    ).toBe('');
    expect(
      presentCreatorText(
        'The two previous dispatches used the same instruction. Stop and report. 系统已经自动接续过一次，本轮没有生成新候选。',
      ),
    ).toBe('系统已经自动接续过一次，本轮没有生成新候选。');
    expect(presentCreatorText('Report. 第 1 场没有生成可采纳的候选。')).toBe(
      '第 1 场没有生成可采纳的候选。',
    );
    expect(presentCreatorText('Dispatch scene 1 from shots — hidden internal instruction.')).toBe(
      '',
    );
    expect(
      presentCreatorText(
        '第一场重新做，动作要拍清楚。 Dispatch scene 1 from shots — hidden internal instruction.',
      ),
    ).toBe('第一场重新做，动作要拍清楚。');
    expect(
      presentCreatorText(
        '先把第二场首尾帧做出来。 User pivoted: read the workspace and call tools.',
      ),
    ).toBe('先把第二场首尾帧做出来。');
    expect(presentCreatorText('No published presets/workflows yet — presets: [].')).toBe('');
    expect(presentCreatorText('Workspace state:')).toBe('');
    expect(presentCreatorText('Workflows: one candidate, no published profile.')).toBe('');
    expect(presentCreatorText('Character reference candidates list: empty.')).toBe('');
    expect(
      presentCreatorText(
        '先把第二场首尾帧做出来。 Read project scene readiness and list scene 2 shots.',
      ),
    ).toBe('先把第二场首尾帧做出来。');
    expect(presentCreatorText('Try the other connection.')).toBe('');
    expect(presentCreatorText('only "人物三视图合图" exists.')).toBe('');
    expect(
      presentCreatorText("The context tool wasn't in this turn's callable list. Let me re-list."),
    ).toBe('');
    expect(
      presentCreatorText(
        "Character visual tools aren't currently loaded. The get_context call showed one role.",
      ),
    ).toBe('');
    expect(presentCreatorText('Now let me check the actual roles per character.')).toBe('');
    expect(presentCreatorText('Confirmed: both characters have all 5 roles already defined.')).toBe(
      '',
    );
    expect(presentCreatorText('Real blocker — ComfyUI unreachable. 本轮没有生成任何图片。')).toBe(
      '本轮没有生成任何图片。',
    );
  });
});
