import { useEffect, useState } from 'react';
import { VoiceIdentityReadOutputSchema, ProductionReadOutputSchema, ProductionWriteOutputSchema, type VoiceIdentityReadOutput, type ProductionReadOutput,
  type VoiceIdentity, type VoiceIdentitySaveInput, type ReferenceMediaImportInput } from '@narrativeos/contracts/production';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api-client';
const message = (error: unknown) => error instanceof Error ? error.message : '声音身份操作暂时无法完成。';
type Editor = { voiceRef?: string; characterRef: string; label: string; description: string; refs: string[]; productionRevision: string; narrativeRevision: string };
type Pending = { path: '/api/production/voices/save'; input: VoiceIdentitySaveInput } | { path: '/api/production/reference/import'; input: ReferenceMediaImportInput };
const newest = (rows: VoiceIdentity[]) => [...new Set(rows.map(row => row.voiceRef))].map(ref => rows.filter(row => row.voiceRef === ref).at(-1)!);
const fileBase64 = (file: File) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.slice(reader.result.indexOf(',') + 1)) : reject(new Error('无法读取音频。')); reader.onerror = () => reject(new Error('无法读取音频。')); reader.readAsDataURL(file); });

export function VoiceIdentities({ scopeRef, entities }: { scopeRef: string; entities: EntityRecord[] }) {
  const [opened, setOpened] = useState(false); const [voices, setVoices] = useState<VoiceIdentityReadOutput>(); const [production, setProduction] = useState<ProductionReadOutput>();
  const [refresh, setRefresh] = useState(0); const [editor, setEditor] = useState<Editor>(); const [staleEditor, setStaleEditor] = useState(false);
  const [file, setFile] = useState<File>(); const [audioLabel, setAudioLabel] = useState(''); const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => {
    if (!opened) return;
    const request = new AbortController();
    void Promise.all([api('/api/production/voices/read', { scopeRef }, VoiceIdentityReadOutputSchema, request.signal), api('/api/production/read', { scopeRef }, ProductionReadOutputSchema, request.signal)])
      .then(([data, media]) => { if (!request.signal.aborted) { setVoices(data); setProduction(media); } }).catch(error => { if (!request.signal.aborted) setError(message(error)); });
    return () => request.abort();
  }, [opened, scopeRef, refresh]);
  const people = entities.filter(row => row.payload.entityType === 'Character');
  const names = new Map(people.map(row => [row.entityRef, row.payload.entityType === 'Character' ? row.payload.data.name : '人物']));
  const identities = newest(voices?.identities ?? []); const audios = production?.referenceMedia?.filter(row => row.kind === 'audio') ?? [];
  const locked = busy || !!pending;
  function edit(voice?: VoiceIdentity) {
    if (!voices) return; setStaleEditor(false); setError('');
    setEditor({ ...(voice ? { voiceRef: voice.voiceRef } : {}), characterRef: voice?.characterRef ?? people[0]?.entityRef ?? '', label: voice?.label ?? '', description: voice?.description ?? '', refs: voice?.referenceAudioRefs ?? [], productionRevision: voices.revision, narrativeRevision: voices.narrativeRevision });
  }
  async function write(operation: Pending) {
    if (busy) return; const request = pending ?? operation; setPending(request); setBusy(true); setError('');
    try {
      const result = await api(request.path, request.input, ProductionWriteOutputSchema);
      setPending(undefined); setRefresh(value => value + 1);
      if (request.path === '/api/production/voices/save') setEditor(undefined);
      else { setFile(undefined); setAudioLabel(''); setEditor(current => current ? { ...current, productionRevision: result.revision } : undefined); }
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) { setPending(undefined); if (error.code === 'REVISION_CONFLICT') { setStaleEditor(true); setRefresh(value => value + 1); } }
      setError(message(error));
    } finally { setBusy(false); }
  }
  function save() {
    if (!editor || !editor.characterRef || !editor.label.trim() || staleEditor) return;
    void write({ path: '/api/production/voices/save', input: { scopeRef, expectedProductionRevision: editor.productionRevision, expectedNarrativeRevision: editor.narrativeRevision, idempotencyKey: crypto.randomUUID(),
      ...(editor.voiceRef ? { voiceRef: editor.voiceRef } : {}), characterRef: editor.characterRef, label: editor.label.trim(), ...(editor.description.trim() ? { description: editor.description.trim() } : {}), referenceAudioRefs: editor.refs, source: { kind: 'user', note: '网页保存声音身份与参考选择。' } } });
  }
  async function upload() {
    if (!file || !voices || busy) return;
    if (file.size > 16 * 1024 * 1024) { setError('参考音频须在16 MB以内。'); return; }
    const mime = /\.wav$/i.test(file.name) ? 'audio/wav' : /\.mp3$/i.test(file.name) ? 'audio/mpeg' : undefined;
    if (!mime) { setError('请选择 WAV 或 MP3；导入时服务还会核对实际文件格式。'); return; }
    setBusy(true);
    let bytes: string;
    try { bytes = await fileBase64(file); } catch (error) { setError(message(error)); setBusy(false); return; }
    setBusy(false);
    await write({ path: '/api/production/reference/import', input: { scopeRef, expectedProductionRevision: voices.revision, idempotencyKey: crypto.randomUUID(), kind: 'audio', label: audioLabel.trim() || file.name.slice(0, 200), declaredMimeType: mime, dataBase64: bytes, source: { kind: 'user_import', note: '网页声音参考导入。' } } });
  }
  return <details className="reader-disclosure" onToggle={event => setOpened(event.currentTarget.open)}><summary className="cursor-pointer font-medium">人物声音身份与参考音频</summary><div className="mt-4 space-y-4">
    <p className="text-sm text-muted-foreground">记录人物的声音说明和参考。可以先不选音频；生成时按实际工作流的音频槽选择，不会直接替换成片音轨。</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{!voices && <p role="status" className="text-sm">正在读取声音身份…</p>}
    {pending && !busy && <div className="space-y-2"><p className="text-sm">保存结果尚未确认，重试会核对同一次保存。</p><Button size="sm" onClick={() => void write(pending)}>重试保存</Button></div>}
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={locked || !voices || !people.length} onClick={() => edit()}>添加声音身份</Button><Button size="sm" variant="outline" disabled={locked} onClick={() => setRefresh(value => value + 1)}>刷新声音参考</Button></div>
    {!people.length && <p className="text-sm">请先在作品中保存人物。</p>}
    <div className="flex flex-wrap gap-2"><label className="text-sm">选择参考音频<input aria-label="选择声音参考音频" type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" disabled={locked} onChange={event => setFile(event.target.files?.[0])} /></label><Input aria-label="声音参考名称" maxLength={200} placeholder="参考用途或名称" value={audioLabel} disabled={locked} onChange={event => setAudioLabel(event.target.value)} /><Button size="sm" variant="outline" disabled={locked || !file || !voices} onClick={() => void upload()}>导入声音参考</Button></div>
    {editor && <form aria-label="声音身份编辑" className="space-y-3 rounded-md border p-3" onSubmit={event => { event.preventDefault(); save(); }}>
      {staleEditor && <div className="space-y-2"><p className="text-sm text-amber-300">人物或制作记录已变更，当前修改尚未保存。请对照最新身份重新编辑。</p><Button type="button" size="sm" variant="outline" onClick={() => edit(identities.find(row => row.voiceRef === editor.voiceRef))}>重新编辑最新版本</Button></div>}
      <label className="block text-sm">所属人物<select aria-label="声音所属人物" className="mt-1 w-full rounded-md border bg-background p-2" value={editor.characterRef} disabled={locked || !!editor.voiceRef || staleEditor} onChange={event => setEditor({ ...editor, characterRef: event.target.value })}>{people.map(row => <option key={row.entityRef} value={row.entityRef}>{names.get(row.entityRef)}</option>)}</select></label>
      <label className="block text-sm">声音名称<Input aria-label="声音身份名称" maxLength={200} value={editor.label} disabled={locked || staleEditor} onChange={event => setEditor({ ...editor, label: event.target.value })} /></label>
      <label className="block text-sm">声音说明<textarea aria-label="声音身份说明" maxLength={4000} className="mt-1 min-h-20 w-full rounded-md border bg-background p-2" value={editor.description} disabled={locked || staleEditor} onChange={event => setEditor({ ...editor, description: event.target.value })} /></label>
      <fieldset className="space-y-2" disabled={locked || staleEditor}><legend className="text-sm">参考音频（最多8份，可暂缺）</legend>{audios.map(row => <label key={row.assetRef} className="flex gap-2 text-sm"><input type="checkbox" aria-label={`声音身份选择${row.label}`} checked={editor.refs.includes(row.assetRef)} disabled={editor.refs.length >= 8 && !editor.refs.includes(row.assetRef)} onChange={event => setEditor({ ...editor, refs: event.target.checked ? [...editor.refs, row.assetRef] : editor.refs.filter(ref => ref !== row.assetRef) })} />{row.label}</label>)}{!audios.length && <p className="text-xs text-muted-foreground">还没有参考音频，可先导入或从素材库复用。</p>}</fieldset>
      <div className="flex gap-2"><Button size="sm" type="submit" disabled={locked || staleEditor || !editor.label.trim() || !editor.characterRef}>保存声音身份</Button><Button size="sm" variant="outline" type="button" disabled={locked} onClick={() => setEditor(undefined)}>收起</Button></div>
    </form>}
    {identities.map(row => <article key={row.voiceRef} className="space-y-2 rounded-md border p-3"><h3 className="text-sm font-medium">{names.get(row.characterRef) ?? '历史人物'} · {row.label} · 第{row.version}版</h3><p className="whitespace-pre-wrap text-sm">{row.description ?? '声音说明尚未填写。'}</p>{voices?.reviewRefs.includes(row.voiceRef) && <p className="text-sm text-amber-300">人物或参考已变化，请对照后修订身份。</p>}<p className="text-xs text-muted-foreground">{row.referenceAudioRefs.length}份参考 · 保存身份不代表音色或生成质量通过。</p><Button size="sm" variant="outline" disabled={locked} onClick={() => edit(row)}>编辑或复核身份</Button>
      {row.referenceAudioRefs.map(ref => { const asset = audios.find(row => row.assetRef === ref); return asset ? <div key={ref}><p className="text-xs">{asset.label}</p><audio controls preload="none" src={`/api/production/reference/${encodeURIComponent(ref)}?scopeRef=${encodeURIComponent(scopeRef)}`} className="mt-1 w-full" /></div> : <p key={ref} className="text-xs text-amber-300">参考缺失，请重新选择。</p>; })}
    </article>)}
    {!!audios.length && <details><summary className="cursor-pointer text-sm">试听已导入音频 · {audios.length}份</summary><ul className="mt-3 space-y-3">{audios.map(row => <li key={row.assetRef}><p className="text-sm">{row.label}</p>{row.reusedFrom && <p className="text-xs text-muted-foreground">复用说明：{row.reusedFrom.note} · <a className="underline" href={`/?project=${encodeURIComponent(row.reusedFrom.projectRef)}`}>查看来源作品</a></p>}<audio controls preload="none" src={`/api/production/reference/${encodeURIComponent(row.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} className="mt-1 w-full" /></li>)}</ul></details>}
  </div></details>;
}
