import type { CinematicConcept } from '@narrativeos/contracts';

export interface ShotCameraTechniqueIndices {
  readonly angle: readonly number[];
  readonly composition: readonly number[];
  readonly movement: readonly number[];
}

// Membership comes from the published vocabulary, never from a translated label
// or an arbitrary index in the combined directing-knowledge list.
export function selectShotCameraTechniqueIndices(
  techniques: readonly CinematicConcept[],
  vocabulary: readonly CinematicConcept[],
): ShotCameraTechniqueIndices {
  const concepts = new Map(vocabulary.map((concept) => [concept.conceptId, concept]));
  const descendsFrom = (concept: CinematicConcept, rootId: string): boolean => {
    const visited = new Set<string>([concept.conceptId]);
    const pending = [...concept.broaderConceptIds];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      const parent = concepts.get(id);
      if (parent === undefined || parent.deprecated) continue;
      if (id === rootId) return true;
      pending.push(...parent.broaderConceptIds);
    }
    return false;
  };
  const select = (predicate: (concept: CinematicConcept) => boolean) =>
    techniques.flatMap((concept, index) =>
      !concept.deprecated && predicate(concept) ? [index] : [],
    );
  return {
    angle: select(
      (concept) =>
        concept.schemeId === 'nos.cinema.scheme.camera' &&
        descendsFrom(concept, 'nos.cinema.camera.angle'),
    ),
    composition: select(
      (concept) => concept.schemeId === 'nos.cinema.scheme.composition_attention',
    ),
    movement: select(
      (concept) =>
        concept.schemeId === 'nos.cinema.scheme.camera' &&
        descendsFrom(concept, 'nos.cinema.camera.movement'),
    ),
  };
}
