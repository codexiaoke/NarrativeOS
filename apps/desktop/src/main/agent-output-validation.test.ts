import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';

import {
  removeAgentOutputAdditionalProperties,
  selectAgentOutputErrors,
} from './agent-output-validation';

it('removes only undeclared fields rejected by the selected strict schema branch', () => {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['proposalKind', 'movements'],
    properties: {
      proposalKind: { const: 'full' },
      movements: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['description'],
          properties: { description: { type: 'string' } },
        },
      },
    },
  };
  const validate = new Ajv2020({ strict: false, allErrors: true }).compile(schema);
  const original = {
    proposalKind: 'full',
    movements: [
      {
        description: '走到案板前。',
        index: 3,
        beatIndex_repeat: 1,
        audienceIntentNote: '给观众看的解释。',
        dialogueElementIndicesNote: '对白索引说明。',
        purposeNote: '用途解释。',
        exitFromPreviousExit: true,
        turningPointNote: '模型的解释，不属于正式候选。',
      },
    ],
  };
  expect(validate(original)).toBe(false);
  const selected = selectAgentOutputErrors(validate.errors ?? [], schema, original);
  const normalized = removeAgentOutputAdditionalProperties(original, selected);
  expect(normalized).toEqual({
    output: { proposalKind: 'full', movements: [{ description: '走到案板前。' }] },
    paths: [
      '/movements/0/index',
      '/movements/0/beatIndex_repeat',
      '/movements/0/audienceIntentNote',
      '/movements/0/dialogueElementIndicesNote',
      '/movements/0/purposeNote',
      '/movements/0/exitFromPreviousExit',
      '/movements/0/turningPointNote',
    ],
  });
  expect(original.movements[0]).toHaveProperty('index');
  expect(validate(normalized.output)).toBe(true);
});
