import type { ChoiceQuestion } from '../../../ports/decision-provider.js';
export const feedbackRoutingQuestion: ChoiceQuestion = {
  instructions: 'Classify the main concern in feedback about targetText. This only suggests a discussion or revision area, not permission to edit or generate anything. If several concerns cannot be separated, or a pronoun cannot be resolved, choose uncertain.',
  options: {
    character: 'Character motivation, personality, emotional behavior or a relationship feels wrong.',
    dialogue: 'Spoken wording, voice, diction or naturalness of dialogue needs attention.',
    plot: 'Causality, event ordering, stakes, scene pacing or ending needs attention.',
    evidence: 'Real-world factual accuracy or supporting evidence needs checking.',
    uncertain: 'Unclear target, mixed concerns, unrelated feedback, or insufficient context.',
  },
};
