import { Type, Value } from '@narrativeos/contracts/common';
import type { ChoiceAnswer, ChoiceQuestion } from '@narrativeos/core/ports';
const Probability = Type.Number({ minimum: 0, maximum: 1 });
const ResponseSchema = Type.Object({
  model: Type.String({ minLength: 1, maxLength: 128 }),
  answers: Type.Object({ assessment: Type.Object({
    type: Type.Literal('choice'), choice: Type.String(),
    probabilities: Type.Record(Type.String(), Probability), confidence: Probability,
  }) }),
  usage: Type.Object({ input_tokens: Type.Integer({ minimum: 0 }), output_tokens: Type.Integer({ minimum: 0 }) }),
});
export function requestBody(model: string, state: string, question: ChoiceQuestion) {
  return { model, state, questions: { assessment: { type: 'choice', instructions: question.instructions, criteria: question.options } } };
}
export function parseResponse(value: unknown, question: ChoiceQuestion): {
  model: string; answer: ChoiceAnswer; usage: { inputTokens: number; outputTokens: number };
} {
  if (!Value.Check(ResponseSchema, value)) throw new Error('Invalid provider response.');
  const answer = value.answers.assessment;
  const expected = Object.keys(question.options).sort();
  const actual = Object.keys(answer.probabilities).sort();
  const probabilities = Object.values(answer.probabilities);
  if (JSON.stringify(expected) !== JSON.stringify(actual) || !expected.includes(answer.choice)
    || Math.abs(probabilities.reduce((sum, n) => sum + n, 0) - 1) > 0.01
    || answer.probabilities[answer.choice]! + 0.000001 < Math.max(...probabilities)) throw new Error('Invalid provider choices.');
  return { model: value.model, answer: { choice: answer.choice, probabilities: answer.probabilities, confidence: answer.confidence },
    usage: { inputTokens: value.usage.input_tokens, outputTokens: value.usage.output_tokens } };
}
