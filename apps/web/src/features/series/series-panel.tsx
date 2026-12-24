import { useEffect, useState } from 'react';
import { ChangesCommitOutputSchema, ContentReadOutputSchema, type ChangesCommitInput, type EntityRecord, type ContentReadOutput } from '@narrativeos/contracts/changes';
import { SeriesContextOutputSchema } from '@narrativeos/contracts/series/read';
import { OntologyUpgradePreviewOutputSchema } from '@narrativeos/contracts/ontology';
import { ProjectListOutputSchema, ProjectOpenSchema } from '@narrativeos/contracts/projects';
import type { IPBibleData } from '@narrativeos/contracts/series';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api-client';
import { seriesLabels, SeriesRecord, phases, threadKinds, threadStatuses } from './series-record';
import { editorPayload, newEditor, type Editor, type SeriesType } from './editor-model';
import { SeriesOverview } from './series-overview';
const selectClass = 'mt-1 w-full rounded-md border bg-background p-2 text-sm';
const title = (row: EntityRecord) => 'title' in row.payload.data ? row.payload.data.title : 'name' in row.payload.data ? row.payload.data.name : row.payload.data.question;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
const textFields: Record<SeriesType, [string, string][]> = {
  IPBible: [['premise', '系列前提'], ['tone', '作品气质'], ['worldRules', '世界设定'], ['storyEngine', '持续故事机制']],
  Season: [['synopsis', '季度概要'], ['progression', '发展过程'], ['ending', '结局方向']],
  Episode: [['synopsis', '本集概要'], ['opening', '开场'], ['change', '局势变化'], ['ending', '结尾']],
  CharacterState: [['timeLabel', '故事时间'], ['description', '阶段处境'], ['knowledge', '此时知道什么'], ['goals', '此时目标']],
  StoryThread: [['summary', '这条线要处理什么']],
};
export function SeriesPanel({ scopeRef, revision, ontologyVersion, selectedType, onSelectType, onChanged, onRead }: { selectedType: SeriesType; onSelectType(value: SeriesType): void; scopeRef: string; revision: string; ontologyVersion: string; onChanged(): void; onRead(ref: string, revision: string): void }) {
  const [rows, setRows] = useState<EntityRecord[]>([]); const [extras, setExtras] = useState<ContentReadOutput>();
  const [stale, setStale] = useState<string[]>([]); const [loaded, setLoaded] = useState(false);
  const filter = selectedType; const setFilter = onSelectType; const [editor, setEditor] = useState<Editor>();
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [pending, setPending] = useState<ChangesCommitInput>();
  const [shared, setShared] = useState<NonNullable<IPBibleData['sharedBible']>>();
  useEffect(() => {
    const request = new AbortController(); setRows([]); setExtras(undefined); setLoaded(false); setError('');
    void (async () => {
      const result: EntityRecord[] = []; let after: string | null = null;
      do { const page: ContentReadOutput = await api('/api/series/context', { scopeRef, revision, ...(after ? { after } : {}) }, SeriesContextOutputSchema, request.signal); result.push(...page.entities); after = page.nextCursor; if (!request.signal.aborted) setStale(page.reviewRefs); } while (after && !request.signal.aborted);
      if (!request.signal.aborted) { setRows(result); setLoaded(true); }
      const options = await api('/api/context/read', { scopeRef, revision, entityTypes: ['Character', 'Source', 'UserDecision', 'Plotline', 'Location', 'StoryPlan', 'Event'] }, ContentReadOutputSchema, request.signal);
      if (!request.signal.aborted) setExtras(options);
    })().catch(error => { if (!request.signal.aborted) setError(errorMessage(error)); });
    return () => request.abort();
  }, [scopeRef, revision]);
  const catalog = [...new Map([...rows, ...(extras?.entities ?? [])].map(row => [row.entityRef, row])).values()];
  const names = new Map(catalog.map(row => [row.entityRef, title(row)]));
  for (const ref of extras?.references ?? []) if (!names.has(ref.entityRef)) names.set(ref.entityRef, ref.title);
  const reference = (ref: string) => <button type="button" className="underline" onClick={() => onRead(ref, revision)}>{names.get(ref) ?? '查看关联记录'}</button>;
  const locked = busy || !!pending;
  async function write(operations: ChangesCommitInput['operations'], summary: string) {
    if (busy) return; const request = pending ?? { scopeRef, expectedRevision: revision, idempotencyKey: crypto.randomUUID(), summary, operations };
    setPending(request); setBusy(true); setError('');
    try { await api('/api/changes/commit', request, ChangesCommitOutputSchema); setPending(undefined); setEditor(undefined); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) { setPending(undefined); if (error.code === 'REVISION_CONFLICT') onChanged(); } setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function upgrade() {
    setBusy(true); setError('');
    try { const preview = await api('/api/ontology/upgrade/preview', { scopeRef, expectedRevision: revision }, OntologyUpgradePreviewOutputSchema); setBusy(false);
      if (!preview.canUpgrade || !['0.3.0', '0.4.0'].includes(preview.availableVersion ?? '')) throw new Error('当前服务尚未提供长期 IP 能力，请先更新服务。');
      await write([{ action: 'ontology_upgrade', namespace: 'narrativeos.filmmaking', version: preview.availableVersion === '0.4.0' ? '0.4.0' : '0.3.0' }], '启用长期 IP 与连续剧本体');
    } catch (error) { setError(errorMessage(error)); setBusy(false); }
  }
  async function moreOptions() {
    if (!extras?.nextCursor || locked) return; setBusy(true);
    try { const page = await api('/api/context/read', { scopeRef, revision, entityTypes: ['Character', 'Source', 'UserDecision', 'Plotline', 'Location', 'StoryPlan', 'Event'], after: extras.nextCursor }, ContentReadOutputSchema); setExtras({ ...page, entities: [...extras.entities, ...page.entities] }); }
    catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }
  function save() {
    if (!editor) return;
    try { const payload = editorPayload(editor); void write([editor.entityRef ? { action: 'entity_replace', entityRef: editor.entityRef, payload } : { action: 'entity_create', localRef: 'new:series-record', payload }], `保存${seriesLabels[editor.type]}`); }
    catch (error) { setError(errorMessage(error)); }
  }
  return <details className="reader-disclosure" open><summary className="cursor-pointer font-medium">长期 IP 与连续剧</summary><div className="mt-4 space-y-4">
    <p className="text-sm text-muted-foreground">保存系列设定、季度发展、人物变化与待兑现的线索。剧情由你和创作客户端决定；留空内容可以之后继续讨论。</p>
    {!['0.3.0', '0.4.0'].includes(ontologyVersion) && <Button size="sm" disabled={locked} onClick={() => void upgrade()}>启用长期 IP 与连续剧</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {pending && !busy && <div className="space-y-2"><p className="text-sm">保存结果尚未确认；重试会核对同一次请求。</p><Button size="sm" onClick={() => void write(pending.operations, pending.summary)}>重试保存</Button></div>}
    {loaded && <SeriesOverview rows={rows} names={names} reviewRefs={stale} onRead={ref => onRead(ref, revision)} />}
    <div className="flex flex-wrap gap-2" aria-label="系列内容类型">{Object.entries(seriesLabels).map(([type, label]) => <Button key={type} size="sm" variant={filter === type ? 'default' : 'outline'} onClick={() => setFilter(type as SeriesType)}>{label} · {rows.filter(row => row.payload.entityType === type).length}</Button>)}</div>
    {['0.3.0', '0.4.0'].includes(ontologyVersion) && <Button size="sm" disabled={locked || !loaded} onClick={() => setEditor(newEditor(filter))}>添加{seriesLabels[filter]}</Button>}
    {!loaded && <p role="status" className="text-sm">正在读取系列上下文…</p>}
    {rows.filter(row => row.payload.entityType === filter).map(row => <article key={row.entityRef} className="space-y-3 rounded-md border p-3">
      <div className="flex items-start justify-between gap-3"><h3 className="font-medium">{title(row)}</h3><Button size="sm" variant="outline" disabled={locked || !['0.3.0', '0.4.0'].includes(ontologyVersion)} onClick={() => setEditor(newEditor(filter, row))}>编辑{seriesLabels[filter]}</Button></div>
      {stale.includes(row.entityRef) && <p className="text-sm text-amber-300">关联设定或来源已变化，请结合原文审读。</p>}
      <SeriesRecord record={row} reference={reference} onShared={setShared} />
    </article>)}
    {loaded && !rows.some(row => row.payload.entityType === filter) && <p className="text-sm text-muted-foreground">还没有保存{seriesLabels[filter]}。</p>}
    {editor && <form aria-label={`编辑${seriesLabels[editor.type]}`} className="space-y-3 rounded-md border p-4" onSubmit={e => { e.preventDefault(); save(); }}>
      <h3 className="font-medium">{editor.entityRef ? '编辑' : '添加'}{seriesLabels[editor.type]}</h3>
      <label className="block text-sm">标题<Input aria-label="系列记录标题" value={editor.values.title ?? ''} disabled={locked} maxLength={200} onChange={e => setEditor({ ...editor, values: { ...editor.values, title: e.target.value } })} /></label>
      {(editor.type === 'Season' || editor.type === 'Episode') && <label className="block text-sm">{editor.type === 'Season' ? '季号' : '集号'}<Input aria-label="系列编号" type="number" min={1} max={10000} value={editor.values.number ?? ''} disabled={locked} onChange={e => setEditor({ ...editor, values: { ...editor.values, number: e.target.value } })} /></label>}
      {(editor.type === 'Season' || editor.type === 'StoryThread') && <RefSelect label="所属 IP" value={editor.values.ipBibleRef ?? ''} types={['IPBible']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, ipBibleRef: v } })} />}
      {editor.type === 'Episode' && <RefSelect label="所属季度" value={editor.values.seasonRef ?? ''} types={['Season']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, seasonRef: v } })} />}
      {editor.type === 'CharacterState' && <>
        <RefSelect label="所属人物" value={editor.values.characterRef ?? ''} types={['Character']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, characterRef: v } })} />
        <RefSelect label="记录于哪一集" value={editor.values.episodeRef ?? ''} types={['Episode']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, episodeRef: v } })} />
        <RefSelect label="接续哪一次状态" value={editor.values.previousStateRef ?? ''} types={['CharacterState']} catalog={catalog.filter(row => row.entityRef !== editor.entityRef && (row.payload.entityType !== 'CharacterState' || row.payload.data.characterRef === editor.values.characterRef))} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, previousStateRef: v } })} />
      </>}
      {editor.type === 'StoryThread' && <><EnumSelect label="线索类型" values={threadKinds} value={editor.values.kind ?? 'foreshadowing'} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, kind: v } })} /><EnumSelect label="推进状态" values={threadStatuses} value={editor.values.status ?? 'planned'} disabled={locked} onChange={v => setEditor({ ...editor, values: { ...editor.values, status: v } })} /></>}
      {textFields[editor.type].map(([key, label]) => <label key={key} className="block text-sm">{label}（可留空）<textarea aria-label={label} className="mt-1 min-h-20 w-full rounded-md border bg-background p-2" maxLength={key === 'timeLabel' ? 500 : editor.type === 'Episode' && key !== 'synopsis' ? 4000 : 12000} disabled={locked} value={editor.values[key] ?? ''} onChange={e => setEditor({ ...editor, values: { ...editor.values, [key]: e.target.value } })} /></label>)}
      {editor.type === 'IPBible' && <><MultiRefs label="系列关联设定" field="canonRefs" editor={editor} catalog={catalog.filter(row => row.entityRef !== editor.entityRef)} disabled={locked} onChange={setEditor} /><SharedBibleEditor currentScope={scopeRef} value={editor.sharedBible} disabled={locked} onChange={value => setEditor({ ...editor, sharedBible: value })} /></>}
      {editor.type === 'Episode' && <MultiRefs label="续写所需上下文" field="contextRefs" editor={editor} catalog={catalog.filter(row => row.entityRef !== editor.entityRef)} disabled={locked} onChange={setEditor} />}
      {(editor.type === 'Season' || editor.type === 'StoryThread') && <MultiRefs label="涉及人物" field="characterRefs" editor={editor} catalog={catalog.filter(row => row.payload.entityType === 'Character')} disabled={locked} onChange={setEditor} />}
      {editor.type === 'Season' && <MultiRefs label="关联故事线" field="plotlineRefs" editor={editor} catalog={catalog.filter(row => row.payload.entityType === 'Plotline')} disabled={locked} onChange={setEditor} />}
      {editor.type === 'CharacterState' && <div className="space-y-2"><p className="text-sm font-medium">此时的人物关系</p>{editor.relationships.map((r, index) => <div key={index} className="space-y-2 rounded border p-2"><RefSelect label={`关系人物 ${index + 1}`} value={r.characterRef} types={['Character']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, relationships: editor.relationships.map((r, i) => i === index ? { ...r, characterRef: v } : r) })} /><Input aria-label={`关系说明 ${index + 1}`} value={r.description} maxLength={4000} disabled={locked} onChange={e => setEditor({ ...editor, relationships: editor.relationships.map((r, i) => i === index ? { ...r, description: e.target.value } : r) })} /><Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setEditor({ ...editor, relationships: editor.relationships.filter((_, i) => i !== index) })}>移除这条关系</Button></div>)}<Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setEditor({ ...editor, relationships: [...editor.relationships, { characterRef: '', description: '' }] })}>添加人物关系</Button></div>}
      {editor.type === 'StoryThread' && <div className="space-y-3"><p className="text-sm font-medium">铺垫、推进、揭示与兑现</p>{editor.milestones.map((m, index) => <div key={index} className="space-y-2 rounded border p-3"><EnumSelect label={`节点阶段 ${index + 1}`} value={m.phase} values={phases} disabled={locked} onChange={v => setEditor({ ...editor, milestones: editor.milestones.map((m, i) => i === index ? { ...m, phase: v } : m) })} /><RefSelect label={`节点分集 ${index + 1}`} value={m.episodeRef} types={['Episode']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, milestones: editor.milestones.map((m, i) => i === index ? { ...m, episodeRef: v, sceneRef: '' } : m) })} />
        <MilestoneScene scopeRef={scopeRef} revision={revision} episodeRef={m.episodeRef} value={m.sceneRef} disabled={locked} onChange={v => setEditor({ ...editor, milestones: editor.milestones.map((m, i) => i === index ? { ...m, sceneRef: v } : m) })} />
        <RefSelect label={`关联事件 ${index + 1}`} value={m.eventRef} types={['Event']} catalog={catalog} disabled={locked} onChange={v => setEditor({ ...editor, milestones: editor.milestones.map((m, i) => i === index ? { ...m, eventRef: v } : m) })} />
        <Input aria-label={`节点内容 ${index + 1}`} value={m.description} maxLength={4000} disabled={locked} onChange={e => setEditor({ ...editor, milestones: editor.milestones.map((m, i) => i === index ? { ...m, description: e.target.value } : m) })} /><Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setEditor({ ...editor, milestones: editor.milestones.filter((_, i) => i !== index) })}>移除这个节点</Button></div>)}<Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setEditor({ ...editor, milestones: [...editor.milestones, { phase: 'plant', episodeRef: '', sceneRef: '', eventRef: '', description: '' }] })}>添加剧情节点</Button></div>}
      {editor.type !== 'Episode' && <MultiRefs label="内容来源" field="sourceRefs" editor={editor} catalog={catalog.filter(row => row.payload.entityType === 'Source' || row.payload.entityType === 'UserDecision')} disabled={locked} onChange={setEditor} />}
      {extras?.nextCursor && <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => void moreOptions()}>加载更多人物、设定与来源</Button>}
      <div className="flex gap-2"><Button size="sm" type="submit" disabled={locked}>保存{seriesLabels[editor.type]}</Button><Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setEditor(undefined)}>收起编辑</Button></div>
    </form>}
    {shared && <SharedBibleReader link={shared} onClose={() => setShared(undefined)} />}
  </div></details>;
}
function RefSelect({ label, value, types, catalog, disabled, onChange }: { label: string; value: string; types: string[]; catalog: EntityRecord[]; disabled: boolean; onChange(value: string): void }) {
  const rows = catalog.filter(row => types.includes(row.payload.entityType));
  return <label className="block text-sm">{label}<select aria-label={label} className={selectClass} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}><option value="">暂未指定</option>{value && !rows.some(row => row.entityRef === value) && <option value={value}>已有引用（未加载）</option>}{rows.map(row => <option key={row.entityRef} value={row.entityRef}>{row.payload.entityType === 'Episode' ? `第${row.payload.data.number}集 · ` : row.payload.entityType === 'Season' ? `第${row.payload.data.number}季 · ` : ''}{title(row)}</option>)}</select></label>;
}
function EnumSelect({ label, value, values, disabled, onChange }: { label: string; value: string; values: Record<string, string>; disabled: boolean; onChange(value: string): void }) { return <label className="block text-sm">{label}<select aria-label={label} className={selectClass} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>{Object.entries(values).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>; }
function MultiRefs({ label, field, editor, catalog, disabled, onChange }: { label: string; field: string; editor: Editor; catalog: EntityRecord[]; disabled: boolean; onChange(value: Editor): void }) {
  const selected = editor.refs[field] ?? [];
  const choices = [...catalog.map(row => ({ ref: row.entityRef, label: title(row) })), ...selected.filter(ref => !catalog.some(row => row.entityRef === ref)).map(ref => ({ ref, label: '已有引用（未加载）' }))];
  return <fieldset className="space-y-2 rounded border p-2"><legend className="text-sm">{label}（可不选）</legend><div className="max-h-40 space-y-1 overflow-auto">{choices.map(row => <label key={row.ref} className="flex gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={selected.includes(row.ref)} onChange={e => onChange({ ...editor, refs: { ...editor.refs, [field]: e.target.checked ? [...selected, row.ref] : selected.filter(ref => ref !== row.ref) } })} />{row.label}</label>)}</div></fieldset>;
}
function MilestoneScene({ scopeRef, revision, episodeRef, value, disabled, onChange }: { scopeRef: string; revision: string; episodeRef: string; value: string; disabled: boolean; onChange(value: string): void }) {
  const [data, setData] = useState<ContentReadOutput>(); const [error, setError] = useState('');
  useEffect(() => { setData(undefined); setError(''); if (!episodeRef) return; const controller = new AbortController(); void api('/api/context/read', { scopeRef, revision, episodeRef }, ContentReadOutputSchema, controller.signal).then(setData).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); }); return () => controller.abort(); }, [scopeRef, revision, episodeRef]);
  async function more() { if (!data?.nextCursor) return; try { const page = await api('/api/context/read', { scopeRef, revision, episodeRef, after: data.nextCursor }, ContentReadOutputSchema); setData({ ...page, entities: [...data.entities, ...page.entities] }); } catch (e) { setError(errorMessage(e)); } }
  return <><RefSelect label="对应场次（可留空）" value={value} catalog={data?.entities ?? []} types={['Scene']} disabled={disabled || !episodeRef} onChange={onChange} />{data?.nextCursor && <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => void more()}>加载更多场次</Button>}{error && <p role="alert">{error}</p>}</>;
}
function SharedBibleEditor({ currentScope, value, disabled, onChange }: { currentScope: string; value: Editor['sharedBible']; disabled: boolean; onChange(value: Editor['sharedBible']): void }) {
  const [projects, setProjects] = useState<{ projectRef: string; name: string }[]>([]); const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState(''); const [source, setSource] = useState<ContentReadOutput>(); const [error, setError] = useState('');
  useEffect(() => { const controller = new AbortController(); void api('/api/projects/list', {}, ProjectListOutputSchema, controller.signal).then(data => { setProjects(data.projects); setCursor(data.nextCursor); }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); }); return () => controller.abort(); }, []);
  useEffect(() => { setSource(undefined); setError(''); if (!selected) return; const controller = new AbortController(); void (async () => {
    const opened = await api('/api/projects/open', { projectRef: selected }, ProjectOpenSchema, controller.signal);
    if (opened.scope.scopeRef === currentScope) throw new Error('请选择另一作品；本作品直接选择关联设定。');
    const data = await api('/api/context/read', { scopeRef: opened.scope.scopeRef, revision: opened.scope.revision, entityTypes: ['IPBible'] }, ContentReadOutputSchema, controller.signal); if (!controller.signal.aborted) setSource(data);
  })().catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); }); return () => controller.abort(); }, [selected, currentScope]);
  async function more(kind: 'projects' | 'bibles') { try { if (kind === 'projects' && cursor) { const page = await api('/api/projects/list', { after: cursor }, ProjectListOutputSchema); setProjects([...projects, ...page.projects]); setCursor(page.nextCursor); } else if (source?.nextCursor) { const page = await api('/api/context/read', { scopeRef: source.scopeRef, revision: source.revision, entityTypes: ['IPBible'], after: source.nextCursor }, ContentReadOutputSchema); setSource({ ...page, entities: [...source.entities, ...page.entities] }); } } catch (e) { setError(errorMessage(e)); } }
  return <fieldset className="space-y-2 rounded border p-3"><legend className="text-sm">共享另一作品的 IP 设定（可选）</legend><p className="text-xs text-muted-foreground">引用选择时的保存版本；后续修改不自动覆盖这里。</p>{value && <div className="text-sm">已引用固定版本设定。<Button size="sm" type="button" variant="outline" disabled={disabled} onClick={() => onChange(undefined)}>移除共享引用</Button></div>}
    <select aria-label="共享 IP 来源作品" className={selectClass} value={selected} disabled={disabled} onChange={e => setSelected(e.target.value)}><option value="">选择来源作品</option>{projects.map(p => <option key={p.projectRef} value={p.projectRef}>{p.name}</option>)}</select>
    {cursor && <Button size="sm" type="button" variant="outline" disabled={disabled} onClick={() => void more('projects')}>加载更多作品</Button>}
    {source && <><RefSelect label="共享 IP 来源设定" value={value?.scopeRef === source.scopeRef ? value.entityRef : ''} types={['IPBible']} catalog={source.entities} disabled={disabled} onChange={entityRef => onChange(entityRef ? { entityRef, scopeRef: source.scopeRef, revision: source.revision } : undefined)} />{!source.total && <p className="text-sm">来源作品还没有 IP 设定。</p>}{source.nextCursor && <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => void more('bibles')}>加载更多 IP 设定</Button>}</>}{error && <p role="alert">{error}</p>}
  </fieldset>;
}
export function SharedBibleReader({ link, onClose }: { link: NonNullable<IPBibleData['sharedBible']>; onClose(): void }) {
  const [data, setData] = useState<ContentReadOutput>(); const [error, setError] = useState('');
  useEffect(() => { const controller = new AbortController(); setData(undefined); setError(''); void api('/api/series/context', { scopeRef: link.scopeRef, revision: link.revision, focusRef: link.entityRef }, SeriesContextOutputSchema, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); }); return () => controller.abort(); }, [link.scopeRef, link.revision, link.entityRef]);
  async function more() { if (!data?.nextCursor) return; try { const page = await api('/api/series/context', { scopeRef: link.scopeRef, revision: link.revision, focusRef: link.entityRef, after: data.nextCursor }, SeriesContextOutputSchema); setData({ ...page, entities: [...data.entities, ...page.entities], references: [...data.references, ...page.references] }); } catch (e) { setError(errorMessage(e)); } }
  const names = new Map([...(data?.references ?? []).map(r => [r.entityRef, r.title] as const), ...(data?.entities ?? []).map(r => [r.entityRef, title(r)] as const)]);
  return <section aria-label="共享 IP 固定版本" className="space-y-3 rounded-md border p-4"><div className="flex justify-between gap-3"><h3 className="font-medium">共享 IP · 引用时版本</h3><Button size="sm" variant="outline" onClick={onClose}>关闭共享设定</Button></div><p className="text-xs text-muted-foreground">来源的后续修改不会自动合入本作品。继续创作时可在客户端审读是否采用新版。</p>{error && <p role="alert">{error}</p>}{!data && !error && <p role="status">正在读取来源…</p>}
    {data?.entities.map(row => <article key={row.entityRef} className="space-y-2 rounded border p-3"><h4 className="font-medium">{title(row)}</h4><SeriesRecord record={row} reference={ref => names.get(ref) ?? '关联记录'} />{row.payload.entityType === 'Character' && <p className="whitespace-pre-wrap text-sm">{row.payload.data.description}</p>}{row.payload.entityType === 'Source' && <p className="whitespace-pre-wrap text-sm">{row.payload.data.excerpt}</p>}</article>)}
    {data?.nextCursor && <Button size="sm" variant="outline" onClick={() => void more()}>继续读取共享上下文</Button>}
  </section>;
}
