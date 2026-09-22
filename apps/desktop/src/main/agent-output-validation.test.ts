import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';

import {
  describeAgentOutputLengthError,
  removeAgentOutputAdditionalProperties,
  selectAgentOutputErrors,
} from './agent-output-validation';

it('measures nested Unicode text and gives a character budget without changing it', () => {
  const text = '好🙂 '.repeat(20);
  const output = { 'a/b': [{ text }] };
  const feedback = describeAgentOutputLengthError(
    {
      keyword: 'maxLength',
      instancePath: '/a~1b/0/text',
      schemaPath: '',
      params: { limit: 40 },
    },
    output,
  );
  expect(feedback).toContain('Received 60 characters');
  expect(feedback).toContain('maximum is 40');
  expect(feedback).toContain('at most 32 characters');
  expect(output['a/b'][0]!.text).toBe(text);
});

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
        depthNote: '景深说明。',
        continuityNote: '连续性说明。',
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
      '/movements/0/depthNote',
      '/movements/0/continuityNote',
      '/movements/0/purposeNote',
      '/movements/0/exitFromPreviousExit',
      '/movements/0/turningPointNote',
    ],
  });
  expect(original.movements[0]).toHaveProperty('index');
  expect(validate(normalized.output)).toBe(true);
});

it('keeps explicit continuity inheritance and discards a conflicting helper entry state', () => {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['entryFromPreviousExit', 'exitState'],
    properties: {
      entryFromPreviousExit: { const: true },
      exitState: { type: 'string' },
    },
  };
  const validate = new Ajv2020({ strict: false, allErrors: true }).compile(schema);
  const original = {
    entryFromPreviousExit: true,
    entryState: '重复描述的前镜出口。',
    exitState: '本镜完成后状态。',
  };
  expect(validate(original)).toBe(false);
  const path = '/shots/2/continuityStates/0';
  const errors = (validate.errors ?? []).map((error) => ({ ...error, instancePath: path }));
  const normalized = removeAgentOutputAdditionalProperties(
    { shots: [{}, {}, { continuityStates: [original] }] },
    errors,
  );
  expect(normalized.output).toEqual({
    shots: [
      {},
      {},
      {
        continuityStates: [{ entryFromPreviousExit: true, exitState: '本镜完成后状态。' }],
      },
    ],
  });
  expect(normalized.paths).toEqual(['/shots/2/continuityStates/0/entryState']);
});
