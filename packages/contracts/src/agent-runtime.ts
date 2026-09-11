import { z } from 'zod';

import { aiProviderProfileIdSchema, aiReasoningEffortSchema } from './ai-provider';
import { requestIdSchema } from './protocol';

export const AGENT_RUNTIME_EXECUTE_OPERATION = 'agent-runtime.execute' as const;
export const AGENT_RUNTIME_CANCEL_OPERATION = 'agent-runtime.cancel' as const;

export const MAX_AGENT_USER_PROMPT_CHARACTERS = 120_000;

const jsonSchemaSchema = z.record(z.string().min(1).max(120), z.json());
const agentModelSchema = z
  .object({
    baseUrl: z.url().max(500),
    id: z.string().min(1).max(120),
    providerId: aiProviderProfileIdSchema,
    reasoningEffort: aiReasoningEffortSchema.optional(),
  })
  .strict();
const credentialReferenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      credentialRef: z.string().min(1).max(160),
      kind: z.literal('credential_ref'),
    })
    .strict(),
]);
const resolvedCredentialSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      apiKey: z.string().min(8).max(500),
      kind: z.literal('api_key'),
    })
    .strict(),
]);
const agentExecutionPayloadShape = {
  maxModelSteps: z.number().int().min(1).max(20).optional(),
  outputTool: z
    .object({
      description: z.string().min(1).max(1_000),
      label: z.string().min(1).max(120),
      name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
      parameters: jsonSchemaSchema,
    })
    .strict(),
  runId: z.uuid(),
  systemPrompt: z.string().min(1).max(60_000),
  userPrompt: z.string().min(1).max(MAX_AGENT_USER_PROMPT_CHARACTERS),
} as const;

export const agentRuntimeExecuteRequestSchema = z
  .object({
    operation: z.literal(AGENT_RUNTIME_EXECUTE_OPERATION),
    payload: z
      .object({
        ...agentExecutionPayloadShape,
        model: agentModelSchema.extend({ authentication: credentialReferenceSchema }).strict(),
      })
      .strict(),
    requestId: requestIdSchema,
  })
  .strict();

export const agentHostRuntimeExecuteRequestSchema = z
  .object({
    operation: z.literal(AGENT_RUNTIME_EXECUTE_OPERATION),
    payload: z
      .object({
        ...agentExecutionPayloadShape,
        model: agentModelSchema.extend({ authentication: resolvedCredentialSchema }).strict(),
      })
      .strict(),
    requestId: requestIdSchema,
  })
  .strict();

export const agentRuntimeCancelRequestSchema = z
  .object({
    operation: z.literal(AGENT_RUNTIME_CANCEL_OPERATION),
    payload: z.object({ runId: z.uuid() }).strict(),
    requestId: requestIdSchema,
  })
  .strict();

const agentRuntimeSuccessResponseSchema = z
  .object({
    ok: z.literal(true),
    operation: z.literal(AGENT_RUNTIME_EXECUTE_OPERATION),
    requestId: requestIdSchema,
    result: z
      .object({
        output: z.record(z.string(), z.json()),
        stopReason: z.enum(['completed', 'aborted']),
      })
      .strict(),
  })
  .strict();
const agentRuntimeErrorResponseSchema = z
  .object({
    error: z
      .object({ code: z.string().min(1).max(80), message: z.string().min(1).max(300) })
      .strict(),
    ok: z.literal(false),
    operation: z.literal(AGENT_RUNTIME_EXECUTE_OPERATION),
    requestId: requestIdSchema,
  })
  .strict();
export const agentRuntimeExecuteResponseSchema = z.discriminatedUnion('ok', [
  agentRuntimeSuccessResponseSchema,
  agentRuntimeErrorResponseSchema,
]);
export const agentRuntimeCancelResponseSchema = z
  .object({
    ok: z.literal(true),
    operation: z.literal(AGENT_RUNTIME_CANCEL_OPERATION),
    requestId: requestIdSchema,
    result: z.object({ cancelled: z.boolean() }).strict(),
  })
  .strict();

export const agentRuntimeRequestSchema = z.union([
  agentRuntimeExecuteRequestSchema,
  agentRuntimeCancelRequestSchema,
]);
export const agentHostRuntimeRequestSchema = z.union([
  agentHostRuntimeExecuteRequestSchema,
  agentRuntimeCancelRequestSchema,
]);
export const agentRuntimeResponseSchema = z.union([
  agentRuntimeExecuteResponseSchema,
  agentRuntimeCancelResponseSchema,
]);

export type AgentRuntimeExecuteRequest = z.infer<typeof agentRuntimeExecuteRequestSchema>;
export type AgentHostRuntimeExecuteRequest = z.infer<typeof agentHostRuntimeExecuteRequestSchema>;
export type AgentHostRuntimeRequest = z.infer<typeof agentHostRuntimeRequestSchema>;
export type AgentRuntimeExecuteResponse = z.infer<typeof agentRuntimeExecuteResponseSchema>;
export type AgentRuntimeRequest = z.infer<typeof agentRuntimeRequestSchema>;
export type AgentRuntimeResponse = z.infer<typeof agentRuntimeResponseSchema>;
