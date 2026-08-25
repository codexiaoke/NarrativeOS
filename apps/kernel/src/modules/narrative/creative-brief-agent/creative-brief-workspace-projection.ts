import { createHash } from 'node:crypto';

import type {
  CreativeBriefCandidateHistoryEntry,
  CreativeBriefDecision,
  CreativeBriefDecisionOption,
  CreativeBriefDecisionProposal,
} from '@narrativeos/contracts';

interface DecisionProjectionState {
  readonly allowCustom: boolean;
  readonly context: string | null;
  readonly introducedCandidateId: string;
  readonly introducedRevision: number;
  readonly kind: 'choice' | 'clarification';
  readonly options: readonly CreativeBriefDecisionOption[];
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

export function projectCreativeBriefDecisions(
  history: readonly CreativeBriefCandidateHistoryEntry[],
): readonly CreativeBriefDecision[] {
  const chronological = [...history]
    .filter(({ candidate }) => candidate.status !== 'rejected')
    .sort((left, right) => left.revision - right.revision);
  const decisions = new Map<string, DecisionProjectionState>();
  let previousQuestions = new Set<string>();
  for (const entry of chronological) {
    const proposals = candidateDecisionProposals(entry);
    const currentQuestions = new Set(proposals.map(({ question }) => question));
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
    for (const question of previousQuestions) {
      if (currentQuestions.has(question)) continue;
      const decision = decisions.get(question);
      if (decision === undefined || decision.status === 'resolved') continue;
      decisions.set(question, {
        ...decision,
        resolution: entry.instruction,
        resolvedCandidateId: entry.candidate.candidateId,
        resolvedRevision: entry.revision,
        status: 'resolved',
      });
    }
    previousQuestions = currentQuestions;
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
  entry: CreativeBriefCandidateHistoryEntry,
): readonly CandidateDecisionProjection[] {
  const proposals = entry.candidate.content.decisionProposals ?? [];
  const proposalQuestions = new Set(proposals.map(({ question }) => question));
  return [
    ...proposals.map((proposal): CreativeBriefDecisionProposal & { readonly kind: 'choice' } => ({
      ...proposal,
      kind: 'choice',
    })),
    ...entry.candidate.content.openQuestions
      .filter((question) => !proposalQuestions.has(question))
      .map((question) => ({
        allowCustom: false,
        context: null,
        kind: 'clarification' as const,
        options: [],
        question,
        recommendationReason: null,
        recommendedOptionId: null,
      })),
  ];
}
