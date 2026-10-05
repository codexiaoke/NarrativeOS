import type { EntityRecord } from '@narrativeos/contracts/changes';
import type { ReactNode } from 'react';
import { fields, statuses } from './editor-model';
export function DevelopmentRecord({ record, reference }: { record: EntityRecord; reference(ref: string, label?: string, revision?: string): ReactNode }) {
  const payload = record.payload;
  if (payload.entityType !== 'AdaptationPlan' && payload.entityType !== 'DevelopmentProposal') return null;
  const checked = (ref: string) => record.contextVersions?.find(version => version.entityRef === ref)?.recordRevision;
  const links = (label: string, refs: string[] | undefined) => !!refs?.length && <div className="space-y-1 text-sm"><p className="font-medium">{label}</p>{refs.map(ref => <p key={ref}>{reference(ref)}{checked(ref) && <> · {reference(ref, '查看编写时版本', checked(ref))}</>}</p>)}</div>;
  return <>
    {payload.entityType === 'DevelopmentProposal' && <p className="text-sm">{statuses[payload.data.status ?? 'draft']}</p>}
    {fields[payload.entityType].map(([key, label]) => {
      const value = (payload.data as Record<string, unknown>)[key];
      return typeof value === 'string' && <div key={key}><p className="text-sm font-medium">{label}</p><p className="whitespace-pre-wrap leading-7">{value}</p></div>;
    })}
    {links('依据与原文', payload.data.sourceRefs)}
    {payload.entityType === 'DevelopmentProposal' && <>{links('研发上下文', payload.data.contextRefs)}{links('已落实的剧情', payload.data.resultRefs)}</>}
    {payload.entityType === 'AdaptationPlan' && payload.data.mappings?.map((mapping, index) => <div className="space-y-2 rounded border p-3 text-sm" key={index}>
      <p>原文：{reference(mapping.sourceRef)}{checked(mapping.sourceRef) && <> · {reference(mapping.sourceRef, '改编时原文', checked(mapping.sourceRef))}</>}</p>
      <p>对应剧本：{mapping.targetRefs.map(ref => <span className="mr-3" key={ref}>{reference(ref)}</span>)}</p>
      {mapping.approach && <p className="whitespace-pre-wrap">{mapping.approach}</p>}
    </div>)}
  </>;
}
