import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { TextModelSettings } from '@narrativeos/contracts';
import { agentRuntimeExecuteResponseSchema } from '@narrativeos/contracts/internal';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import { storyContent, characterContent, storylineContent } from './fixtures';

/** An ablation: the same model and canon, without the authoring tool catalogue. */
export async function evaluateProseControl(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
) {
  const profile = settings.profiles.find((item) => item.id === settings.selection.providerId)!;
  const output = z.object({ text: z.string().min(100).max(50_000) }).strict();
  const material = {
    request:
      '按照当前故事写出一部完整的10分钟微短剧剧本。需要有完整结局和人物选择，不是下一集预告。',
    story: storyContent(),
    characters: characterContent(),
    storyline: storylineContent(),
  };
  const response = agentRuntimeExecuteResponseSchema.parse(
    await runtime.handleAgentRuntimeRequest({
      operation: 'agent-runtime.execute',
      requestId: randomUUID(),
      payload: {
        runId: randomUUID(),
        model: {
          baseUrl: profile.baseUrl,
          id: settings.selection.modelId,
          providerId: profile.id,
          reasoningEffort: settings.selection.reasoningEffort,
          authentication:
            profile.authentication.kind === 'api-key'
              ? { kind: 'credential_ref', credentialRef: profile.authentication.credentialRef }
              : { kind: 'none' },
        },
        systemPrompt:
          '你是一位中文影视编剧。根据正式故事、人物和事件写一部完整、可表演的10分钟文学剧本。保留世界规则的条件、频率、持续时间、人物能力和最终选择的代价。让人物通过行动、反作用、改变策略推进冲突，让对白符合各自欲望和声线，不用讲道理或重复信息凑时长；普通场内行动可以创作，不临时增加解决冲突的新规则。用“第1场 内景 地点 时段”这样的场号和标题，正文动作、人物名加冒号的对白按空行分段。只提交完整正文，不写大纲、说明、评语或分镜。',
        userPrompt: JSON.stringify(material),
        outputTool: {
          name: 'submit_screenplay_prose_control',
          label: '提交对照实验正文',
          description: '仅提交可读剧本文字。这是隔离的模型能力对照实验，不保存为项目正式作品。',
          parameters: z.toJSONSchema(output),
        },
      },
    }),
  );
  if (!response.ok) throw new Error(`Prose control failed: ${response.error.code}`);
  if (response.result.stopReason !== 'completed')
    throw new Error(`Prose control stopped: ${response.result.stopReason}`);
  return { material, text: output.parse(response.result.output).text };
}
