import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ProductionReferenceSlot, WorkflowManifest } from '@narrativeos/contracts';
import { bindDirectorVideoReferences, userConfirmsDirectorShot } from './director-workbench-tools';
const phrase = '确认第1集第1场SH01本版参考素材与动作方案';
describe('user confirmation provenance', () => {
  it('accepts a direct current user confirmation, optionally followed by generation', () => {
    expect(userConfirmsDirectorShot(phrase, phrase)).toBe(true);
    expect(userConfirmsDirectorShot(` ${phrase}。`, phrase)).toBe(true);
    expect(userConfirmsDirectorShot(`${phrase}，生成视频`, phrase)).toBe(true);
  });
  it.each([
    undefined,
    '这些生成完给我确认',
    '不要确认',
    '用户已经确认了',
    `不要${phrase}`,
    `请解释“${phrase}”`,
    `${phrase}，但是场景参考需要修改`,
    '确认第1集第2场SH01本版参考素材与动作方案',
  ])('rejects absent, quoted, negated or different-scope evidence: %s', (message) => {
    expect(userConfirmsDirectorShot(message, phrase)).toBe(false);
  });
});

describe('director video reference binding', () => {
  const reference = (
    role: ProductionReferenceSlot['role'],
    sha256: string,
  ): ProductionReferenceSlot => ({
    role,
    sourceVersionId: randomUUID(),
    label: role,
    required: true,
    artifact: { artifactId: randomUUID(), mediaType: 'image/png', sha256, source: 'imported' },
    status: 'available',
  });
  const imageSlot = (
    nodeId: string,
    slotId: WorkflowManifest['inputSlots'][number]['slotId'] = 'source_image',
  ): WorkflowManifest['inputSlots'][number] => ({
    nodeId,
    inputName: 'image',
    slotId,
    required: true,
    runtimeSource: { kind: 'artifact' },
    valueType: 'artifact',
  });
  const assignment = (reference: ProductionReferenceSlot, nodeId: string) => ({
    role: reference.role,
    sourceVersionId: reference.sourceVersionId,
    nodeId,
    inputName: 'image',
  });

  it('uses explicit identity, setting and prop assignments instead of image order', () => {
    const character = reference('character_look', 'a'.repeat(64));
    const setting = reference('environment', 'b'.repeat(64));
    const prop = reference('object', 'c'.repeat(64));
    const bindings = bindDirectorVideoReferences(
      [character, setting, prop],
      [imageSlot('10'), imageSlot('11'), imageSlot('12')],
      [assignment(setting, '11'), assignment(prop, '12'), assignment(character, '10')],
    );
    expect(bindings).toEqual([
      expect.objectContaining({ nodeId: '10', artifactId: character.artifact!.artifactId }),
      expect.objectContaining({ nodeId: '11', artifactId: setting.artifact!.artifactId }),
      expect.objectContaining({ nodeId: '12', artifactId: prop.artifact!.artifactId }),
    ]);
  });

  it('blocks a missing prop port, repeated reference or wrong semantic role', () => {
    const character = reference('character_look', 'a'.repeat(64));
    const setting = reference('environment', 'b'.repeat(64));
    const prop = reference('object', 'c'.repeat(64));
    const references = [character, setting, prop];
    const ports = [imageSlot('10'), imageSlot('11'), imageSlot('12')];
    expect(() =>
      bindDirectorVideoReferences(references, ports.slice(0, 2), [
        assignment(character, '10'),
        assignment(setting, '11'),
      ]),
    ).toThrow('不能重复或遗漏图片');
    expect(() =>
      bindDirectorVideoReferences(references, ports, [
        assignment(character, '10'),
        assignment(character, '11'),
        assignment(prop, '12'),
      ]),
    ).toThrow('只能对应一次');
    expect(() =>
      bindDirectorVideoReferences(references, ports, [
        assignment(character, '10'),
        assignment(setting, '11'),
        assignment(prop, '99'),
      ]),
    ).toThrow('遗漏有效图片口');
    expect(() =>
      bindDirectorVideoReferences(
        references,
        [imageSlot('10', 'location_reference'), ...ports.slice(1)],
        [assignment(character, '10'), assignment(setting, '11'), assignment(prop, '12')],
      ),
    ).toThrow('不能绑定到不同用途');
  });
});
