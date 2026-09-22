export interface ChoiceQuestion {
  instructions: string;
  options: Readonly<Record<string, string>>;
}
export interface ChoiceAnswer {
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}
export type DecisionFailure = 'not_configured' | 'invalid_credentials' | 'invalid_request' | 'rate_limited' | 'timeout' | 'network_error' | 'invalid_response' | 'provider_error';
export type ProviderEvaluation = {
  status: 'answered';
  model: string;
  answer: ChoiceAnswer;
  usage: { inputTokens: number; outputTokens: number };
  elapsedMs: number;
  attempts: number;
} | {
  status: 'unavailable'; reason: DecisionFailure; retryable: boolean; elapsedMs: number; attempts: number;
};
export interface DecisionProvider {
  readonly identity: string;
  evaluate(input: { state: string; question: ChoiceQuestion }): Promise<ProviderEvaluation>;
}
