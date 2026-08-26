import { createHash } from 'node:crypto';

import type {
  CreativeDecision,
  CreativeDecisionOption,
  CreativeDecisionProposal,
  StoryAgentCandidateHistoryEntry,
} from '@narrativeos/contracts';

interface DecisionProjectionState {
  readonly allowCustom: boolean;
  readonly context: string | null;
  readonly introducedCandidateId: string;
  readonly introducedRevision: number;
  readonly kind: 'choice';
  readonly options: readonly CreativeDecisionOption[];
  readonly question: string;
  readonly recommendationReason: string | null;
  readonly recommendedOptionId: string | null;
  readonly resolution: string | null;
  readonly resolvedCandidateId: string | null;
  readonly resolvedRevision: number | null;
  readonly status: 'pending' | 'resolved';
}

type CandidateDecisionProjection = Pick<
  DecisionProjectionState,
  | 'allowCustom'
  | 'context'
  | 'kind'
  | 'options'
  | 'question'
  | 'recommendationReason'
  | 'recommendedOptionId'
>;

export function projectStoryCoreDecisions(
  history: readonly StoryAgentCandidateHistoryEntry[],
): readonly CreativeDecision[] {
  const chronological = [...history]
    .filter(({ candidate }) => candidate.status !== 'rejected')
    .sort((left, right) => left.revision - right.revision);
  const decisions = new Map<string, DecisionProjectionState>();
  for (const entry of chronological) {
    const proposals = candidateDecisionProposals(entry);
    const selectedQuestion = findSelectedQuestion(entry.instruction, decisions);
    if (selectedQuestion !== null) {
      const selectedDecision = decisions.get(selectedQuestion);
      if (selectedDecision !== undefined && selectedDecision.status === 'pending') {
        decisions.set(selectedQuestion, {
          ...selectedDecision,
          resolution: entry.instruction,
          resolvedCandidateId: entry.candidate.candidateId,
          resolvedRevision: entry.revision,
          status: 'resolved',
        });
      }
    }
    for (const proposal of proposals) {
      const existing = decisions.get(proposal.question);
      if (existing === undefined) {
        decisions.set(proposal.question, {
          allowCustom: proposal.allowCustom,
          context: proposal.context,
          introducedCandidateId: entry.candidate.candidateId,
          introducedRevision: entry.revision,
          kind: proposal.kind,
          options: proposal.options,
          question: proposal.question,
          recommendationReason: proposal.recommendationReason,
          recommendedOptionId: proposal.recommendedOptionId,
          resolution: null,
          resolvedCandidateId: null,
          resolvedRevision: null,
          status: 'pending',
        });
      } else if (existing.status === 'pending') {
        decisions.set(proposal.question, {
          ...existing,
          allowCustom: proposal.allowCustom,
          context: proposal.context,
          kind: proposal.kind,
          options: proposal.options,
          recommendationReason: proposal.recommendationReason,
          recommendedOptionId: proposal.recommendedOptionId,
        });
      }
    }
  }
  return [...decisions.values()]
    .map((decision) => ({
      decisionId: `decision:${createHash('sha256').update(decision.question).digest('hex')}`,
      ...decision,
      options: [...decision.options],
    }))
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === 'pending' ? -1 : 1;
      return right.introducedRevision - left.introducedRevision;
    });
}

function candidateDecisionProposals(
  entry: StoryAgentCandidateHistoryEntry,
): readonly CandidateDecisionProjection[] {
  return (entry.candidate.content.decisionProposals ?? []).map(
    (proposal): CreativeDecisionProposal & { readonly kind: 'choice' } => ({
      ...proposal,
      kind: 'choice',
    }),
  );
}

function findSelectedQuestion(
  instruction: string,
  decisions: ReadonlyMap<string, DecisionProjectionState>,
): string | null {
  for (const [question, decision] of decisions) {
    if (
      decision.status === 'pending' &&
      instruction.includes(`我选择故事核心决策“${question}”中的方案“`)
    ) {
      return question;
    }
  }
  return null;
}
