import { z } from 'zod';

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

export interface RuntimeQuestionOption {
  readonly label: string;
  readonly description?: string;
}

export interface RuntimeQuestionItem {
  readonly id: string;
  readonly question: string;
  readonly detail?: string;
  readonly header?: string;
  readonly options?: readonly RuntimeQuestionOption[];
  readonly multiSelect?: boolean;
  readonly intent?: { readonly kind: 'plan-review'; readonly approve: string };
}

export interface RuntimeQuestionAnswerItem {
  readonly id: string;
  readonly selected: readonly string[];
  readonly custom?: string;
}

export interface RuntimeQuestionAnswer {
  readonly answers: readonly RuntimeQuestionAnswerItem[];
}

export const DSH_RUNTIME_STATUS_CHANNEL = 'narrativeos:dsh:status' as const;
export const DSH_RUNTIME_START_SESSION_CHANNEL = 'narrativeos:dsh:start-session' as const;
export const DSH_RUNTIME_SEND_MESSAGE_CHANNEL = 'narrativeos:dsh:send-message' as const;
export const DSH_RUNTIME_CANCEL_CHANNEL = 'narrativeos:dsh:cancel' as const;
export const DSH_RUNTIME_LIST_COMMANDS_CHANNEL = 'narrativeos:dsh:list-commands' as const;
export const DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL = 'narrativeos:dsh:execute-command' as const;
export const DSH_RUNTIME_EVENT_CHANNEL = 'narrativeos:dsh:event' as const;

const runtimeSessionIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u);

export const runtimeStartSessionInputSchema = z
  .object({ sessionId: runtimeSessionIdSchema.optional() })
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

export type RuntimeStartSessionInput = z.infer<typeof runtimeStartSessionInputSchema>;
export type RuntimeSendMessageInput = z.infer<typeof runtimeSendMessageInputSchema>;
export type RuntimeSessionInput = z.infer<typeof runtimeSessionInputSchema>;
export type RuntimeExecuteCommandInput = z.infer<typeof runtimeExecuteCommandInputSchema>;

export interface RuntimeSessionStarted {
  readonly sessionId: string;
}

export const runtimeSessionStartedSchema = z.object({ sessionId: runtimeSessionIdSchema }).strict();

export interface RuntimeMessageAccepted {
  readonly messageId: string;
  readonly runId: string;
}

export const runtimeMessageAcceptedSchema = z
  .object({
    messageId: z.string().min(1).max(160),
    runId: z.uuid(),
  })
  .strict();

export type RuntimeEvent =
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
      readonly type: 'message.completed';
      readonly sessionId: string;
      readonly runId: string;
      readonly text: string;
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

const runtimeTextEventSchema = z
  .object({
    runId: z.uuid(),
    sessionId: runtimeSessionIdSchema,
    text: z.string().max(1_000_000),
    type: z.enum(['message.delta', 'reasoning.delta', 'message.completed']),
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
  runtimeSessionStatusEventSchema,
  runtimeTextEventSchema,
  runtimeTerminalEventSchema,
  runtimeFailedEventSchema,
  runtimeClosedEventSchema,
]);

export interface DshRuntimeBridge {
  status(): Promise<RuntimeStatus>;
  startSession(input?: RuntimeStartSessionInput): Promise<RuntimeSessionStarted>;
  sendMessage(input: RuntimeSendMessageInput): Promise<RuntimeMessageAccepted>;
  cancel(input: RuntimeSessionInput): Promise<void>;
  listCommands(input: RuntimeSessionInput): Promise<readonly RuntimeCommandDescriptor[]>;
  executeCommand(input: RuntimeExecuteCommandInput): Promise<void>;
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
}
