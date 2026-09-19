import { describe, expect, it } from 'vitest';

import {
  FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  directingRulePackReleaseSchema,
  type DirectingRuleVersion,
} from '@narrativeos/contracts';

import {
  assertValidCinematicConcepts,
  assertValidRulePack,
  createCoreDirectingKnowledgeCatalog,
  createCoreCinematicVocabularyRelease,
  directingRulePackContentHash,
} from '../../../../platform/directing-knowledge/core-directing-knowledge';
import { DirectingKnowledgeError, evaluateDirectingRules } from './directing-knowledge';

const PROJECT_ID = '00000000-0000-4000-8000-000000000001';
const BINDING_VERSION_ID = '00000000-0000-4000-8000-000000000002';
const EVALUATED_AT = '2026-08-24T01:00:00.000Z';

describe('core directing knowledge', () => {
  it('publishes stable vocabulary and RulePack release lineage', () => {
    const first = createCoreDirectingKnowledgeCatalog();
    const second = createCoreDirectingKnowledgeCatalog();
    expect(first).toEqual(second);
    expect(first.vocabularyRelease).toMatchObject({
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      vocabularyReleaseId: 'nos.library.cinematic-vocabulary:v2',
    });
    expect(first.vocabularyRelease.concepts).toHaveLength(17);
    expect(first.rulePackReleases).toMatchObject([
      { parentReleaseId: null, releaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID },
      {
        parentReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
        releaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
      },
    ]);
    expect(first.rulePackReleases.map((release) => release.rules.length)).toEqual([6, 7]);
  });

  it('preserves the published v1 hash while adding medium shots in v2', () => {
    const old = createCoreCinematicVocabularyRelease(1);
    const latest = createCoreCinematicVocabularyRelease(2);
    expect(old.contentHash).toBe(
      'a8c1d877520a75fffcf6bebe8122c60ebd48d461b9ceb606c7dd6d1eebca2d2e',
    );
    expect(
      latest.concepts.find((item) => item.conceptId === 'nos.cinema.camera.shot_scale.medium')
        ?.broaderConceptIds,
    ).toContain('nos.cinema.camera.shot_scale');
    for (const item of old.concepts.filter(
      (item) => item.conceptId !== 'nos.cinema.camera.shot_scale',
    )) {
      expect(latest.concepts.find((candidate) => candidate.conceptId === item.conceptId)).toEqual(
        item,
      );
    }
  });

  it('rejects invalid concept relations and invalid rule field types', () => {
    const catalog = createCoreDirectingKnowledgeCatalog();
    const invalidConcepts = catalog.vocabularyRelease.concepts.map((concept, index) =>
      index === 0 ? { ...concept, relatedConceptIds: ['nos.cinema.camera.missing'] } : concept,
    );
    expect(() => assertValidCinematicConcepts(invalidConcepts)).toThrow('invalid relation');

    const source = catalog.rulePackReleases[0]!;
    const invalidRule: DirectingRuleVersion = {
      ...source.rules[0]!,
      condition: {
        fieldId: 'scene.has_dialogue',
        kind: 'predicate',
        operator: 'gt',
        value: 1,
      },
      requiredInputFieldIds: ['scene.has_dialogue'],
    };
    const invalidRelease = {
      ...source,
      contentHash: directingRulePackContentHash([invalidRule]),
      rules: [invalidRule],
    };
    expect(() => assertValidRulePack(invalidRelease, catalog.fieldRegistry)).toThrow(
      'requires a number field',
    );
  });

  it('preserves Unknown and produces stable per-rule results without a total score', () => {
    const catalog = createCoreDirectingKnowledgeCatalog();
    const release = catalog.rulePackReleases[1]!;
    const input = {
      bindingVersionId: BINDING_VERSION_ID,
      evaluatedAt: EVALUATED_AT,
      facts: [
        { fieldId: 'shot.rights_status', state: 'known', value: 'cleared' },
        { fieldId: 'shot.technical_capability_satisfied', state: 'known', value: false },
        { fieldId: 'shot.duration_frames', reason: '尚未创建镜头。', state: 'unknown' },
        { fieldId: 'scene.character_count', state: 'known', value: 2 },
        { fieldId: 'scene.spatial_axis_defined', state: 'known', value: false },
        { fieldId: 'scene.has_dialogue', state: 'known', value: true },
        { fieldId: 'coverage.has_master', state: 'known', value: false },
        { fieldId: 'coverage.beat_coverage_complete', state: 'known', value: true },
        { fieldId: 'shot.has_attention_target', state: 'known', value: false },
      ] as const,
      fieldRegistry: catalog.fieldRegistry,
      projectId: PROJECT_ID,
      release,
    };
    const first = evaluateDirectingRules(input);
    expect(evaluateDirectingRules(input)).toEqual(first);
    expect(first.items.map((item) => [item.ruleId, item.status])).toEqual([
      ['nos.directing.rule.rights_clearance', 'not_applicable'],
      ['nos.directing.rule.technical_capability', 'matched'],
      ['nos.directing.rule.positive_duration', 'insufficient_evidence'],
      ['nos.directing.rule.beat_coverage', 'not_applicable'],
      ['nos.directing.rule.multi_character_axis', 'matched'],
      ['nos.directing.rule.dialogue_master_coverage', 'matched'],
      ['nos.directing.rule.attention_target', 'matched'],
    ]);
    expect(first.items[2]).toMatchObject({
      conditionTruth: 'unknown',
      missingInputFieldIds: ['shot.duration_frames'],
    });
    expect(first).not.toHaveProperty('score');
  });

  it('surfaces explicit rule conflicts instead of resolving them by priority', () => {
    const catalog = createCoreDirectingKnowledgeCatalog();
    const source = catalog.rulePackReleases[0]!;
    const rights = source.rules.find(
      (rule) => rule.ruleId === 'nos.directing.rule.rights_clearance',
    )!;
    const capability = source.rules.find(
      (rule) => rule.ruleId === 'nos.directing.rule.technical_capability',
    )!;
    const left: DirectingRuleVersion = {
      ...rights,
      conflictsWithRuleIds: ['nos.directing.rule.technical_capability'],
    };
    const right: DirectingRuleVersion = {
      ...capability,
      conflictsWithRuleIds: ['nos.directing.rule.rights_clearance'],
    };
    const rules = [left, right];
    const release = directingRulePackReleaseSchema.parse({
      ...source,
      contentHash: directingRulePackContentHash(rules),
      rules,
    });
    assertValidRulePack(release, catalog.fieldRegistry);
    const result = evaluateDirectingRules({
      bindingVersionId: BINDING_VERSION_ID,
      evaluatedAt: EVALUATED_AT,
      facts: [
        { fieldId: 'shot.rights_status', state: 'known', value: 'blocked' },
        { fieldId: 'shot.technical_capability_satisfied', state: 'known', value: false },
      ],
      fieldRegistry: catalog.fieldRegistry,
      projectId: PROJECT_ID,
      release,
    });
    expect(result.items).toMatchObject([
      { conflictRuleIds: ['nos.directing.rule.technical_capability'], status: 'conflict' },
      { conflictRuleIds: ['nos.directing.rule.rights_clearance'], status: 'conflict' },
    ]);
  });

  it('rejects a fact whose scalar type does not match the field registry', () => {
    const catalog = createCoreDirectingKnowledgeCatalog();
    expect(() =>
      evaluateDirectingRules({
        bindingVersionId: BINDING_VERSION_ID,
        evaluatedAt: EVALUATED_AT,
        facts: [{ fieldId: 'scene.has_dialogue', state: 'known', value: 'yes' }],
        fieldRegistry: catalog.fieldRegistry,
        projectId: PROJECT_ID,
        release: catalog.rulePackReleases[0]!,
      }),
    ).toThrow(DirectingKnowledgeError);
  });
});
