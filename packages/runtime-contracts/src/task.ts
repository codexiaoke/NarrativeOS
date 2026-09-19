import { z } from 'zod';

export const runtimeTaskDomainSchema = z.enum([
  'project',
  'story',
  'characters',
  'storyline',
  'screenplay',
  'character_visual',
  'production',
  'media_generation',
]);

export const runtimeQuestionOptionSchema = z
  .object({
    description: z.string().trim().min(1).max(500).optional(),
    label: z.string().trim().min(1).max(120),
  })
  .strict();

export const runtimeQuestionItemSchema = z
  .object({
    detail: z.string().trim().min(1).max(20_000).optional(),
    header: z.string().trim().min(1).max(80).optional(),
    id: z.string().trim().min(1).max(120),
    intent: z
      .object({ kind: z.literal('plan-review'), approve: z.string().trim().min(1).max(120) })
      .strict()
      .optional(),
    multiSelect: z.boolean().optional(),
    options: runtimeQuestionOptionSchema.array().min(2).max(5).optional(),
    question: z.string().trim().min(1).max(2_000),
  })
  .strict();

export const runtimeQuestionAnswerItemSchema = z
  .object({
    custom: z.string().trim().min(1).max(2_000).optional(),
    id: z.string().trim().min(1).max(120),
    selected: z.array(z.string().trim().min(1).max(120)).max(5),
  })
  .strict();

export const runtimeQuestionAnswerSchema = z
  .object({ answers: runtimeQuestionAnswerItemSchema.array().min(1).max(3) })
  .strict();

/** Semantic interpretation is explicit; the original request remains host-owned. */
export const runtimeTaskIntentSchema = z
  .object({
    objective: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .describe('用一句话描述用户这次要完成的具体目标，不增加额外工作。'),
    mode: z
      .enum(['answer', 'edit', 'create_project'])
      .describe('answer 是咨询、检查、讨论；edit 是明确委托修改；create_project 是明确新建项目。'),
    deliverable: z.enum(['answer', ...runtimeTaskDomainSchema.options]),
    writeDomains: z
      .array(runtimeTaskDomainSchema)
      .max(runtimeTaskDomainSchema.options.length)
      .describe(
        '只填写实际完成本次委托必需的修改领域。answer 必须是 []；创建项目必须包含 project；修改领域必须包含 deliverable。',
      ),
    readDomains: z
      .array(runtimeTaskDomainSchema)
      .max(runtimeTaskDomainSchema.options.length)
      .optional()
      .describe(
        '只填写回答或完成本次任务前需要读取的项目领域。宿主据此在本回合直接提供只读工具；不读取项目数据时省略。不能用它扩大写入授权。',
      ),
    productionStartingStage: z
      .enum(['continue', 'directing', 'shots', 'storyboard_panels'])
      .optional()
      .describe(
        '本轮文字制作的最早修改阶段，由任务理解确定。首次制作或接续失败用 continue；改变整场导演意图、布局或路线用 directing；局部人物位置纠正、动作、景别、构图、声音或镜头数量修改用 shots；仅关键画面文字用 storyboard_panels。历史失败不能扩大本轮保留范围。',
      ),
    adoptMediaCandidates: z
      .boolean()
      .optional()
      .describe(
        '只有用户本轮明确要求采用已有图片/视频候选或授权自动采用才为 true；仅生成、保留候选、先不要采用必须为 false。不能继承上一轮采用权限。',
      ),
    authorizationQuote: z
      .string()
      .max(4000)
      .describe(
        'edit/create_project 逐字摘录实际行动授权；answer 必须填写空字符串 ""，不要摘录问题。',
      ),
    continuesPrevious: z
      .boolean()
      .describe('当前是否明确接续前一任务；提新问题不能继承旧写入权限。'),
    constraints: z
      .array(z.string().max(1000))
      .max(20)
      .describe('用户明确要求保留、禁止、时长和作品形态等限制。'),
    allowDynamicCreativeQuestions: z
      .boolean()
      .optional()
      .describe(
        '正式创作默认允许讨论后来发现的重要剧情分歧（true 或省略）；仅用户明确委托本任务相关选择时为 false。只允许询问会改变人物行动、核心冲突或结局的内容选择，不能用于技术故障、重试、模型或工具选择。',
      ),
    requiredQuestions: runtimeQuestionItemSchema
      .array()
      .min(1)
      .max(3)
      .optional()
      .describe(
        '仅当故事方向存在会显著改变人物行动、冲突或结局的未决选择时填写。通常只问一个关键问题，可开放提问或给 2–3 个普通用户能理解的选项。用户回答后继续原任务。',
      ),
  })
  .strict()
  .superRefine((intent, context) => {
    const issue = (field: string, message: string) =>
      context.addIssue({ code: 'custom', path: [field], message });
    if (intent.mode === 'answer') {
      if (intent.deliverable !== 'answer')
        issue('deliverable', 'mode=answer 时 deliverable 必须填写 answer。');
      if (intent.writeDomains.length)
        issue('writeDomains', '只读咨询不能授权写入，writeDomains 必须填写空数组 []。');
      if (intent.authorizationQuote !== '')
        issue(
          'authorizationQuote',
          '只读咨询没有写入授权，authorizationQuote 必须填写空字符串 ""，不要摘录问题。',
        );
      if (intent.requiredQuestions)
        issue('requiredQuestions', '探索讨论在自然对话中提问，不创建阻塞正式写作的必答问题。');
      if (intent.allowDynamicCreativeQuestions)
        issue(
          'allowDynamicCreativeQuestions',
          '探索讨论在自然对话中提问，不启用正式写作的阻塞式问答。',
        );
    } else {
      if (intent.deliverable === 'answer')
        issue('deliverable', '写入任务需要指定实际交付领域，不能填写 answer。');
      if (intent.authorizationQuote.trim().length < 2)
        issue('authorizationQuote', '逐字摘录用户委托实际行动的原话，至少两个字符。');
      if (intent.deliverable !== 'answer' && !intent.writeDomains.includes(intent.deliverable))
        issue('writeDomains', `writeDomains 必须包含当前交付领域 ${intent.deliverable}。`);
    }
    if (intent.mode === 'create_project' && !intent.writeDomains.includes('project')) {
      issue('writeDomains', '创建项目时 writeDomains 必须包含 project，例如 ["project"]。');
    }
    if (intent.requiredQuestions) {
      if (
        !intent.writeDomains.some((domain) =>
          ['story', 'characters', 'storyline', 'screenplay'].includes(domain),
        )
      )
        issue('requiredQuestions', '创作方向问题只适用于故事、人物、故事线或剧本写入。');
      const ids = new Set<string>();
      for (const [index, question] of intent.requiredQuestions.entries()) {
        if (ids.has(question.id))
          context.addIssue({
            code: 'custom',
            path: ['requiredQuestions', index, 'id'],
            message: '问题 id 不能重复。',
          });
        ids.add(question.id);
        if (question.options !== undefined && question.options.length > 3)
          context.addIssue({
            code: 'custom',
            path: ['requiredQuestions', index, 'options'],
            message: '剧情确认问题如提供选项，应为 2–3 个。',
          });
        if (question.multiSelect === true)
          context.addIssue({
            code: 'custom',
            path: ['requiredQuestions', index, 'multiSelect'],
            message: '剧情方向问题只能单选。',
          });
        if (question.intent !== undefined)
          context.addIssue({
            code: 'custom',
            path: ['requiredQuestions', index, 'intent'],
            message: '剧情方向问题不能使用计划审批意图。',
          });
      }
    }
    if (
      intent.allowDynamicCreativeQuestions &&
      !intent.writeDomains.some((domain) =>
        ['story', 'characters', 'storyline', 'screenplay'].includes(domain),
      )
    ) {
      issue(
        'allowDynamicCreativeQuestions',
        '过程中的剧情确认只适用于故事、人物、故事线或剧本写入。',
      );
    }
  });

export const runtimeTaskIntentJsonSchema = z.toJSONSchema(runtimeTaskIntentSchema);

const { authorizationQuote: hostQuote, ...planningFields } = runtimeTaskIntentSchema.shape;
void hostQuote;
/** Wire contract shared by the planner and MCP semantic validator. */
export const runtimeTaskPlanningSchema = z
  .object({
    ...planningFields,
    authorizationSource: z
      .enum(['current_message', 'previous_task'])
      .describe(
        '选择真实原话的来源。当前消息已委托行动或只是咨询时选 current_message；只有继续上一项委托时选 previous_task。原话由程序保存。',
      ),
  })
  .strict()
  .superRefine((plan, context) => {
    if (
      plan.authorizationSource === 'previous_task' &&
      (!plan.continuesPrevious || plan.mode === 'answer')
    )
      context.addIssue({
        code: 'custom',
        path: ['authorizationSource'],
        message: 'previous_task 只能用于接续上一写入任务，咨询必须选 current_message。',
      });
    const { authorizationSource: source, ...intent } = plan;
    void source;
    const checked = runtimeTaskIntentSchema.safeParse({
      ...intent,
      authorizationQuote: plan.mode === 'answer' ? '' : '由宿主保留原话',
    });
    if (!checked.success)
      for (const issue of checked.error.issues)
        context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  });

export const runtimeConfirmedDecisionSchema = z
  .object({
    answer: z.string().trim().min(1).max(2_000),
    id: z.string().trim().min(1).max(120).optional(),
    question: z.string().trim().min(1).max(2_000),
  })
  .strict();

/** Bounded host projection of the same conversation, never an authored plot summary. */
export const runtimeCreativeContextSchema = z
  .object({
    conversation: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant', 'decision']),
            runId: z.uuid(),
            text: z.string().max(6000),
            truncated: z.boolean(),
          })
          .strict(),
      )
      .max(24),
    research: z
      .array(
        z
          .object({
            tool: z.enum(['web_search', 'web_fetch']),
            runId: z.uuid(),
            input: z.string().max(1500),
            result: z.string().max(6000),
            failed: z.boolean(),
            truncated: z.boolean(),
          })
          .strict(),
      )
      .max(8),
    omittedConversationItems: z.number().int().nonnegative(),
    omittedResearchItems: z.number().int().nonnegative(),
  })
  .strict();
export type RuntimeCreativeContext = z.infer<typeof runtimeCreativeContextSchema>;

export const runtimeTaskRecordSchema = z
  .object({
    version: z.literal(1),
    runId: z.uuid(),
    sessionId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u),
    projectId: z.uuid().nullable(),
    userMessage: z.string().min(1),
    authorizationSource: z.string(),
    confirmedDecisions: runtimeConfirmedDecisionSchema.array().max(20).optional(),
    creativeContext: runtimeCreativeContextSchema.optional(),
    intent: runtimeTaskIntentSchema,
    status: z.enum(['planning', 'running', 'completed', 'incomplete', 'cancelled']),
    updatedAt: z.iso.datetime(),
    detail: z.string(),
  })
  .strict();

export type RuntimeTaskIntent = z.infer<typeof runtimeTaskIntentSchema>;
export type RuntimeTaskRecord = z.infer<typeof runtimeTaskRecordSchema>;
export type RuntimeTaskDomain = z.infer<typeof runtimeTaskDomainSchema>;
export type RuntimeConfirmedDecision = z.infer<typeof runtimeConfirmedDecisionSchema>;
export type RuntimeQuestionOption = z.infer<typeof runtimeQuestionOptionSchema>;
export type RuntimeQuestionItem = z.infer<typeof runtimeQuestionItemSchema>;
export type RuntimeQuestionAnswerItem = z.infer<typeof runtimeQuestionAnswerItemSchema>;
export type RuntimeQuestionAnswer = z.infer<typeof runtimeQuestionAnswerSchema>;

export function runtimeToolDomain(name: string): RuntimeTaskDomain | undefined {
  if (
    ['media_generation.prepare_image_prompt', 'media_generation.generate_shot_frames'].includes(
      name,
    )
  )
    return 'production';
  if (name === 'director.generate_video') return 'media_generation';
  const namespace = name.split('.')[0];
  if (namespace === 'cast') return 'characters';
  if (namespace === 'world') return 'story';
  if (
    ['director', 'directing', 'storyboard', 'generation', 'production_design'].includes(
      namespace ?? '',
    )
  )
    return 'production';
  const result = runtimeTaskDomainSchema.safeParse(namespace);
  return result.success ? result.data : undefined;
}
