import { randomUUID } from 'node:crypto';
import type {
  EpisodeScreenplayDocumentContent,
  MainAgentScreenplayEpisodeDraft,
} from '@narrativeos/contracts';

type SavedElement = EpisodeScreenplayDocumentContent['scenes'][number]['elements'][number];
type DraftElement = MainAgentScreenplayEpisodeDraft['scenes'][number]['elements'][number];

/** Preserve exact elements across insertions/reordering. Only an unambiguous single
 * replacement inherits the remaining identity; larger rewrites get new identities. */
export function identifyScreenplayElements(
  elements: readonly DraftElement[],
  previous: readonly SavedElement[] = [],
): SavedElement[] {
  const unmatched = new Set(previous.map((_, index) => index));
  const fingerprints = previous.map(fingerprint);
  const matches = elements.map((element) => {
    const key = fingerprint(element);
    const index = fingerprints.findIndex(
      (candidate, index) => unmatched.has(index) && candidate === key,
    );
    if (index < 0) return undefined;
    unmatched.delete(index);
    return index;
  });
  const remaining = matches.flatMap((match, index) => (match === undefined ? [index] : []));
  if (remaining.length === 1 && unmatched.size === 1) {
    const [before] = unmatched;
    const [after] = remaining;
    if (
      before !== undefined &&
      after !== undefined &&
      previous[before]!.kind === elements[after]!.kind
    ) {
      matches[after] = before;
    }
  }
  return elements.map((element, index) => ({
    ...element,
    elementId: previous[matches[index] ?? -1]?.elementId ?? randomUUID(),
  }));
}

function fingerprint(element: DraftElement | SavedElement): string {
  // Property order is independent of a caller's object construction order.
  return JSON.stringify(
    Object.entries(element)
      .filter(([key]) => key !== 'elementId')
      .sort(([left], [right]) => left.localeCompare(right)),
  );
}
