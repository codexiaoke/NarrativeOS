import { z } from 'zod';
import { ProjectAgentToolError } from './project-agent-query-service';

const evidenceSchema = z
  .object({
    origin: z.enum(['candidate', 'source']),
    path: z
      .array(z.union([z.string().min(1), z.number().int().nonnegative()]))
      .min(1)
      .max(16),
    quote: z.string().min(1).max(300),
  })
  .strict();

/** An evidence-backed interpretation, never an automatically adopted canon fact. */
export const narrativeStateChecksSchema = z
  .array(
    z
      .object({
        subject: z
          .string()
          .min(1)
          .max(160)
          .describe('同一人物、道具或行动线的稳定标识；已有正式键优先，不把同名物件擅自合并。'),
        dimension: z.enum([
          'possession',
          'location',
          'object_state',
          'knowledge',
          'causality',
          'presentation',
        ]),
        before: z
          .string()
          .min(1)
          .max(300)
          .nullable()
          .describe('此前有依据的状态；未知填 null，不补造。'),
        after: z
          .string()
          .min(1)
          .max(300)
          .nullable()
          .describe('实际动作后的状态；计划、否定或拒收不当成已发生的转移。'),
        reading: z.enum(['enacted', 'negated', 'intended', 'reported', 'uncertain']),
        status: z.enum(['consistent', 'contradicted', 'uncertain']),
        evidence: z.array(evidenceSchema).min(1).max(4),
        explanation: z.string().min(1).max(600),
      })
      .strict(),
  )
  .min(1)
  .max(40);

export const NARRATIVE_STATE_POLICY = `先结合正式资料与完整候选做语义核对，再提出返修问题。禁止关键词匹配推定状态。stateChecks 是待核对的语义解释，不写入正式图谱。
重点沿同一人物、道具和行动线核对持有、位置、物件开合、知情来源、行动前置条件与结果；保留否定、拒绝、假设、愿望、对白中的声称及谎言。比如“把画页推过去，海生没接，又推回她面前”不能当成海生已经收下；没有收起动作不能断言最终入袋。
场景数组是观众观看顺序，故事线事件是事实来源。A → B → A 时沿 A 自己上次已成立的状态检查，不拿 B 的地点或道具覆盖 A。允许有依据的并行、回忆和省略，区分故事发生时间与呈现时间；不能仅因事件编号回退、地点重复或没有轮流换地点就判错。不强制交替；检查切换是否有戏剧作用、回到该线后是否接续状态、是否重复已完成结果。节奏偏好放 uncertainties，不伪装成硬矛盾。
故事线检查 trigger/action/outcome/stateChanges/predecessorEventKeys 的含义是否相容，以及前置条件、人物知情与正式故事是否成立。剧本以 elements 中实际演出的行动和对白为依据；summary/entryText/exitText/productionNotes 是需要核对的声明，不能替换错误正文后假装通过。
只列出重点状态及发现的冲突，不逐句复述全文。每条记录用 evidence.textId 选择宿主标记的原文编号；正式资料选 s 编号，候选选 c 编号。无依据保留 null 和 uncertain。每个 issue 必须给出 stateCheckIndices（stateChecks 的零起始索引），指向确有反证的 contradicted 记录，并包含与 issue.textId 对应的候选证据；每个 contradicted 记录必须有对应 issue。跨动作矛盾需两处不同的原文证据。修改目标必须是最小相关正文或声明字段，不改稳定键、不重排其他场景、不修改上游。证据不足不能触发返修。`;

export function validateNarrativeStateChecks(
  candidate: unknown,
  source: unknown,
  checks: z.infer<typeof narrativeStateChecksSchema>,
  issues: readonly {
    path: (string | number)[];
    candidateQuote: string;
    stateCheckIndices?: number[] | undefined;
    affectedTexts?: { path: (string | number)[] }[] | undefined;
  }[],
): void {
  const invalid = (message: string): never => {
    throw new ProjectAgentToolError('QUALITY_EVIDENCE_INVALID', message);
  };
  for (const check of checks) {
    for (const evidence of check.evidence) {
      let value = evidence.origin === 'candidate' ? candidate : source;
      for (const key of evidence.path) {
        if (!value || typeof value !== 'object' || !Object.hasOwn(value, key))
          invalid('语义状态证据路径不存在，未启动返修或保存。');
        value = (value as Record<string | number, unknown>)[key];
      }
      if (typeof value !== 'string' || !value.includes(evidence.quote))
        invalid('语义状态证据不是对应字段中的原句，未启动返修或保存。');
    }
    if (
      check.status === 'contradicted' &&
      (!check.evidence.some((e) => e.origin === 'candidate') ||
        new Set(check.evidence.map((e) => JSON.stringify(e))).size < 2)
    )
      invalid('状态矛盾必须有候选原文及另一处不同的冲突证据。');
  }
  for (const issue of issues) {
    if (
      !issue.stateCheckIndices?.length ||
      issue.stateCheckIndices.some((index) => checks[index]?.status !== 'contradicted')
    )
      invalid('返修问题必须指向有证据的语义矛盾，不能依据未知状态或猜测返修。');
    if (
      !issue.stateCheckIndices!.some((index) =>
        checks[index]!.evidence.some(
          (e) =>
            e.origin === 'candidate' &&
            JSON.stringify(e.path.map(String)) === JSON.stringify(issue.path.map(String)) &&
            (e.quote.includes(issue.candidateQuote) || issue.candidateQuote.includes(e.quote)),
        ),
      )
    )
      invalid('返修字段与所关联的状态证据不一致，未启动返修或保存。');
    for (const path of [issue.path, ...(issue.affectedTexts ?? []).map((text) => text.path)]) {
      const field = String(path.at(-1));
      if (
        ['sceneKey', 'eventKey', 'characterKey', 'elementId'].includes(field) ||
        path.includes('storylineEventKeys') ||
        path.includes('predecessorEventKeys')
      )
        invalid('语义返修不能修改稳定引用或事件依赖；需要结构调整时单独报告。');
    }
  }
  checks.forEach((check, index) => {
    if (
      check.status === 'contradicted' &&
      !issues.some((issue) => issue.stateCheckIndices?.includes(index))
    )
      invalid('语义审读发现冲突但遗漏了对应问题，不能宣布通过。');
  });
}
