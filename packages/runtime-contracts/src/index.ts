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

export interface RuntimeCommandDescriptor {
  readonly name: string;
  readonly description: string;
  readonly input?: { readonly hint: string; readonly images?: boolean };
}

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
