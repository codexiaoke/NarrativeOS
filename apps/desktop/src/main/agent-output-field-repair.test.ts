import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import {
  AgentOutputFieldRepair,
  supportsOutputFieldRepair,
  outputFieldRepairParameters,
} from './agent-output-field-repair';

describe('output field repair', () => {
  it('repairs invalid scalar-reference arrays while preserving all other shot fields', () => {
    const repair = new AgentOutputFieldRepair();
    const candidate = {
      shots: [
        {
          purpose: '原动作',
          camera: { movementTechniqueIndices: [0], lensIntent: '原镜头' },
          sound: { dialogueElementIndices: [0] },
        },
      ],
    };
    const offer = repair.offer(candidate, [
      { keyword: 'maxItems', path: '$/shots/0/camera/movementTechniqueIndices' },
      { keyword: 'enum', path: '$/shots/0/sound/dialogueElementIndices/0' },
    ])!;
    expect(offer.paths).toEqual([
      '$/shots/0/camera/movementTechniqueIndices',
      '$/shots/0/sound/dialogueElementIndices',
    ]);
    expect(
      repair.apply({
        _outputRepair: {
          candidateId: offer.candidateId,
          fields: offer.paths.map((path) => ({ path, arrayValue: [] })),
        },
      }),
    ).toEqual({
      shots: [
        {
          purpose: '原动作',
          camera: { movementTechniqueIndices: [], lensIntent: '原镜头' },
          sound: { dialogueElementIndices: [] },
        },
      ],
    });
    expect(candidate.shots[0]!.camera.movementTechniqueIndices).toEqual([0]);
    expect(repair.offer(candidate, [{ keyword: 'type', path: '$/shots/0' }])).toBeUndefined();
    expect(
      repair.offer(candidate, [
        { keyword: 'type', path: '$/shots/0/camera' },
        { keyword: 'maxItems', path: '$/shots/0/camera/movementTechniqueIndices' },
      ]),
    ).toBeUndefined();
  });

  it('publishes a flat compilable repair tool schema', () => {
    const validate = new Ajv2020({ strict: false, validateFormats: false }).compile(
      outputFieldRepairParameters(),
    );
    expect(
      validate({
        candidateId: '123',
        fields: [{ path: '$/title', value: { arbitrary: [null, 2] } }],
      }),
    ).toBe(true);
    expect(validate({ candidateId: '123', fields: [{ path: '$/title', arrayValue: '[]' }] })).toBe(
      false,
    );
    expect(validate({ candidateId: '123', fields: [{ path: '$/title', arrayValue: [] }] })).toBe(
      true,
    );
    expect(validate({ title: '原文' })).toBe(false);
  });
  const source = { shots: [{ purpose: '保留原动作', editorial: {} }] };
  const path = '$/shots/0/editorial/cutOutMotivation';
  const issues = [{ keyword: 'required', path }];
  it('fills only missing fields, preserves the original, and consumes the candidate revision', () => {
    const repair = new AgentOutputFieldRepair();
    const offer = repair.offer(source, issues)!;
    const request = {
      _outputRepair: { candidateId: offer.candidateId, fields: [{ path, value: '跟随视线' }] },
    };
    expect(repair.apply(request)).toEqual({
      shots: [{ purpose: '保留原动作', editorial: { cutOutMotivation: '跟随视线' } }],
    });
    expect(source.shots[0]!.editorial).toEqual({});
    expect(() => repair.apply(request)).toThrow('OUTPUT_REPAIR_INVALID');
  });
  it('rejects stale revisions, duplicate paths and writes outside the missing fields', () => {
    const repair = new AgentOutputFieldRepair();
    const stale = repair.offer(source, issues)!;
    const current = repair.offer(source, issues)!;
    for (const [candidateId, fields] of [
      [stale.candidateId, [{ path, value: 'x' }]],
      [
        current.candidateId,
        [
          { path, value: 'x' },
          { path, value: 'y' },
        ],
      ],
      [current.candidateId, [{ path: '$/shots/0/purpose', value: '改剧情' }]],
    ] as const)
      expect(() => repair.apply({ _outputRepair: { candidateId, fields } })).toThrow(
        'OUTPUT_REPAIR_INVALID',
      );
    expect(
      repair.apply({
        _outputRepair: { candidateId: current.candidateId, fields: [{ path, value: 'x' }] },
      }).shots,
    ).toEqual([{ purpose: '保留原动作', editorial: { cutOutMotivation: 'x' } }]);
  });
  it('does not offer repairs for other errors, array insertions, unsafe paths or oversized sets', () => {
    const repair = new AgentOutputFieldRepair();
    for (const errors of [
      [{ keyword: 'type', path }],
      [{ keyword: 'required', path: '$/shots/1' }],
      [{ keyword: 'required', path: '$/__proto__/polluted' }],
      Array.from({ length: 33 }, (_, i) => ({ keyword: 'required', path: `$/field${i}` })),
    ])
      expect(repair.offer(source, errors)).toBeUndefined();
    expect(
      supportsOutputFieldRepair({ type: 'object', properties: { shot: { $ref: '#/$defs/shot' } } }),
    ).toBe(false);
    expect(supportsOutputFieldRepair({ type: 'object', properties: { _outputRepair: {} } })).toBe(
      false,
    );
    expect(
      supportsOutputFieldRepair({
        type: 'object',
        additionalProperties: false,
        properties: { value: { type: 'string' } },
      }),
    ).toBe(true);
  });
});
