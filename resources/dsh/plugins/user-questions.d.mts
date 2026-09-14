import type { RuntimeQuestionAnswer, RuntimeQuestionItem } from '@narrativeos/runtime-contracts';

interface UserQuestionRequest {
  readonly questions: readonly RuntimeQuestionItem[];
  readonly signal?: AbortSignal;
}

interface UserQuestionEnvironment {
  readonly NARRATIVEOS_KERNEL_TOOL_AUTHORIZATION?: string;
  readonly NARRATIVEOS_KERNEL_TOOL_URL?: string;
}

export function questionEndpoint(toolUrl: string): URL;
export function askThroughNarrativeOs(
  request: UserQuestionRequest,
  environment?: UserQuestionEnvironment,
): Promise<RuntimeQuestionAnswer>;
export function apply(context: {
  on(event: 'user-questions/request', handler: typeof askThroughNarrativeOs): unknown;
}): void;
