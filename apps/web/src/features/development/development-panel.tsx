import { NovelSourceImportOutputSchema, type NovelSourceImportInput } from '@narrativeos/contracts/development/import';
import { useEffect, useState } from 'react';
import { ChangesCommitOutputSchema, ContentReadOutputSchema, type ChangesCommitInput, type ContentReadOutput, type EntityRecord } from '@narrativeos/contracts/changes';
import { OntologyUpgradePreviewOutputSchema } from '@narrativeos/contracts/ontology';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api-client';
import { entityTitle } from '../projects/reader-model';
import { documentOrder, editorPayload, fields, labels, newEditor, statuses, type Editor, type DevelopmentType } from './editor-model';
import { DevelopmentRecord } from './development-record';
const resultTypes = ['StoryPlan', 'Character', 'Location', 'Plotline', 'Event', 'Scene', 'Episode', 'IPBible', 'Season', 'CharacterState', 'StoryThread'];
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
type Pending = { kind: 'changes'; input: ChangesCommitInput } | { kind: 'novel'; input: NovelSourceImportInput };
const selectClass = 'w-full rounded border bg-background p-2 text-sm';
export function DevelopmentPanel({ scopeRef, revision, ontologyVersion, onChanged, onRead }: { scopeRef: string; revision: string; ontologyVersion: string; onChanged(): void; onRead(ref: string, revision?: string): void }) {
  const [tab, setTab] = useState<DevelopmentType | 'Source'>('AdaptationPlan');
  const [data, setData] = useState<ContentReadOutput>(); const [catalog, setCatalog] = useState<ContentReadOutput>();
  const [editor, setEditor] = useState<Editor>(); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(); const [draftRevision, setDraftRevision] = useState(revision);
  const [importing, setImporting] = useState(false); const [sourceTitle, setSourceTitle] = useState(''); const [sourceText, setSourceText] = useState(''); const [locator, setLocator] = useState('');
  useEffect(() => {
    const request = new AbortController(); setData(undefined); setCatalog(undefined); setError('');
    void api('/api/context/read', { scopeRef, revision, entityTypes: ['AdaptationPlan', 'DevelopmentProposal', 'Source'] }, ContentReadOutputSchema, request.signal).then(setData).catch(e => { if (!request.signal.aborted) setError(message(e)); });
    return () => request.abort();
  }, [scopeRef, revision]);
  useEffect(() => {
    if (!editor) return;
    const request = new AbortController();
    void api('/api/context/read', { scopeRef, revision }, ContentReadOutputSchema, request.signal).then(setCatalog).catch(e => { if (!request.signal.aborted) setError(message(e)); });
    return () => request.abort();
  }, [!!editor, scopeRef, revision]);
  const rows = [...new Map([...(data?.entities ?? []), ...(catalog?.entities ?? [])].map(row => [row.entityRef, row])).values()];
  const names = new Map([...(data?.references ?? []), ...(catalog?.references ?? [])].map(row => [row.entityRef, row.title]));
  for (const row of rows) names.set(row.entityRef, entityTitle(row));
  const reference = (ref: string, label?: string, version?: string) => <button className="underline" type="button" onClick={() => onRead(ref, version ?? revision)}>{label ?? names.get(ref) ?? '查看关联记录'}</button>;
  const locked = busy || !!pending; const draftChanged = (editor || importing) && draftRevision !== revision; const enabled = ontologyVersion === '0.4.0';
  async function submit(chosen: Pending) {
    if (busy) return; const request = pending ?? chosen;
    setPending(request); setBusy(true); setError('');
    try { if (request.kind === 'novel') await api('/api/novels/import', request.input, NovelSourceImportOutputSchema); else await api('/api/changes/commit', request.input, ChangesCommitOutputSchema);
      setPending(undefined); setEditor(undefined); setImporting(false); setSourceText(''); onChanged(); }
    catch (e) { if (e instanceof ApiError && e.status >= 400 && e.status < 500) { setPending(undefined); if (e.code === 'REVISION_CONFLICT') onChanged(); } setError(message(e)); }
    finally { setBusy(false); }
  }
  function write(operations: ChangesCommitInput['operations'], summary: string) {
    return submit({ kind: 'changes', input: { scopeRef, expectedRevision: revision, idempotencyKey: crypto.randomUUID(), summary, operations } });
  }
  function importNovel() {
    if (draftChanged || busy) return;
    void submit({ kind: 'novel', input: { scopeRef, expectedRevision: revision, idempotencyKey: crypto.randomUUID(), title: sourceTitle.trim(), text: sourceText, ...(locator.trim() ? { locator: locator.trim() } : {}) } });
  }
  async function more(kind: 'data' | 'catalog') {
    const value = kind === 'data' ? data : catalog; if (!value?.nextCursor || locked) return;
    setBusy(true); setError('');
    try { const page = await api('/api/context/read', { scopeRef, revision, after: value.nextCursor, ...(kind === 'data' ? { entityTypes: ['AdaptationPlan', 'DevelopmentProposal', 'Source'] } : {}) }, ContentReadOutputSchema);
      const merged = { ...page, entities: [...value.entities, ...page.entities], references: [...value.references, ...page.references] }; if (kind === 'data') setData(merged); else setCatalog(merged);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  function save() { if (!editor || draftChanged) return; try { const payload = editorPayload(editor); void write([editor.entityRef ? { action: 'entity_replace', entityRef: editor.entityRef, payload } : { action: 'entity_create', localRef: 'new:development', payload }], `保存${labels[editor.type]}`); } catch (e) { setError(message(e)); } }
  async function fileSelected(file: File | undefined) {
    if (!file || locked) return; setBusy(true); setError('');
    try { if (file.size > 4_000_000) throw new Error('请分批导入章节，单个文本文件最多4MB。'); const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); if (text.length > 1_000_000) throw new Error('请分批导入章节，单次最多一百万字符。'); setSourceText(text); setSourceTitle(file.name.slice(0, 200)); setLocator(file.name); }
    catch (e) { setError(e instanceof TypeError ? '文件不是有效的 UTF-8 文本，请转换编码后导入。' : message(e)); } finally { setBusy(false); }
  }
  async function upgrade() { if (locked) return; setBusy(true); setError(''); try { const preview = await api('/api/ontology/upgrade/preview', { scopeRef, expectedRevision: revision }, OntologyUpgradePreviewOutputSchema); setBusy(false); if (!preview.canUpgrade || preview.availableVersion !== '0.4.0') throw new Error('请先更新服务以启用小说改编与剧情研发。'); await write([{ action: 'ontology_upgrade', namespace: 'narrativeos.filmmaking', version: '0.4.0' }], '启用小说改编与剧情研发'); } catch (e) { setBusy(false); setError(message(e)); } }
  const sources = rows.filter(row => row.payload.entityType === 'Source');
  const visible = data?.entities.filter(row => tab === 'Source' ? row.payload.entityType === 'Source' && row.payload.data.kind === 'document' : row.payload.entityType === tab).sort(tab === 'Source' ? documentOrder : (a, b) => a.entityRef.localeCompare(b.entityRef)) ?? [];
  const refs = (label: string, selected: string[], choices: EntityRecord[], onChange: (refs: string[]) => void) => <fieldset className="rounded border p-2"><legend className="text-sm">{label}（可留空）</legend><div className="max-h-40 space-y-1 overflow-auto">{[...choices.map(row => ({ ref: row.entityRef, title: entityTitle(row) })), ...selected.filter(ref => !choices.some(row => row.entityRef === ref)).map(ref => ({ ref, title: names.get(ref) ?? '已有引用（未加载）' }))].map(row => <label className="flex gap-2 text-sm" key={row.ref}><input type="checkbox" disabled={locked} checked={selected.includes(row.ref)} onChange={e => onChange(e.target.checked ? [...selected, row.ref] : selected.filter(ref => ref !== row.ref))} />{row.title}</label>)}</div></fieldset>;
  return <details open className="reader-disclosure"><summary className="font-medium">小说改编与剧情研发</summary><div className="mt-4 space-y-4">
    <p className="text-sm text-muted-foreground">导入原文，记录改编取舍和不同剧情方向。在 AI 客户端完成创作后，这里查看、编辑和选择方案。</p>
    {!enabled && <Button disabled={locked} size="sm" onClick={() => void upgrade()}>启用小说改编与剧情研发</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {pending && !busy && <div className="space-y-2"><p className="text-sm">保存结果尚未确认；重试会核对同一次请求。</p><Button size="sm" onClick={() => void submit(pending)}>重试保存方案</Button></div>}
    <div className="flex flex-wrap gap-2" aria-label="改编与研发类型">{Object.entries({ ...labels, Source: '小说原文' }).map(([type, label]) => <Button key={type} size="sm" disabled={locked} variant={tab === type ? 'default' : 'outline'} onClick={() => setTab(type as typeof tab)}>{label}</Button>)}</div>
    <div className="flex flex-wrap gap-2">{tab !== 'Source' && <Button size="sm" disabled={locked || !enabled} onClick={() => { setEditor(newEditor(tab)); setImporting(false); setDraftRevision(revision); }}>添加{labels[tab]}</Button>}<Button size="sm" variant="outline" disabled={locked} onClick={() => { setImporting(true); setEditor(undefined); setDraftRevision(revision); }}>导入小说原文</Button></div>
    {draftChanged && !pending && <div className="space-y-2"><p className="text-sm">作品已有新版，本次编辑仍保留。请对照新版内容核对本次改动，再继续保存。</p><Button size="sm" disabled={busy} onClick={() => setDraftRevision(revision)}>已核对新版，继续编辑</Button></div>}
    {importing && <form aria-label="导入小说原文" className="space-y-3 rounded border p-3" onSubmit={e => { e.preventDefault(); importNovel(); }}>
      <label className="block text-sm">UTF-8 文本文件<input aria-label="原文文本文件" type="file" accept=".txt,text/plain" disabled={locked} onChange={e => void fileSelected(e.target.files?.[0])} /></label>
      <label className="block text-sm">原文标题<Input aria-label="原文标题" maxLength={200} value={sourceTitle} disabled={locked} onChange={e => setSourceTitle(e.target.value)} /></label>
      <label className="block text-sm">章节或原文位置<Input aria-label="章节或原文位置" maxLength={800} value={locator} disabled={locked} onChange={e => setLocator(e.target.value)} /></label>
      <label className="block text-sm">原文内容<textarea aria-label="原文内容" className="min-h-40 w-full rounded border bg-background p-2" value={sourceText} disabled={locked} onChange={e => setSourceText(e.target.value)} /></label>
      <p className="text-xs text-muted-foreground">也可直接粘贴章节。长文本会按保存容量分段，保持原文顺序和内容；不会自动划分剧情。</p>
      <div className="flex gap-2"><Button size="sm" type="submit" disabled={locked || !!draftChanged}>保存小说原文</Button><Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setImporting(false)}>收起导入</Button></div>
    </form>}
    {editor && <form aria-label={`编辑${labels[editor.type]}`} className="space-y-3 rounded border p-3" onSubmit={e => { e.preventDefault(); save(); }}>
      <label className="block text-sm">方案标题<Input aria-label="方案标题" maxLength={200} value={editor.values.title ?? ''} disabled={locked} onChange={e => setEditor({ ...editor, values: { ...editor.values, title: e.target.value } })} /></label>
      {editor.type === 'DevelopmentProposal' && <label className="block text-sm">选择状态<select aria-label="研发选择状态" className={selectClass} disabled={locked} value={editor.values.status ?? 'draft'} onChange={e => setEditor({ ...editor, values: { ...editor.values, status: e.target.value } })}>{Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>}
      {fields[editor.type].map(([field, label]) => <label className="block text-sm" key={field}>{label}（可留空）<textarea aria-label={label} maxLength={12000} className="min-h-20 w-full rounded border bg-background p-2" disabled={locked} value={editor.values[field] ?? ''} onChange={e => setEditor({ ...editor, values: { ...editor.values, [field]: e.target.value } })} /></label>)}
      {refs('依据与原文', editor.refs.sourceRefs ?? [], editor.type === 'AdaptationPlan' ? sources : rows.filter(row => ['Source', 'UserDecision'].includes(row.payload.entityType)), values => setEditor({ ...editor, refs: { ...editor.refs, sourceRefs: values } }))}
      {editor.type === 'DevelopmentProposal' && <>{refs('研发上下文', editor.refs.contextRefs ?? [], rows.filter(row => row.entityRef !== editor.entityRef), values => setEditor({ ...editor, refs: { ...editor.refs, contextRefs: values } }))}{refs('已落实的剧情', editor.refs.resultRefs ?? [], rows.filter(row => resultTypes.includes(row.payload.entityType)), values => setEditor({ ...editor, refs: { ...editor.refs, resultRefs: values } }))}<p className="text-xs text-muted-foreground">选择已采用只记录你的决定，剧本修改在创作客户端完成。</p></>}
      {editor.type === 'AdaptationPlan' && <div className="space-y-3"><p className="text-sm font-medium">原文与剧本对应</p>{editor.mappings.map((mapping, index) => <div className="space-y-2 rounded border p-2" key={index}>
        <label className="block text-sm">对应原文<select aria-label={`对应原文 ${index + 1}`} className={selectClass} disabled={locked} value={mapping.sourceRef} onChange={e => setEditor({ ...editor, mappings: editor.mappings.map((row, i) => i === index ? { ...row, sourceRef: e.target.value } : row) })}><option value="">选择原文</option>{mapping.sourceRef && !sources.some(row => row.entityRef === mapping.sourceRef) && <option value={mapping.sourceRef}>已有原文（未加载）</option>}{sources.map(row => <option key={row.entityRef} value={row.entityRef}>{entityTitle(row)}</option>)}</select></label>
        {refs('对应剧本结果', mapping.targetRefs, rows.filter(row => resultTypes.includes(row.payload.entityType)), values => setEditor({ ...editor, mappings: editor.mappings.map((row, i) => i === index ? { ...row, targetRefs: values } : row) }))}
        <Input aria-label={`改编处理 ${index + 1}`} maxLength={4000} value={mapping.approach} disabled={locked} onChange={e => setEditor({ ...editor, mappings: editor.mappings.map((row, i) => i === index ? { ...row, approach: e.target.value } : row) })} /><Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setEditor({ ...editor, mappings: editor.mappings.filter((_, i) => i !== index) })}>移除对应条目</Button>
      </div>)}<Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setEditor({ ...editor, mappings: [...editor.mappings, { sourceRef: '', targetRefs: [], approach: '' }] })}>添加原文对应</Button></div>}
      {catalog?.nextCursor && <Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => void more('catalog')}>加载更多关联内容</Button>}
      <div className="flex gap-2"><Button size="sm" type="submit" disabled={locked || !!draftChanged}>保存{labels[editor.type]}</Button><Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setEditor(undefined)}>收起方案编辑</Button></div>
    </form>}
    {!data && !error && <p role="status">正在读取改编与研发记录…</p>}
    {visible.map(row => <article key={row.entityRef} className="space-y-3 rounded border p-3"><div className="flex justify-between gap-3"><h3 className="font-medium">{entityTitle(row)}</h3>{row.payload.entityType !== 'Source' && <Button size="sm" variant="outline" disabled={locked || !enabled} onClick={() => { setEditor(newEditor(row.payload.entityType as DevelopmentType, row)); setDraftRevision(revision); }}>编辑方案</Button>}</div>
      {data?.reviewRefs.includes(row.entityRef) && <p className="text-sm text-amber-300">关联原文或剧情已变化，请在创作客户端重新审读。</p>}
      {row.payload.entityType === 'Source' ? <><p className="text-xs text-muted-foreground">{row.payload.data.locator}</p><p className="whitespace-pre-wrap text-sm">{row.payload.data.excerpt.slice(0, 300)}{row.payload.data.excerpt.length > 300 && '…'}</p>{reference(row.entityRef, '阅读完整原文')}</> : <DevelopmentRecord record={row} reference={reference} />}
    </article>)}
    {data && !visible.length && <p className="text-sm text-muted-foreground">已读取记录中还没有{tab === 'Source' ? '导入原文' : labels[tab]}。{data.nextCursor && '可继续加载查看。'}</p>}
    {data?.nextCursor && <Button size="sm" variant="outline" disabled={locked} onClick={() => void more('data')}>继续加载改编与研发</Button>}
  </div></details>;
}
