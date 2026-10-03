import { BusinessError } from '@narrativeos/contracts/common';
import type { SequencePostInput, SequencePost } from '@narrativeos/contracts/sequences';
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
