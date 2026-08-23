import { describe, expect, it } from 'vitest';

import {
  CORE_NARRATIVE_ONTOLOGY_RELATIONS,
  assertValidOntologyDefinitions,
  createCoreNarrativeOntologyRelease,
  narrativeOntologyContentHash,
} from './core-ontology';

describe('core Narrative Ontology release', () => {
  it('publishes stable Types, Fields and constrained Relations with a deterministic hash', () => {
    const release = createCoreNarrativeOntologyRelease();

    expect(release).toMatchObject({
      ontologyReleaseId: 'core:narrative:v1',
      packageId: 'core:narrative',
      schemaVersion: 1,
      status: 'published',
      version: 1,
    });
    expect(release.types.map((type) => type.typeId)).toContain('nos.core.story_event');
    expect(release.fields.map((field) => field.fieldId)).toContain(
      'nos.field.character.stable_physical_traits',
    );
    expect(release.relations.map((relation) => relation.relationId)).toContain('nos.rel.occurs_at');
    expect(narrativeOntologyContentHash(release)).toBe(release.contentHash);
    assertValidOntologyDefinitions(release);
  });

  it('rejects missing Types and malformed inverse Relations', () => {
    const release = createCoreNarrativeOntologyRelease();
    expect(() =>
      assertValidOntologyDefinitions({
        ...release,
        types: release.types.filter((type) => type.typeId !== 'nos.core.location'),
      }),
    ).toThrow(/unknown .*Type/u);

    const locatedAt = CORE_NARRATIVE_ONTOLOGY_RELATIONS.find(
      (relation) => relation.relationId === 'nos.rel.located_at',
    );
    if (locatedAt === undefined) throw new Error('Core located_at Relation is missing.');
    expect(() =>
      assertValidOntologyDefinitions({
        ...release,
        relations: release.relations.map((relation) =>
          relation.relationId === locatedAt.relationId
            ? { ...relation, rangeTypeIds: ['nos.core.organization'] }
            : relation,
        ),
      }),
    ).toThrow(/swap domain and range/u);
  });
});
