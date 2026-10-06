import { BusinessError } from '@narrativeos/contracts/common';
import type { SequencePostInput, SequencePost, SequenceRehearsalInput } from '@narrativeos/contracts/sequences';
import type { ProductionState } from '@narrativeos/contracts/production';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
export function compileSequencePost(input: SequencePostInput, total: number, state: ProductionState,
  image: (source: 'character' | 'studio', assetRef: string) => { sha256: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }): SequencePost {
  const refs = new Set<string>();
  for (const item of [...input.subtitles, ...input.graphics, ...input.audioOverlays]) {
    const ref = 'subtitleRef' in item ? item.subtitleRef : 'graphicRef' in item ? item.graphicRef : item.audioRef;
    if (refs.has(ref)) invalid('字幕、图文和音轨的引用不能重复。'); refs.add(ref);
    if (item.atSeconds + item.durationSeconds > total + 0.000001) invalid('字幕、图文或音轨超出成片时长，请调整出现时间或使用时长。');
    if ('text' in item && !item.text.trim()) invalid('字幕与文字卡不能为空白。');
  }
  for (const item of input.audioOverlays) {
    if (!state.referenceMedia?.some(row => row.assetRef === item.assetRef && row.kind === 'audio')) invalid('后期音轨须选择本作品已导入的真实音频。');
  }
  return { ...structuredClone(input), graphics: input.graphics.map(row => row.kind === 'text' ? { ...row } : { ...row, ...image(row.source, row.assetRef) }) };
}

export function compileSequenceRehearsal(input: SequenceRehearsalInput, total: number, state: ProductionState) {
  if (!input.note.trim()) invalid('请说明预演素材与估时依据。');
  if (input.timingBasis === 'trial_audio' && !input.audioClips.some(row => row.purpose === 'trial_dialogue')) invalid('对白试读依据须关联实际试读音频。');
  const refs = new Set<string>();
  return { ...input, audioClips: input.audioClips.map(row => {
    if (refs.has(row.audioRef)) invalid('预演音频片段引用重复。'); refs.add(row.audioRef);
    if (row.atSeconds + row.durationSeconds > total + 0.000001) invalid('预演音频超出时间轴。');
    const asset = state.referenceMedia?.find(item => item.assetRef === row.assetRef && item.kind === 'audio');
    if (!asset) return invalid('预演须使用本作品实际导入的音频。');
    return { ...row, sha256: asset.sha256 };
  }) };
}
