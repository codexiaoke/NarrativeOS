import type { SequenceRehearsalInput } from '@narrativeos/contracts/sequences';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
const purposes = { trial_dialogue: '对白试读', effect: '音效', ambience: '环境', music: '音乐' };
export function RehearsalEditor({ value, onChange, audios, total }: { value: SequenceRehearsalInput | null; onChange(value: SequenceRehearsalInput | null): void; audios: NonNullable<ProductionReadOutput['referenceMedia']>; total: number }) {
  return <details open={!!value}><summary className="cursor-pointer text-sm font-medium">生成前声画预演</summary><div className="mt-3 space-y-3">
    <p className="text-xs text-muted-foreground">用已有分镜图与实际导入的试读、音效检查观看体验。预演音频仅用于这里播放；正式成片音轨在后期区安排。</p>
    {!value ? <Button size="sm" variant="outline" onClick={() => onChange({ timingBasis: 'estimated', note: '', audioClips: [] })}>添加声画预演</Button> : <>
      <label className="block text-sm">时长依据<select aria-label="预演时长依据" className="ml-2 rounded-md border bg-background p-1" value={value.timingBasis} onChange={event => onChange({ ...value, timingBasis: event.target.value as typeof value.timingBasis })}><option value="estimated">文本与动作估时</option><option value="trial_audio">有实际对白试读</option></select></label>
      <textarea aria-label="预演依据说明" className="w-full rounded-md border bg-background p-2" rows={2} maxLength={2000} placeholder="说明试读范围、动作估时和仍待核对的部分" value={value.note} onChange={event => onChange({ ...value, note: event.target.value })} />
      {value.audioClips.map((clip, index) => <div key={clip.audioRef} className="space-y-2 rounded-md bg-muted/30 p-2">
        <label className="text-sm">预演音频<select aria-label={`预演音频${index + 1}素材`} className="ml-2 rounded-md border bg-background p-1" value={clip.assetRef} onChange={event => onChange({ ...value, audioClips: value.audioClips.map((row, at) => at === index ? { ...row, assetRef: event.target.value } : row) })}>{audios.map(row => <option key={row.assetRef} value={row.assetRef}>{row.label}</option>)}</select></label>
        <select aria-label={`预演音频${index + 1}用途`} className="ml-2 rounded-md border bg-background p-1" value={clip.purpose} onChange={event => onChange({ ...value, audioClips: value.audioClips.map((row, at) => at === index ? { ...row, purpose: event.target.value as typeof row.purpose } : row) })}>{Object.entries(purposes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <div className="flex flex-wrap gap-3">{([['atSeconds', '开始'], ['sourceInSeconds', '素材入点'], ['durationSeconds', '使用时长'], ['gain', '音量']] as const).map(([field, label]) => <label key={field} className="text-sm">{label}<input aria-label={`预演音频${index + 1}${label}`} className="ml-2 w-24 rounded-md border bg-background p-1" type="number" min={field === 'durationSeconds' ? 0.01 : 0} max={field === 'gain' ? 1 : 1200} step={0.01} value={clip[field]} onChange={event => onChange({ ...value, audioClips: value.audioClips.map((row, at) => at === index ? { ...row, [field]: Number(event.target.value) } : row) })} /></label>)}</div>
        <Button size="sm" variant="outline" onClick={() => onChange({ ...value, audioClips: value.audioClips.filter((_row, at) => at !== index) })}>移除预演音频 {index + 1}</Button>
      </div>)}
      <div className="flex gap-2"><Button size="sm" variant="outline" disabled={!audios.length || value.audioClips.length >= 32} onClick={() => onChange({ ...value, audioClips: [...value.audioClips, { audioRef: crypto.randomUUID(), assetRef: audios[0]!.assetRef, purpose: 'trial_dialogue', atSeconds: 0, sourceInSeconds: 0, durationSeconds: Math.min(2, total), gain: 1 }] })}>添加实际音频</Button><Button size="sm" variant="outline" onClick={() => onChange(null)}>移除声画预演</Button></div>
    </>}
  </div></details>;
}
