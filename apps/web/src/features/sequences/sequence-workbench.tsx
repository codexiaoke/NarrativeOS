import { useCallback, useEffect, useState } from 'react';
import type { ProductionReadOutput, SequenceRecord } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { SequencePreview } from '../projects/sequence-preview';
import { SequenceEditor } from './sequence-editor';
import { FilmExportPanel } from './film-export-panel';
export function SequenceWorkbench({ scopeRef, data, blocked, onChanged, onLockedChange }: { scopeRef: string; data: ProductionReadOutput; blocked: boolean; onChanged(): void; onLockedChange(value: boolean): void }) {
  const [editor, setEditor] = useState<{ sequence?: SequenceRecord }>(), [locks, setLocks] = useState<ReadonlySet<string>>(new Set());
  const lock = useCallback((ref: string, value: boolean) => setLocks(prior => { if (prior.has(ref) === value) return prior; const next = new Set(prior); if (value) next.add(ref); else next.delete(ref); return next; }), []);
  useEffect(() => { onLockedChange(locks.size > 0); return () => onLockedChange(false); }, [locks, onLockedChange]);
  const sequences = [...new Set(data.sequences.map(row => row.sequenceRef))].map(ref => data.sequences.filter(row => row.sequenceRef === ref).sort((a, b) => b.version - a.version)[0]!);
  const shots = [...new Set(data.shots.map(row => row.shotRef))].map(ref => data.shots.filter(row => row.shotRef === ref).sort((a, b) => b.version - a.version)[0]!);
  return <section aria-label="剪辑与成片" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-medium">剪辑与成片</h4><Button size="sm" variant="outline" disabled={blocked || !!editor || locks.size > 0} onClick={() => setEditor({})}>新建剪辑</Button></div>
    {editor && <SequenceEditor key={editor.sequence?.sequenceRef ?? 'new'} scopeRef={scopeRef} data={data} {...(editor.sequence ? { sequence: editor.sequence } : {})} blocked={blocked || [...locks].some(ref => ref !== 'editor')} onClosed={() => setEditor(undefined)} onChanged={onChanged} onLockedChange={lock} />}
    {sequences.map(sequence => <article key={sequence.sequenceRef} className="space-y-3 rounded-lg border p-3">
      <SequencePreview sequence={sequence} scopeRef={scopeRef} shots={data.shots} reviewReasons={data.sequenceReviews.find(row => row.ref === sequence.sequenceRef)?.reasons ?? []} />
      <Button size="sm" variant="outline" disabled={blocked || !!editor || locks.size > 0} onClick={() => setEditor({ sequence })}>编辑 {sequence.title}</Button>
      <FilmExportPanel scopeRef={scopeRef} sequence={sequence} data={data} blocked={blocked || !!editor || [...locks].some(ref => ref !== sequence.sequenceRef)} onChanged={onChanged} onLockedChange={lock} />
    </article>)}
  </section>;
}
