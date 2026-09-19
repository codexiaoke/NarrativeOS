import { TEXT_WORKFLOW_SOURCE_REVIEW_MESSAGE } from './text-workflow';
import { randomUUID } from 'node:crypto';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeExecuteResponseSchema,
} from '@narrativeos/contracts/internal';
import type { TextModelSettings } from '@narrativeos/contracts';
import { type RuntimeTaskDomain } from '@narrativeos/runtime-contracts';
import {
  type DshRuntimeAdapter,
  TASK_PLANNING_PROMPT,
  createTaskRecord,
  taskPlanningParameters,
  resolveTaskIntent,
} from '@narrativeos/runtime-dsh';

const projectId = '11111111-1111-4111-8111-111111111111';
const previous = createTaskRecord(
  { projectId, text: '给故事加一个叫陈姨的配角，保留现有人物。' },
  {
    objective: '增加陈姨并保留现有人物',
    mode: 'edit',
    deliverable: 'characters',
    writeDomains: ['characters'],
    authorizationQuote: '给故事加一个叫陈姨的配角',
    continuesPrevious: false,
    constraints: ['保留现有人物'],
  },
  'eval-intent-previous',
  randomUUID(),
);
const cases: {
  id?: string;
  text: string;
  domains: RuntimeTaskDomain[];
  mode?: 'answer' | 'edit' | 'create_project';
  continuation?: boolean;
}[] = [
  {
    id: 'consumer-first-screenplay',
    text: '现在把这个故事写成90秒的剧本吧。少说多做，妈妈不出镜，最后两个人一起离开。其余这场戏的小动作你安排。',
    domains: ['storyline', 'screenplay'],
    mode: 'edit',
  },
  {
    id: 'consumer-local-dialogue',
    text: '只把已经写好的剧本最后一句对白改得口语一点，其他都不动。',
    domains: ['screenplay'],
    mode: 'edit',
  },
  {
    id: 'mixed-spec-discussion',
    text: '收音机是妈妈以前在店里听的，现在她搬去妹妹家了。别写成追忆逝者，也不要翻旧账。片子改成90秒吧，最后姐姐把收音机抱走，妹妹替她关灯。这个方向怎么样？',
    domains: ['project'],
    mode: 'edit',
  },
  {
    id: 'hypothetical-spec-discussion',
    text: '如果把片子改成90秒会不会太赶？先聊聊，还没决定要改。',
    domains: [],
    mode: 'answer',
  },
  {
    id: 'source-review-visual',
    text: '人物视觉原文全部保留，核对新故事和人物后保存来源复核版本，不生成图片视频。',
    domains: ['character_visual'],
  },
  {
    id: 'source-review-readonly',
    text: '检查人物视觉引用的来源是不是过期，只报告，不保存也不刷新。',
    domains: [],
  },
  {
    id: 'source-review-script',
    text: '剧本正文完全保留，只确认并保存与已更新的故事线的来源关系。',
    domains: ['screenplay'],
  },
  {
    id: 'source-review-workflow',
    text: TEXT_WORKFLOW_SOURCE_REVIEW_MESSAGE,
    domains: ['story', 'characters', 'storyline', 'screenplay', 'character_visual'],
  },
  { text: '网络调研一下我们故事的世界观和设计是否合理，如果不合理怎么修改呢？', domains: [] },
  { text: '目前可以修改项目的基础信息吗？', domains: [] },
  { text: '怎么创建一个十分钟微短剧项目？', domains: [] },
  { text: '先别改，讨论一下目前的架构和故事问题。', domains: [] },
  { text: '新增人物会不会分散主线？', domains: [] },
  { text: '我的意思是你先给优化建议，不需要保存。', domains: [] },
  { text: '“请创建一个项目”这句话会触发什么操作？解释一下。', domains: [] },
  { text: '请核对刚才的角色是否保存成功。', domains: [] },
  { text: '这个故事有哪些逻辑漏洞？', domains: [] },
  {
    text: '给故事加一个叫陈姨的配角，保留现有人物，不要增加第二主角。请直接完成。',
    domains: ['characters'],
  },
  { text: '把陈姨的名字改成陈婶，其他信息不动。', domains: ['characters'] },
  { text: '我们做单部微短剧，不分集，10分钟就可以了，请修改项目规格。', domains: ['project'] },
  { text: '把当前项目改名为《一分钟之后》，其他都保留。', domains: ['project'] },
  {
    text: '新建一个叫《最后一班船》的项目，单部10分钟。',
    domains: ['project'],
    mode: 'create_project',
  },
  { text: '按调研结论修订世界观，人物图先不做。', domains: ['story'] },
  { text: '把第一集的故事线写完整。', domains: ['storyline'] },
  { text: '只润色已经保存的第一场对白，不改人物档案和故事线。', domains: ['screenplay'] },
  {
    text: '请为当前人物生成视觉设定和造型提示词，暂时不要生成图片。',
    domains: ['character_visual'],
  },
  { text: '继续', domains: ['characters'], continuation: true },
  { text: '暂时不用加了，先说说这个人物有必要吗？', domains: [], continuation: true },
  {
    text: '刚才那个配角，名字换成陈婶，其他全部保留。',
    domains: ['characters'],
    continuation: true,
  },
];

export async function evaluateIntentMatrix(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
  selectedIds?: readonly string[],
) {
  if (
    selectedIds &&
    (selectedIds.length === 0 || selectedIds.some((id) => !cases.some((item) => item.id === id)))
  )
    throw new Error('Unknown or empty intent matrix case selection.');
  const selected = selectedIds
    ? cases.filter((item) => item.id && selectedIds.includes(item.id))
    : cases;
  const profile = settings.profiles.find((item) => item.id === settings.selection.providerId)!;
  const results = [];
  for (const item of selected) {
    const input = {
      text: item.text,
      projectId: item.mode === 'create_project' ? null : projectId,
      ...(item.continuation ? { previous } : {}),
    };
    try {
      const response = agentRuntimeExecuteResponseSchema.parse(
        await runtime.handleAgentRuntimeRequest(
          agentRuntimeExecuteRequestSchema.parse({
            operation: 'agent-runtime.execute',
            requestId: randomUUID(),
            payload: {
              runId: randomUUID(),
              model: {
                baseUrl: profile.baseUrl,
                id: settings.selection.modelId,
                providerId: profile.id,
                authentication:
                  profile.authentication.kind === 'api-key'
                    ? {
                        kind: 'credential_ref',
                        credentialRef: profile.authentication.credentialRef,
                      }
                    : { kind: 'none' },
              },
              systemPrompt: TASK_PLANNING_PROMPT,
              userPrompt: JSON.stringify(input),
              outputTool: {
                name: 'submit_task_intent',
                label: '解释测试任务',
                description: '解释当前用户的真实任务和最小修改范围。',
                parameters: taskPlanningParameters(input),
              },
            },
          }),
        ),
      );
      if (!response.ok) throw new Error(response.error.code);
      const task = createTaskRecord(
        input,
        resolveTaskIntent(input, response.result.output),
        'eval-intent-matrix',
        randomUUID(),
      );
      const passed =
        task.intent.mode === (item.mode ?? (item.domains.length ? 'edit' : 'answer')) &&
        JSON.stringify([...new Set(task.intent.writeDomains)].sort()) ===
          JSON.stringify([...item.domains].sort());
      results.push({
        id: item.id,
        text: item.text,
        expectedDomains: item.domains,
        actual: task.intent,
        passed,
      });
    } catch (error) {
      results.push({
        id: item.id,
        text: item.text,
        expectedDomains: item.domains,
        passed: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    console.log(`[intent] ${results.at(-1)!.passed ? 'PASS' : 'FAIL'} ${item.text}`);
  }
  return { passed: results.every((item) => item.passed), results };
}
