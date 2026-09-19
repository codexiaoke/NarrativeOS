import { z } from 'zod';
import {
  runtimeQuestionAnswerSchema,
  runtimeQuestionItemSchema,
  type RuntimeQuestionItem,
} from './task';
export {
  runtimeTaskIntentSchema,
  runtimeTaskDomainSchema,
  runtimeTaskPlanningSchema,
  runtimeTaskRecordSchema,
  runtimeCreativeContextSchema,
  runtimeConfirmedDecisionSchema,
  runtimeQuestionAnswerItemSchema,
  runtimeQuestionAnswerSchema,
  runtimeQuestionItemSchema,
  runtimeQuestionOptionSchema,
  runtimeTaskIntentJsonSchema,
  runtimeToolDomain,
} from './task';
export type {
  RuntimeConfirmedDecision,
  RuntimeQuestionAnswer,
  RuntimeQuestionAnswerItem,
  RuntimeQuestionItem,
  RuntimeQuestionOption,
  RuntimeTaskDomain,
  RuntimeTaskIntent,
  RuntimeTaskRecord,
  RuntimeCreativeContext,
} from './task';

export type RuntimeAvailability = 'ready' | 'needs-build' | 'unavailable';

export interface RuntimeDescriptor {
  readonly id: 'dsh';
  readonly displayName: 'DeepSeek Harness';
  readonly transport: 'headless-json-rpc';
}

export interface RuntimeStatus {
  readonly descriptor: RuntimeDescriptor;
  readonly availability: RuntimeAvailability;
  readonly detail: string;
}

export const runtimeStatusSchema = z
  .object({
    availability: z.enum(['ready', 'needs-build', 'unavailable']),
    descriptor: z
      .object({
        displayName: z.literal('DeepSeek Harness'),
        id: z.literal('dsh'),
        transport: z.literal('headless-json-rpc'),
      })
      .strict(),
    detail: z.string().min(1).max(500),
  })
  .strict();

export interface RuntimeCommandDescriptor {
  readonly name: string;
  readonly description: string;
  readonly input?: { readonly hint: string; readonly images?: boolean | undefined } | undefined;
}

export const runtimeCommandDescriptorSchema = z
  .object({
    description: z.string().min(1).max(1_000),
    input: z
      .object({ hint: z.string().min(1).max(500), images: z.boolean().optional() })
      .strict()
      .optional(),
    name: z.string().min(1).max(120),
  })
  .strict();

export type RuntimeReasoningEffort =
  'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface RuntimeModelDescriptor {
  readonly description: string;
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly providerName: string;
  readonly reasoningEfforts: readonly RuntimeReasoningEffort[];
}

export interface RuntimeModelSelection {
  readonly modelId: string;
  readonly provider: string;
  readonly reasoningEffort: RuntimeReasoningEffort;
}

export interface RuntimeModelCatalog {
  readonly models: readonly RuntimeModelDescriptor[];
  readonly selection: RuntimeModelSelection;
}

export const runtimeReasoningEffortSchema = z.enum([
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

export const runtimeProviderIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u);

export const runtimeModelDescriptorSchema = z
  .object({
    description: z.string().min(1).max(500),
    id: z.string().min(1).max(120),
    name: z.string().min(1).max(160),
    provider: runtimeProviderIdSchema,
    providerName: z.string().trim().min(1).max(80),
    reasoningEfforts: runtimeReasoningEffortSchema.array().min(1),
  })
  .strict();

export const runtimeModelSelectionSchema = z
  .object({
    modelId: z.string().min(1).max(120),
    provider: runtimeProviderIdSchema,
    reasoningEffort: runtimeReasoningEffortSchema,
  })
  .strict();

export const runtimeModelCatalogSchema = z
  .object({
    models: runtimeModelDescriptorSchema.array().min(1),
    selection: runtimeModelSelectionSchema,
  })
  .strict();

export interface RuntimeTodoItem {
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed';
}

export interface RuntimeGoalSnapshot {
  readonly id: string;
  readonly revision: number;
  readonly objective: string;
  readonly phase: 'active' | 'paused' | 'blocked' | 'complete';
  readonly blockedReason?: { readonly code: string; readonly message: string };
  readonly maxGoalRounds: number;
}

export type RuntimeApprovalDecision = 'allowed-once' | 'rejected' | 'cancelled';

export const DSH_RUNTIME_STATUS_CHANNEL = 'narrativeos:dsh:status' as const;
export const DSH_RUNTIME_START_SESSION_CHANNEL = 'narrativeos:dsh:start-session' as const;
export const DSH_RUNTIME_SEND_MESSAGE_CHANNEL = 'narrativeos:dsh:send-message' as const;
export const DSH_RUNTIME_CANCEL_CHANNEL = 'narrativeos:dsh:cancel' as const;
export const DSH_RUNTIME_LIST_COMMANDS_CHANNEL = 'narrativeos:dsh:list-commands' as const;
export const DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL = 'narrativeos:dsh:execute-command' as const;
export const DSH_RUNTIME_LIST_MODELS_CHANNEL = 'narrativeos:dsh:list-models' as const;
export const DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL =
  'narrativeos:dsh:list-stored-sessions' as const;
export const DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL =
  'narrativeos:dsh:load-stored-session' as const;
export const DSH_RUNTIME_SELECT_MODEL_CHANNEL = 'narrativeos:dsh:select-model' as const;
export const DSH_RUNTIME_ANSWER_QUESTION_CHANNEL = 'narrativeos:dsh:answer-question' as const;
export const DSH_RUNTIME_EVENT_CHANNEL = 'narrativeos:dsh:event' as const;

const runtimeSessionIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u);

export const runtimeStartSessionInputSchema = z
  .object({
    projectId: z.uuid().nullable().optional(),
    sessionId: runtimeSessionIdSchema.optional(),
  })
  .strict();

export const runtimeSendMessageInputSchema = z
  .object({
    sessionId: runtimeSessionIdSchema,
    text: z.string().trim().min(1).max(200_000),
  })
  .strict();

export const runtimeSessionInputSchema = z.object({ sessionId: runtimeSessionIdSchema }).strict();

export const runtimeExecuteCommandInputSchema = z
  .object({
    line: z.string().trim().min(1).max(20_000).startsWith('/'),
    sessionId: runtimeSessionIdSchema,
  })
  .strict();

export const runtimeSelectModelInputSchema = z
  .object({
    modelId: z.string().min(1).max(120),
    provider: runtimeProviderIdSchema,
    reasoningEffort: runtimeReasoningEffortSchema,
    sessionId: runtimeSessionIdSchema,
  })
  .strict();

export const runtimeAnswerQuestionInputSchema = z
  .object({
    answer: runtimeQuestionAnswerSchema,
    requestId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
  })
  .strict();

export type RuntimeStartSessionInput = z.infer<typeof runtimeStartSessionInputSchema>;
export type RuntimeSendMessageInput = z.infer<typeof runtimeSendMessageInputSchema>;
export type RuntimeSessionInput = z.infer<typeof runtimeSessionInputSchema>;
export type RuntimeExecuteCommandInput = z.infer<typeof runtimeExecuteCommandInputSchema>;
export type RuntimeSelectModelInput = z.infer<typeof runtimeSelectModelInputSchema>;
export type RuntimeAnswerQuestionInput = z.infer<typeof runtimeAnswerQuestionInputSchema>;

export interface RuntimeSessionStarted {
  readonly sessionId: string;
}

export const runtimeSessionStartedSchema = z.object({ sessionId: runtimeSessionIdSchema }).strict();

export interface RuntimeMessageAccepted {
  readonly messageId: string;
  readonly runId: string;
  readonly sessionId?: string | undefined;
}

export const runtimeMessageAcceptedSchema = z
  .object({
    messageId: z.string().min(1).max(160),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema.optional(),
  })
  .strict();

export const runtimeCreatedProjectSchema = z
  .object({
    createdAt: z.iso.datetime(),
    formatVersion: z.literal(1),
    name: z.string().min(1).max(80),
    projectId: z.uuid(),
    status: z.literal('active'),
  })
  .strict();
export type RuntimeCreatedProject = z.infer<typeof runtimeCreatedProjectSchema>;

export const runtimeWebResultSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('search'),
    sources: z
      .array(
        z.object({
          url: z.string().max(8192),
          title: z.string().max(1000).optional(),
          snippet: z.string().max(10000).optional(),
          publishedAt: z.string().max(200).optional(),
        }),
      )
      .max(30),
    answer: z.string().max(20000).optional(),
    truncated: z.boolean(),
  }),
  z.object({
    kind: z.literal('fetch'),
    url: z.string().max(8192),
    statusCode: z.number().int().min(100).max(599),
    truncated: z.boolean(),
  }),
]);
export type RuntimeWebResult = z.infer<typeof runtimeWebResultSchema>;

export type RuntimeEvent =
  | {
      readonly type: 'user.question.requested';
      readonly sessionId: string;
      readonly runId: string;
      readonly requestId: string;
      readonly questions: RuntimeQuestionItem[];
    }
  | {
      readonly type: 'session.isolated';
      readonly sessionId: string;
      readonly sourceSessionId: string;
      readonly runId: string;
    }
  | {
      readonly type: 'project.created' | 'project.updated';
      readonly sessionId: string;
      readonly runId: string;
      readonly project: RuntimeCreatedProject;
    }
  | {
      readonly type: 'session.status';
      readonly sessionId: string;
      readonly status: 'idle' | 'running';
    }
  | {
      readonly type: 'message.delta' | 'reasoning.delta';
      readonly sessionId: string;
      readonly runId: string;
      readonly text: string;
    }
  | {
      readonly type: 'message.updated';
      readonly sessionId: string;
      readonly runId: string;
      readonly messageId: string;
      readonly text: string;
    }
  | {
      readonly type: 'message.completed';
      readonly sessionId: string;
      readonly runId: string;
      readonly text: string;
    }
  | {
      readonly type: 'tool.started';
      readonly sessionId: string;
      readonly runId: string;
      readonly callId: string;
      readonly toolName: string;
      readonly input?: Readonly<Record<string, unknown>> | undefined;
    }
  | {
      readonly type: 'tool.completed';
      readonly web?: RuntimeWebResult | undefined;
      readonly sessionId: string;
      readonly runId: string;
      readonly callId: string;
      readonly failed: boolean;
      readonly output?: string | undefined;
    }
  | {
      readonly type: 'workflow.started';
      readonly sessionId: string;
      readonly runId: string;
      readonly workflowRunId: string;
      readonly name: string;
    }
  | {
      readonly type: 'workflow.agent.started';
      readonly sessionId: string;
      readonly runId: string;
      readonly workflowRunId: string;
      readonly sequence: number;
      readonly label: string;
      readonly phase?: string | undefined;
      readonly childSessionId: string;
    }
  | {
      readonly type: 'workflow.agent.completed';
      readonly sessionId: string;
      readonly runId: string;
      readonly workflowRunId: string;
      readonly sequence: number;
      readonly outcome: string;
    }
  | {
      readonly type: 'workflow.completed';
      readonly sessionId: string;
      readonly runId: string;
      readonly workflowRunId: string;
      readonly stopReason: string;
    }
  | {
      readonly type: 'subagent.started';
      readonly sessionId: string;
      readonly runId: string;
      readonly childSessionId: string;
    }
  | {
      readonly type: 'subagent.completed';
      readonly sessionId: string;
      readonly runId: string;
      readonly childSessionId: string;
      readonly failed: boolean;
      readonly stopReason: string;
      readonly output?: string | undefined;
    }
  | {
      readonly type: 'run.completed' | 'run.cancelled';
      readonly sessionId: string;
      readonly runId: string;
    }
  | {
      readonly type: 'run.failed';
      readonly sessionId: string;
      readonly runId: string;
      readonly message: string;
    }
  | {
      readonly type: 'runtime.closed';
      readonly message: string;
    };

const runtimeSessionStatusEventSchema = z
  .object({
    sessionId: runtimeSessionIdSchema,
    status: z.enum(['idle', 'running']),
    type: z.literal('session.status'),
  })
  .strict();

const runtimeQuestionRequestedEventSchema = z
  .object({
    questions: runtimeQuestionItemSchema.array().min(1).max(3),
    requestId: z.uuid(),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('user.question.requested'),
  })
  .strict();

const runtimeTextEventSchema = z
  .object({
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    text: z.string().max(1_000_000),
    type: z.enum(['message.delta', 'reasoning.delta', 'message.completed']),
  })
  .strict();

const runtimeMessageUpdatedEventSchema = z
  .object({
    type: z.literal('message.updated'),
    sessionId: runtimeSessionIdSchema,
    runId: z.uuid(),
    messageId: z.uuid(),
    text: z.string().max(1_000_000),
  })
  .strict();

const runtimeToolStartedEventSchema = z
  .object({
    callId: z.string().min(1).max(200),
    input: z.record(z.string(), z.unknown()).optional(),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    toolName: z.string().min(1).max(160),
    type: z.literal('tool.started'),
  })
  .strict();

const runtimeToolCompletedEventSchema = z
  .object({
    web: runtimeWebResultSchema.optional(),
    callId: z.string().min(1).max(200),
    failed: z.boolean(),
    output: z.string().max(1_000_000).optional(),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('tool.completed'),
  })
  .strict();

const runtimeWorkflowStartedEventSchema = z
  .object({
    name: z.string().min(1).max(300),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('workflow.started'),
    workflowRunId: z.string().min(1).max(200),
  })
  .strict();

const runtimeWorkflowAgentStartedEventSchema = z
  .object({
    childSessionId: runtimeSessionIdSchema,
    label: z.string().min(1).max(2_000),
    phase: z.string().min(1).max(300).optional(),
    runId: z.uuid(),
    sequence: z.number().int().nonnegative(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('workflow.agent.started'),
    workflowRunId: z.string().min(1).max(200),
  })
  .strict();

const runtimeWorkflowAgentCompletedEventSchema = z
  .object({
    outcome: z.string().min(1).max(120),
    runId: z.uuid(),
    sequence: z.number().int().nonnegative(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('workflow.agent.completed'),
    workflowRunId: z.string().min(1).max(200),
  })
  .strict();

const runtimeWorkflowCompletedEventSchema = z
  .object({
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    stopReason: z.string().min(1).max(120),
    type: z.literal('workflow.completed'),
    workflowRunId: z.string().min(1).max(200),
  })
  .strict();

const runtimeSubagentStartedEventSchema = z
  .object({
    childSessionId: runtimeSessionIdSchema,
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('subagent.started'),
  })
  .strict();

const runtimeSubagentCompletedEventSchema = z
  .object({
    childSessionId: runtimeSessionIdSchema,
    failed: z.boolean(),
    output: z.string().max(1_000_000).optional(),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    stopReason: z.string().min(1).max(120),
    type: z.literal('subagent.completed'),
  })
  .strict();

const runtimeTerminalEventSchema = z
  .object({
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    type: z.enum(['run.completed', 'run.cancelled']),
  })
  .strict();

const runtimeFailedEventSchema = z
  .object({
    message: z.string().min(1).max(500),
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    type: z.literal('run.failed'),
  })
  .strict();

const runtimeClosedEventSchema = z
  .object({
    message: z.string().min(1).max(500),
    type: z.literal('runtime.closed'),
  })
  .strict();

export const runtimeEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('session.isolated'),
      sessionId: runtimeSessionIdSchema,
      sourceSessionId: runtimeSessionIdSchema,
      runId: z.uuid(),
    })
    .strict(),
  z
    .object({
      type: z.enum(['project.created', 'project.updated']),
      sessionId: runtimeSessionIdSchema,
      runId: z.uuid(),
      project: runtimeCreatedProjectSchema,
    })
    .strict(),
  runtimeSessionStatusEventSchema,
  runtimeQuestionRequestedEventSchema,
  runtimeTextEventSchema,
  runtimeMessageUpdatedEventSchema,
  runtimeToolStartedEventSchema,
  runtimeToolCompletedEventSchema,
  runtimeWorkflowStartedEventSchema,
  runtimeWorkflowAgentStartedEventSchema,
  runtimeWorkflowAgentCompletedEventSchema,
  runtimeWorkflowCompletedEventSchema,
  runtimeSubagentStartedEventSchema,
  runtimeSubagentCompletedEventSchema,
  runtimeTerminalEventSchema,
  runtimeFailedEventSchema,
  runtimeClosedEventSchema,
]);

export const runtimeStoredSessionSummarySchema = z
  .object({
    blank: z.boolean(),
    createdAt: z.number().int().nonnegative(),
    sessionId: runtimeSessionIdSchema,
    title: z.string().min(1).max(500),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

export const runtimeStoredSessionCatalogSchema = z
  .object({ sessions: runtimeStoredSessionSummarySchema.array().max(200) })
  .strict();

export const runtimeStoredTurnSchema = z
  .object({
    completedAt: z.number().int().nonnegative().optional(),
    events: runtimeEventSchema.array().max(20_000),
    prompt: z.string().max(200_000),
    runId: z.uuid(),
    startedAt: z.number().int().nonnegative(),
  })
  .strict();

export const runtimeStoredConversationSchema = z
  .object({
    createdAt: z.number().int().nonnegative(),
    sessionId: runtimeSessionIdSchema,
    title: z.string().min(1).max(500),
    turns: runtimeStoredTurnSchema.array().max(500),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

export type RuntimeStoredSessionSummary = z.infer<typeof runtimeStoredSessionSummarySchema>;
export type RuntimeStoredSessionCatalog = z.infer<typeof runtimeStoredSessionCatalogSchema>;
export type RuntimeStoredTurn = z.infer<typeof runtimeStoredTurnSchema>;
export type RuntimeStoredConversation = z.infer<typeof runtimeStoredConversationSchema>;

export interface DshRuntimeBridge {
  status(): Promise<RuntimeStatus>;
  startSession(input?: RuntimeStartSessionInput): Promise<RuntimeSessionStarted>;
  listStoredSessions(): Promise<RuntimeStoredSessionCatalog>;
  loadStoredSession(input: RuntimeSessionInput): Promise<RuntimeStoredConversation>;
  sendMessage(input: RuntimeSendMessageInput): Promise<RuntimeMessageAccepted>;
  answerQuestion(input: RuntimeAnswerQuestionInput): Promise<void>;
  cancel(input: RuntimeSessionInput): Promise<void>;
  listModels(input: RuntimeSessionInput): Promise<RuntimeModelCatalog>;
  selectModel(input: RuntimeSelectModelInput): Promise<RuntimeModelSelection>;
  listCommands(input: RuntimeSessionInput): Promise<readonly RuntimeCommandDescriptor[]>;
  executeCommand(input: RuntimeExecuteCommandInput): Promise<void>;
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
}
