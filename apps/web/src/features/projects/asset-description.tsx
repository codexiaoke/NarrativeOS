import { useState } from 'react';
import type { LibraryAsset } from '@narrativeos/contracts/library';
import { AssetSemanticsReadOutputSchema, AssetSemanticsWriteOutputSchema, type AssetSemanticsSaveInput } from '@narrativeos/contracts/library/semantics';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
export function AssetDescription({ asset, onChanged }: { asset: LibraryAsset; onChanged(): void }) {
  const [opened, setOpened] = useState(false), [revision, setRevision] = useState(''), [description, setDescription] = useState(''), [concepts, setConcepts] = useState('');
  const [pending, setPending] = useState<AssetSemanticsSaveInput>(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function open() {
    setBusy(true); setError('');
    try { const state = await api('/api/assets/semantics/read', { scopeRef: asset.scopeRef, candidateRef: asset.candidateRef }, AssetSemanticsReadOutputSchema);
      const current = state.indexes.find(row => row.collection === asset.collection); setRevision(state.revision); setDescription(current?.description ?? ''); setConcepts(current?.concepts.join('，') ?? ''); setOpened(true);
    } catch (error) { setError(error instanceof Error ? error.message : '无法读取素材描述。'); } finally { setBusy(false); }
  }
  async function save() {
    const terms = [...new Set(concepts.split(/[,，;；\n]+/).map(value => value.trim()).filter(Boolean))];
    if (!terms.length || terms.length > 32 || terms.some(value => value.length > 120) || !description.trim()) { setError('请填写素材描述及最多32个用逗号分隔的概念。'); return; }
    const input = pending ?? { scopeRef: asset.scopeRef, expectedLibraryRevision: revision, expectedSourceRevision: asset.sourceStateRevision, idempotencyKey: crypto.randomUUID(), collection: asset.collection, candidateRef: asset.candidateRef, description: description.trim(), concepts: terms, source: { kind: 'user' as const, note: '网页补充真实素材内容描述' } };
    setPending(input); setBusy(true); setError('');
    try { await api('/api/assets/semantics/save', input, AssetSemanticsWriteOutputSchema); setPending(undefined); setOpened(false); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) { setPending(undefined); if (error.code === 'REVISION_CONFLICT') { setOpened(false); onChanged(); } } setError(error instanceof Error ? error.message : '无法保存素材描述。'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2">{error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {!opened ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void open()}>补充素材描述</Button> : <form className="space-y-2" onSubmit={event => { event.preventDefault(); void save(); }}>
      <textarea aria-label="素材内容描述" value={description} onChange={event => setDescription(event.target.value)} disabled={busy || !!pending} maxLength={2000} placeholder="结合真实画面或声音，说明内容、外观和用途。" className="w-full rounded border bg-background p-2 text-xs" />
      <input aria-label="素材概念" value={concepts} onChange={event => setConcepts(event.target.value)} disabled={busy || !!pending} maxLength={3900} placeholder="概念用逗号分隔" className="w-full rounded border bg-background p-2 text-xs" />
      <div className="flex gap-2"><Button size="sm" disabled={busy}>{pending ? '核对并重试保存' : '保存描述'}</Button><Button size="sm" type="button" variant="outline" disabled={busy || !!pending} onClick={() => setOpened(false)}>收起</Button></div>
    </form>}</div>;
}
