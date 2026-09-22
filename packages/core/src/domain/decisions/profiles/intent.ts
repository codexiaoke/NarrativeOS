import type { ChoiceQuestion } from '../../../ports/decision-provider.js';
export const intentQuestion: ChoiceQuestion = {
  instructions: 'Classify the latest user message in the given creative context. Discussion is the default; suggestions, questions, praise or dissatisfaction do not by themselves authorize drafting or execution. Classify only, never execute. A selection is valid only when context identifies what is selected. With no context, a bare message like “就那个吧” is uncertain, even though it sounds like a selection. If the referent or intended action is unclear choose uncertain.',
  options: {
    discuss: 'Explore, compare or discuss ideas, ask a question, or explicitly keep discussing before writing.',
    revise: 'Explicit request to modify identified existing text or a character detail.',
    draft: 'Explicit request to write specified new text now, within the stated scope.',
    select: 'Explicitly adopts or chooses an identifiable previously offered alternative.',
    research: 'Asks to investigate or verify real-world information.',
    uncertain: 'Ambiguous target or action, insufficient context, or none of the other options.',
  },
};
