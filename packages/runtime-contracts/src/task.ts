import { z } from 'zod';

export const runtimeTaskDomainSchema = z.enum([
  'project',
  'story',
  'characters',
  'storyline',
  'screenplay',
  'character_visual',
  'media_generation',
]);

/** Semantic interpretation is explicit; the original request remains host-owned. */
export const runtimeTaskIntentSchema = z
  .object({
    objective: z.string().trim().min(1).max(2000),
    mode: z.enum(['answer', 'edit', 'create_project']),
    deliverable: z.enum([
      'answer',
      'project',
      'story',
      'characters',
      'storyline',
      'screenplay',
      'character_visual',
      'media_generation',
    ]),
    writeDomains: z.array(runtimeTaskDomainSchema).max(7),
    authorizationQuote: z.string().max(4000),
    continuesPrevious: z.boolean(),
    constraints: z.array(z.string().max(1000)).max(20),
  })
  .strict()
  .superRefine((intent, context) => {
    if (
      intent.mode === 'answer' &&
      (intent.deliverable !== 'answer' ||
        intent.writeDomains.length !== 0 ||
        intent.authorizationQuote !== '')
    ) {
      context.addIssue({ code: 'custom', message: 'An answer task cannot authorize writes.' });
    }
    if (
      intent.mode !== 'answer' &&
      (intent.deliverable === 'answer' ||
        intent.authorizationQuote.trim().length < 2 ||
        !intent.writeDomains.includes(intent.deliverable))
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'A write task needs a deliverable, matching domain and a verbatim user authorization quote.',
      });
    }
    if (intent.mode === 'create_project' && !intent.writeDomains.includes('project')) {
      context.addIssue({ code: 'custom', message: 'Project creation needs the project domain.' });
    }
  });

export const runtimeTaskIntentJsonSchema = z.toJSONSchema(runtimeTaskIntentSchema);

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
  const namespace = name.split('.')[0];
  if (namespace === 'cast') return 'characters';
  if (namespace === 'world') return 'story';
  const result = runtimeTaskDomainSchema.safeParse(namespace);
  return result.success ? result.data : undefined;
}
