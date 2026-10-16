import type { MediaReadOutput } from '@narrativeos/contracts/media';

// Display existing media only; choosing a thumbnail never adopts a candidate.
export function characterPortrait(data: MediaReadOutput, characterRef: string) {
  const requirements = new Map(data.requirements.filter(row => row.characterRef === characterRef).map(row => [row.requirementRef, row]));
  const adoptions = new Map(data.adoptions.map(row => [row.requirementRef, row]));
  const assets = new Map(data.assets.map(row => [row.assetRef, row]));
  const choices = data.candidates.flatMap(candidate => {
    const need = requirements.get(candidate.requirementRef), asset = assets.get(candidate.assetRef);
    if (candidate.characterRef !== characterRef || !need || !asset) return [];
    const adoption = adoptions.get(candidate.requirementRef);
    const adopted = adoption?.candidateRef === candidate.candidateRef;
    const face = need.purpose === 'face_closeup';
    return [{ asset, adopted, needsReview: data.candidateReviews.some(row => row.ref === candidate.candidateRef),
      rank: adopted ? (face ? 0 : 1) : (face ? 2 : 3), date: adopted ? adoption.createdAt : candidate.createdAt }];
  });
  return choices.sort((a, b) => a.rank - b.rank || b.date.localeCompare(a.date) || a.asset.assetRef.localeCompare(b.asset.assetRef))[0];
}
