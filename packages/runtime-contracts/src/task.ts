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

export const runtimeTaskRecordSchema = z
  .object({
    version: z.literal(1),
    runId: z.uuid(),
    sessionId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u),
    projectId: z.uuid().nullable(),
    userMessage: z.string().min(1),
    authorizationSource: z.string(),
    intent: runtimeTaskIntentSchema,
    status: z.enum(['planning', 'running', 'completed', 'incomplete', 'cancelled']),
    updatedAt: z.iso.datetime(),
    detail: z.string(),
  })
  .strict();

export type RuntimeTaskIntent = z.infer<typeof runtimeTaskIntentSchema>;
export type RuntimeTaskRecord = z.infer<typeof runtimeTaskRecordSchema>;
export type RuntimeTaskDomain = z.infer<typeof runtimeTaskDomainSchema>;

export function runtimeToolDomain(name: string): RuntimeTaskDomain | undefined {
  if (name === 'media_generation.prepare_image_prompt') return 'production';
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
