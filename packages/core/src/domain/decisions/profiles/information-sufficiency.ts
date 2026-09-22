import type { ChoiceQuestion } from '../../../ports/decision-provider.js';
export const informationSufficiencyQuestion: ChoiceQuestion = {
  instructions: 'For nextStep only, judge whether factual research or a consequential user choice is still needed. Never require a complete screenplay bible to explore one scene. A draft may retain explicit unknowns. When knownContext or unknowns explicitly says a real-world procedure, rule, or time limit used by nextStep is unverified, choose research even if fictional dialogue could be improvised. Ready means the needed factual dependencies are evidenced or not relevant to nextStep; it never means the writer can guess. Prioritize research when missing real-world facts can be checked externally; do not ask the user to supply those facts. If a user choice materially changes the requested output and is unresolved, choose clarify. Do not invent facts or assume permission to advance beyond nextStep.',
  options: {
    research: 'A real-world factual dependency affecting nextStep lacks adequate evidence; proactively investigate it.',
    clarify: 'A consequential creative preference or permission needed for nextStep is unresolved and only the user can decide.',
    ready: 'Enough information for this particular nextStep; irrelevant or intentionally open details may stay unknown.',
    uncertain: 'Cannot determine what nextStep requires from the provided context.',
  },
};
