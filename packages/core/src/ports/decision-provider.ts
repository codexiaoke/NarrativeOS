import type { ProviderEvaluation } from '@narrativeos/contracts/decisions';
export type { ChoiceAnswer, DecisionFailure, ProviderEvaluation } from '@narrativeos/contracts/decisions';
export interface ChoiceQuestion {
  instructions: string;
  options: Readonly<Record<string, string>>;
}
export interface DecisionProvider {
  readonly identity: string;
  evaluate(input: { state: string; question: ChoiceQuestion }): Promise<ProviderEvaluation>;
}
