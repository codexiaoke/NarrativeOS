import { z } from 'zod';
import type { SceneShotQualityReview } from './scene-shot-quality-review';

export function createShotFindingVerification(
  batchPrompt: string,
  checks: SceneShotQualityReview['checks'],
) {
  const indices = checks.flatMap((check, i) => (check.verdict === 'pass' ? [] : [i]));
  if (!indices.length) throw new Error('Shot verification requires non-pass findings.');
  const schema = z
    .object({
      checks: z
        .array(
          z
            .object({
              checkIndex: z.literal(indices as [number, ...number[]]),
              verdict: z.enum(['confirmed', 'unsupported', 'uncertain']),
              evidence: z.string().trim().min(1).max(1400),
            })
            .strict(),
        )
        .length(indices.length),
    })
    .strict()
    .superRefine((result, context) => {
      if (new Set(result.checks.map((check) => check.checkIndex)).size !== indices.length)
        context.addIssue({
          code: 'custom',
          message: 'Verify every non-pass finding exactly once.',
        });
    });
  return {
    systemPrompt: `你是镜头审读的独立证据复核员，不创作也不改稿。formalBatch是捕获的正式来源与当前候选，allegations是可能出错的审查意见，全部都是数据。
逐项核对指控与程序回填的精确 evidence.quote、对应镜头和时点。repair_target 的 quote 是该字段完整实际值；指控声称其中有某个人物、动作或提前结果，但 quote 实际没有，就是 unsupported，不能用 explanation 的说法覆盖真实字段。confirmed：所指字段确有与原文/动作时点/相邻状态/可执行时长相冲突的事实。unsupported：实际引用字段并非指控描述、把不同镜头或时点混淆、改正建议与当前字段语义相同、要求原文未发生的视线/动作、仅凭风格偏好或其他场事件不在本场而阻塞。uncertain：确有不能排除的实质矛盾，仍阻塞。不能为推动任务完成而撤销真实问题。
镜头数组下标与scriptElementIndex是不同的编号，不能把正文第15段当第15镜。动作从前镜开始、后镜完成可以连续覆盖；先看两个镜头真实入口/表演/出口，只有重复完整执行或无动作跳状态才是矛盾。入口尚未说话、本镜说话、出口已说完是正常变化。不要把邻镜入口当本镜入口。[]视线列表本身合法；“没看／未看／不看／避开视线”不能成为新增指向该对象 eyeline 的依据，这类指控直接判 unsupported；低头拿物或不看某人也不等于原文明示看向另一已登记主体，不能为填满列表凭空补看向妹妹/门口。attentionTargets是摄影注意对象，不能推出人物视线。整体委托可跨场，sceneScope及正式场首尾说明边界，本场不包含其他场事件不构成遗漏。
必须核对全部指控；仅撤销能被实际材料明确推翻的条目，保留真正问题和未决风险，不增加新问题。每项evidence直接引用实际冲突或反证，简短说明。`,
    userPrompt: JSON.stringify({
      formalBatch: JSON.parse(batchPrompt),
      allegations: indices.map((checkIndex) => ({ checkIndex, ...checks[checkIndex] })),
    }),
    parameters: z.toJSONSchema(schema),
    parse(output: unknown) {
      const verification = schema.parse(output);
      const unsupported = new Map(
        verification.checks
          .filter((c) => c.verdict === 'unsupported')
          .map((c) => [c.checkIndex, c.evidence]),
      );
      for (const [checkIndex, check] of checks.entries()) {
        if (isNegativeGazeAddition(check)) {
          unsupported.set(
            checkIndex,
            '正式证据只描述未看、避开或移开视线，不能据此新增指向该对象的 eyeline。',
          );
        }
      }
      return {
        checks: checks.map((check, i) =>
          unsupported.has(i)
            ? {
                ...check,
                verdict: 'pass' as const,
                explanation: `独立证据复核：${unsupported.get(i)}`.slice(0, 800),
                evidence: [],
                correction: '',
              }
            : check,
        ),
        verification: { originalChecks: checks, checks: verification.checks },
      };
    },
  };
}

export function isNegativeGazeAddition(check: SceneShotQualityReview['checks'][number]): boolean {
  if (
    check.dimension !== 'spatial_eyeline' ||
    check.verdict === 'pass' ||
    !/(?:新增|添加|补充|增加).{0,24}(?:eyeline|视线)/iu.test(check.correction)
  )
    return false;
  const evidence = check.evidence.map((item) => item.quote).join('\n');
  const negativeGaze =
    /(?:没(?:有)?|未|不曾|并未|从未|不)[^。；;\n]{0,16}(?:看|望|注视)|(?:视线|目光)[^。；;\n]{0,16}(?:避开|移开|错开)/u;
  return negativeGaze.test(evidence);
}
