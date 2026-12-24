import { useEffect, useState } from 'react';
import { ChangesCommitOutputSchema, ContentReadOutputSchema, type ChangesCommitInput, type ContentReadOutput, type EntityRecord } from '@narrativeos/contracts/changes';
import { ScriptOutlineOutputSchema, type ScriptOutlineOutput } from '@narrativeos/contracts/script';
import { OntologyUpgradePreviewOutputSchema, type OntologyUpgradePreviewOutput } from '@narrativeos/contracts/ontology';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api-client';

type Editor = { original?: ScriptOutlineOutput['episodes'][number]; episodeRef?: string; number: string; title: string; synopsis: string };
type Assignment = { scene: EntityRecord; episodeRef: string; order: string };
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
const selectClass = 'rounded-md border bg-background px-3 py-2 text-sm';
const ordered = (row: EntityRecord | undefined) => row?.payload.entityType === 'Scene' && row.payload.data.orderInEpisode != null;

export function ScriptPanel({ scopeRef, revision, ontologyVersion, selected, onSelectEpisode, onChanged, onReadScene }: {
  scopeRef: string; revision: string; ontologyVersion: string; onChanged(): void; onReadScene(ref: string, revision: string): void;
  selected: string; onSelectEpisode(ref: string): void;
}) {
  const [outline, setOutline] = useState<ScriptOutlineOutput>();
  const [preview, setPreview] = useState<OntologyUpgradePreviewOutput>();
  const [scenes, setScenes] = useState<ContentReadOutput>();
  const [query, setQuery] = useState(''); const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<Editor>(); const [assignment, setAssignment] = useState<Assignment>();
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ChangesCommitInput>();
  useEffect(() => {
    const request = new AbortController(); setOutline(undefined); setError('');
    void api('/api/script/outline', { scopeRef, revision }, ScriptOutlineOutputSchema, request.signal)
      .then(value => { if (!request.signal.aborted) setOutline(value); }).catch(error => { if (!request.signal.aborted) setError(message(error)); });
    if (ontologyVersion === '0.1.0') void api('/api/ontology/upgrade/preview', { scopeRef, expectedRevision: revision }, OntologyUpgradePreviewOutputSchema, request.signal)
      .then(value => { if (!request.signal.aborted) setPreview(value); }).catch(error => { if (!request.signal.aborted) setError(message(error)); });
    return () => request.abort();
  }, [scopeRef, revision, ontologyVersion]);
  useEffect(() => {
    const request = new AbortController(); setScenes(undefined);
    void api('/api/context/read', { scopeRef, revision, episodeRef: selected === 'unassigned' ? null : selected,
      ...(search ? { query: search } : {}) }, ContentReadOutputSchema, request.signal)
      .then(value => { if (!request.signal.aborted) setScenes(value); }).catch(error => { if (!request.signal.aborted) setError(message(error)); });
    return () => request.abort();
  }, [scopeRef, revision, selected, search]);
  async function write(operations: ChangesCommitInput['operations'], summary: string) {
    if (busy) return;
    const request = pending ?? { scopeRef, expectedRevision: revision, idempotencyKey: crypto.randomUUID(), summary, operations };
    setPending(request); setBusy(true); setError('');
    try {
      await api('/api/changes/commit', request, ChangesCommitOutputSchema);
      setPending(undefined); setEditor(undefined); setAssignment(undefined); onChanged();
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        setPending(undefined); if (error.code === 'REVISION_CONFLICT') onChanged();
      }
      setError(message(error));
    } finally { setBusy(false); }
  }
  async function more(kind: 'episodes' | 'scenes') {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (kind === 'episodes' && outline?.nextCursor) {
        const value = await api('/api/script/outline', { scopeRef, revision: outline.revision, after: outline.nextCursor }, ScriptOutlineOutputSchema);
        setOutline({ ...value, episodes: [...outline.episodes, ...value.episodes] });
      } else if (kind === 'scenes' && scenes?.nextCursor) {
        const value = await api('/api/context/read', { scopeRef, revision: scenes.revision, episodeRef: selected === 'unassigned' ? null : selected,
          after: scenes.nextCursor, ...(search ? { query: search } : {}) }, ContentReadOutputSchema);
        setScenes({ ...value, entities: [...scenes.entities, ...value.entities] });
      }
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  function saveEpisode() {
    if (!editor) return;
    const number = Number(editor.number);
    if (!Number.isInteger(number) || number < 1 || number > 10000 || !editor.title.trim()) { setError('请填写有效集数和本集标题。'); return; }
    const previous = editor.original;
    const preserved = previous ? { ...(previous.seasonRef ? { seasonRef: previous.seasonRef } : {}), ...(previous.opening ? { opening: previous.opening } : {}), ...(previous.change ? { change: previous.change } : {}), ...(previous.ending ? { ending: previous.ending } : {}), ...(previous.contextRefs ? { contextRefs: previous.contextRefs } : {}) } : {};
    const data = { ...preserved, number, title: editor.title.trim(), ...(editor.synopsis.trim() ? { synopsis: editor.synopsis.trim() } : {}) };
    // Replacement lets an explicitly cleared synopsis stay cleared.
    void write([editor.episodeRef ? { action: 'entity_replace', entityRef: editor.episodeRef, payload: { entityType: 'Episode', data } }
      : { action: 'entity_create', localRef: 'new:episode', payload: { entityType: 'Episode', data } }], editor.episodeRef ? '修改分集信息' : '添加分集');
  }
  function saveAssignment() {
    if (!assignment) return;
    const order = assignment.order.trim() ? Number(assignment.order) : null;
    if (assignment.episodeRef !== 'unassigned' && order !== null && (!Number.isInteger(order) || order < 1 || order > 10000)) { setError('场次顺序需为1至10000的整数，也可以暂时不填。'); return; }
    void write([{ action: 'entity_update', entityRef: assignment.scene.entityRef, changes: { entityType: 'Scene', data: {
      episodeRef: assignment.episodeRef === 'unassigned' ? null : assignment.episodeRef,
      orderInEpisode: assignment.episodeRef === 'unassigned' ? null : order,
    } } }], '调整场次分集与顺序');
  }
  function swap(left: EntityRecord, right: EntityRecord) {
    if (left.payload.entityType !== 'Scene' || right.payload.entityType !== 'Scene') return;
    const positions = [left.payload.data.orderInEpisode, right.payload.data.orderInEpisode];
    if (positions.some(value => value == null)) return;
    void write([left, right].map((row, index) => ({ action: 'entity_update', entityRef: row.entityRef,
      changes: { entityType: 'Scene', data: { orderInEpisode: positions[1 - index]! } } })), '交换相邻场次的播放顺序');
  }
  const locked = busy || !!pending;
  const selectedEpisode = outline?.episodes.find(row => row.episodeRef === selected);
  return <section aria-label="分集与场次" className="space-y-4 rounded-lg border p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-medium">分集与场次</h2>
      {ontologyVersion !== '0.1.0' && <Button size="sm" variant="outline" disabled={locked} onClick={() => setEditor({ number: '', title: '', synopsis: '' })}>添加分集</Button>}</div>
    {ontologyVersion === '0.1.0' && <div className="space-y-2"><p className="text-sm text-muted-foreground">{preview?.message ?? '正在检查分集能力…'}</p>
      {preview?.canUpgrade && <Button size="sm" disabled={locked} onClick={() => void write([{ action: 'ontology_upgrade', namespace: 'narrativeos.filmmaking', version: preview.availableVersion === '0.4.0' ? '0.4.0' : preview.availableVersion === '0.3.0' ? '0.3.0' : '0.2.0' }], '启用分集本体')}>启用分集</Button>}</div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {pending && !busy && <div className="space-y-2"><p className="text-sm">保存结果尚未确认。重试会核对同一次保存，不会创建新的请求。</p>
      <Button size="sm" onClick={() => void write(pending.operations, pending.summary)}>重试保存</Button></div>}
    {editor && <form className="space-y-3 rounded-md border p-3" onSubmit={event => { event.preventDefault(); saveEpisode(); }}>
      <p className="text-sm font-medium">{editor.episodeRef ? '编辑分集' : '添加分集'}</p>
      <label className="block text-sm">集数<Input aria-label="集数" type="number" min="1" max="10000" value={editor.number} disabled={locked} onChange={event => setEditor({ ...editor, number: event.target.value })} /></label>
      <label className="block text-sm">本集标题<Input aria-label="本集标题" maxLength={200} value={editor.title} disabled={locked} onChange={event => setEditor({ ...editor, title: event.target.value })} /></label>
      <label className="block text-sm">本集概要（可留空）<textarea aria-label="本集概要" className="mt-1 min-h-24 w-full rounded-md border bg-background p-2" maxLength={12000} value={editor.synopsis} disabled={locked} onChange={event => setEditor({ ...editor, synopsis: event.target.value })} /></label>
      <p className="text-xs text-muted-foreground">保存你或创作客户端确定的内容，软件不会自动写概要。</p>
      <div className="flex gap-2"><Button size="sm" type="submit" disabled={locked}>保存分集</Button><Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setEditor(undefined)}>收起</Button></div>
    </form>}
    {outline && <>
      <div className="flex flex-wrap gap-2" aria-label="分集目录"><Button size="sm" variant={selected === 'unassigned' ? 'default' : 'outline'} onClick={() => { onSelectEpisode('unassigned'); setSearch(''); setQuery(''); }}>未分集 · {outline.unassignedSceneCount}</Button>
        {outline.episodes.map(row => <Button key={row.episodeRef} size="sm" variant={selected === row.episodeRef ? 'default' : 'outline'} onClick={() => { onSelectEpisode(row.episodeRef); setSearch(''); setQuery(''); }}>{row.seasonTitle && `${row.seasonTitle} · `}第{row.number}集 · {row.title} · {row.sceneCount}场</Button>)}</div>
      {outline.nextCursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => void more('episodes')}>继续加载分集</Button>}
      {selectedEpisode && <div className="space-y-2"><p className="whitespace-pre-wrap text-sm">{selectedEpisode.synopsis ?? '本集概要尚未填写。'}</p>
        <Button size="sm" variant="outline" disabled={locked} onClick={() => setEditor({ original: selectedEpisode, episodeRef: selectedEpisode.episodeRef, number: String(selectedEpisode.number), title: selectedEpisode.title, synopsis: selectedEpisode.synopsis ?? '' })}>编辑分集信息</Button></div>}
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); }}><Input aria-label="检索本集正文" placeholder="检索这组场次的正文" maxLength={200} value={query} onChange={event => setQuery(event.target.value)} /><Button type="submit" size="sm">检索</Button></form>
      {scenes && <><p className="text-xs text-muted-foreground">已读取{scenes.entities.length} / {scenes.total}场。播放顺序与故事发生时间分别记录。</p>
        <ol className="space-y-3">{scenes.entities.map((row, index) => row.payload.entityType === 'Scene' && <li key={row.entityRef} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
          <button className="text-left underline underline-offset-4" onClick={() => onReadScene(row.entityRef, scenes.revision)}>{row.payload.data.orderInEpisode == null ? '未排序' : `第${row.payload.data.orderInEpisode}场`} · {row.payload.data.title}</button>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={locked} onClick={() => setAssignment({ scene: row, episodeRef: row.payload.entityType === 'Scene' ? row.payload.data.episodeRef ?? 'unassigned' : 'unassigned', order: row.payload.entityType === 'Scene' && row.payload.data.orderInEpisode != null ? String(row.payload.data.orderInEpisode) : '' })}>调整归属</Button>
            {selected !== 'unassigned' && !search && <><Button size="sm" variant="outline" disabled={locked || !ordered(row) || !ordered(scenes.entities[index - 1])} onClick={() => swap(row, scenes.entities[index - 1]!)}>上移</Button>
              <Button size="sm" variant="outline" disabled={locked || !ordered(row) || !ordered(scenes.entities[index + 1])} onClick={() => swap(row, scenes.entities[index + 1]!)}>下移</Button></>}
          </div></li>)}</ol>
        {scenes.nextCursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => void more('scenes')}>继续加载本组场次</Button>}
        {!scenes.total && <p className="text-sm text-muted-foreground">{search ? '没有匹配的场次。' : '这组还没有场次。已有场次可从“未分集”中调整归属。'}</p>}
      </>}
    </>}
    {assignment && <form className="space-y-3 rounded-md border p-3" onSubmit={event => { event.preventDefault(); saveAssignment(); }}>
      <p className="text-sm font-medium">调整“{assignment.scene.payload.entityType === 'Scene' ? assignment.scene.payload.data.title : ''}”</p>
      <label className="block text-sm">所属分集 <select aria-label="所属分集" className={selectClass} value={assignment.episodeRef} disabled={locked} onChange={event => setAssignment({ ...assignment, episodeRef: event.target.value })}>
        <option value="unassigned">未分集</option>{outline?.episodes.map(row => <option key={row.episodeRef} value={row.episodeRef}>{row.seasonTitle && `${row.seasonTitle} · `}第{row.number}集 · {row.title}</option>)}</select></label>
      {outline?.nextCursor && <p className="text-xs text-muted-foreground">下拉框显示已加载分集；在目录继续加载后可选择其他集。</p>}
      {assignment.episodeRef !== 'unassigned' && <label className="block text-sm">集内场次顺序（可留空）<Input aria-label="集内场次顺序" type="number" min="1" max="10000" value={assignment.order} disabled={locked} onChange={event => setAssignment({ ...assignment, order: event.target.value })} /></label>}
      <div className="flex gap-2"><Button size="sm" type="submit" disabled={locked}>保存场次归属</Button><Button size="sm" type="button" variant="outline" disabled={locked} onClick={() => setAssignment(undefined)}>收起</Button></div>
    </form>}
  </section>;
}
