import { z } from 'zod';

import { requestIdSchema } from './protocol';

export const RESEARCH_RUNTIME_SEARCH_OPERATION = 'research-runtime.search' as const;

export const researchProviderIdSchema = z.literal('bing_web');
export const researchLanguageSchema = z.enum(['en', 'ja', 'ko', 'zh']);

export const researchRuntimeSourceSchema = z
  .object({
    excerpt: z.string().trim().min(1).max(1_500),
    language: researchLanguageSchema,
    retrievedAt: z.iso.datetime(),
    title: z.string().trim().min(1).max(300),
    url: z.url().max(1_000),
  })
  .strict()
  .superRefine((source, context) => {
    if (!isPublicHttpsUrl(source.url)) {
      context.addIssue({
        code: 'custom',
        message: 'Research source URL is outside the public HTTPS policy.',
        path: ['url'],
      });
    }
  });

function isPublicHttpsUrl(value: string): boolean {
  return (
    /^https:\/\/(?![^/?#]*@)[^/:?#\s]+(?:[/?#]|$)/iu.test(value) &&
    !/^https:\/\/(?:localhost(?:[/?#]|$)|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/iu.test(
      value,
    ) &&
    !/^https:\/\/[^/?#]*\.local(?:[/?#]|$)/iu.test(value)
  );
}

export const researchRuntimeSearchRequestSchema = z
  .object({
    operation: z.literal(RESEARCH_RUNTIME_SEARCH_OPERATION),
    payload: z
      .object({
        language: researchLanguageSchema,
        maxResults: z.number().int().min(1).max(5),
        providerId: researchProviderIdSchema,
        query: z.string().trim().min(1).max(500),
        taskId: z.uuid(),
      })
      .strict(),
    requestId: requestIdSchema,
  })
  .strict();

export const researchRuntimeSearchResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(RESEARCH_RUNTIME_SEARCH_OPERATION),
      requestId: requestIdSchema,
      result: z.object({ sources: z.array(researchRuntimeSourceSchema).max(5) }).strict(),
    })
    .strict(),
  z
    .object({
      error: z
        .object({
          code: z.string().trim().min(1).max(80),
          message: z.string().trim().min(1).max(300),
          retryable: z.boolean(),
        })
        .strict(),
      ok: z.literal(false),
      operation: z.literal(RESEARCH_RUNTIME_SEARCH_OPERATION),
      requestId: requestIdSchema,
    })
    .strict(),
]);

export type ResearchRuntimeSearchRequest = z.infer<typeof researchRuntimeSearchRequestSchema>;
export type ResearchRuntimeSearchResponse = z.infer<typeof researchRuntimeSearchResponseSchema>;
export type ResearchRuntimeSource = z.infer<typeof researchRuntimeSourceSchema>;
