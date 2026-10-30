import { DeleteContent } from '../recycle/delete-content';
import { useCallback, useEffect, useState } from 'react';
import type { ProductionReadOutput, SequenceRecord } from '@narrativeos/contracts/production';
import { Icon } from '@/components/ui/icon';
import { Button } from '@/components/ui/button';
import { SequencePreview } from '../projects/sequence-preview';
import { SequenceEditor } from './sequence-editor';
import { FilmExportPanel } from './film-export-panel';
export function SequenceWorkbench({ scopeRef, data, blocked, onChanged, onLockedChange }: { scopeRef: string; data: ProductionReadOutput; blocked: boolean; onChanged(): void; onLockedChange(value: boolean): void }) {
  const [selectedRef, setSelectedRef] = useState('');
  const [editor, setEditor] = useState<{ sequence?: SequenceRecord }>(), [locks, setLocks] = useState<ReadonlySet<string>>(new Set());
  const lock = useCallback((ref: string, value: boolean) => setLocks(prior => { if (prior.has(ref) === value) return prior; const next = new Set(prior); if (value) next.add(ref); else next.delete(ref); return next; }), []);
  useEffect(() => { onLockedChange(locks.size > 0); return () => onLockedChange(false); }, [locks, onLockedChange]);
  const sequences = [...new Set(data.sequences.map(row => row.sequenceRef))].map(ref => data.sequences.filter(row => row.sequenceRef === ref).sort((a, b) => b.version - a.version)[0]!);
  const selected = sequences.find(row => row.sequenceRef === selectedRef) ?? sequences[0];
  return <section aria-label="剪辑与成片" className="space-y-4">
    <div className="sequence-toolbar"><label className="detail-selector">选择剪辑<select aria-label="选择剪辑版本" disabled={blocked || !!editor || locks.size > 0} value={selected?.sequenceRef ?? ''} onChange={event => setSelectedRef(event.target.value)}>{!sequences.length && <option value="">尚无剪辑</option>}{sequences.map(row => <option key={row.sequenceRef} value={row.sequenceRef}>{row.title} · 第 {row.version} 版</option>)}</select></label><Button size="sm" variant="outline" disabled={blocked || !!editor || locks.size > 0} onClick={() => setEditor({})}>新建剪辑</Button>{selected && <Button size="sm" variant="outline" disabled={blocked || !!editor || locks.size > 0} onClick={() => setEditor({ sequence: selected })}>编辑当前剪辑</Button>}{selected && <DeleteContent scopeRef={scopeRef} targets={[{ kind: 'sequence', ref: selected.sequenceRef }]} label="删除当前剪辑" onChanged={onChanged} />}</div>
    {!selected && !editor && <div className="workspace-empty"><Icon name="sequences" /><h2>把片段连成一个故事</h2><p>新建剪辑后，可以安排片段、预览顺序并导出成片。</p></div>}
    {editor && <SequenceEditor key={editor.sequence?.sequenceRef ?? 'new'} scopeRef={scopeRef} data={data} {...(editor.sequence ? { sequence: editor.sequence } : {})} blocked={blocked || [...locks].some(ref => ref !== 'editor')} onClosed={() => setEditor(undefined)} onChanged={onChanged} onLockedChange={lock} />}
    {(selected ? [selected] : []).map(sequence => <article key={sequence.sequenceRef} className="sequence-detail-layout"><div className="sequence-stage">
      <SequencePreview sequence={sequence} scopeRef={scopeRef} shots={data.shots} reviewReasons={data.sequenceReviews.find(row => row.ref === sequence.sequenceRef)?.reasons ?? []} />
      </div><aside className="sequence-export-inspector">
      <FilmExportPanel scopeRef={scopeRef} sequence={sequence} data={data} blocked={blocked || !!editor || [...locks].some(ref => ref !== sequence.sequenceRef)} onChanged={onChanged} onLockedChange={lock} /></aside>
    </article>)}
  </section>;
}
