import type { ProductionState, VoiceIdentity } from '@narrativeos/contracts/production';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
export function voiceNeedsReview(voice: VoiceIdentity, state: ProductionState, narrative: ContentSnapshot): boolean {
  const person = narrative.entities.find(row => row.entityRef === voice.characterRef && row.payload.entityType === 'Character');
  return !person || person.recordRevision !== voice.characterRevision || voice.referenceAudioRefs.some(ref => !state.referenceMedia?.some(row => row.assetRef === ref && row.kind === 'audio'));
}
