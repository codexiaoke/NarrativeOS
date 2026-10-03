import type { ClaimRecord, ContentSnapshot } from '@narrativeos/contracts/changes';
import type { DecisionRecord, DecisionRequest } from '@narrativeos/contracts/decisions';
import { referenceSummaries } from '../ontology/references.js';
import { reviewRefs } from '../ontology/validate-content.js';
import { prepareDecision } from './evaluate.js';

export const claimEndpoints = (row: ClaimRecord) => [row.claim.subjectRef, ...(row.claim.object.kind === 'reference' ? [row.claim.object.entityRef] : [])];
export function relatedPair(first: ClaimRecord, second: ClaimRecord) {
  return first.claimRef !== second.claimRef && claimEndpoints(first).some(ref => claimEndpoints(second).includes(ref));
}
export function localContinuity(first: ClaimRecord, second: ClaimRecord): string | undefined {
  const a = first.claim, b = second.claim;
  const sameScope = a.narrativeScope.sceneRef === b.narrativeScope.sceneRef && a.narrativeScope.eventRef === b.narrativeScope.eventRef && a.narrativeScope.timeLabel === b.narrativeScope.timeLabel;
  const sameObject = a.object.kind === b.object.kind && (a.object.kind === 'reference' ? b.object.kind === 'reference' && a.object.entityRef === b.object.entityRef : b.object.kind === 'text' && a.object.value === b.object.value);
  if (a.subjectRef === b.subjectRef && a.predicate === b.predicate && a.text === b.text && sameObject && sameScope
    && a.perspective.kind === b.perspective.kind && a.perspective.characterRef === b.perspective.characterRef) return '两条结构化断言及认知、发生范围完全相同；各自来源支持仍需分别检查。';
  const order = (predicate: string) => predicate === 'precedes' || predicate === 'revealed_before';
  if (a.status === 'adopted' && b.status === 'adopted' && order(a.predicate) && order(b.predicate) && a.perspective.kind === 'world' && b.perspective.kind === 'world' && sameScope)
    return '已采用的事件先后与观众获知顺序分别通过图谱无环检查；不推断正文中的时间。';
  return undefined;
}
export function continuityRequest(snapshot: ContentSnapshot, first: ClaimRecord, second: ClaimRecord): Extract<DecisionRequest, { scenario: 'continuity' }> {
  const names = new Set([first.claim.predicate, second.claim.predicate]);
  return { scenario: 'continuity', first: { claimRef: first.claimRef, recordRevision: first.recordRevision, claim: first.claim },
    second: { claimRef: second.claimRef, recordRevision: second.recordRevision, claim: second.claim },
    references: referenceSummaries(snapshot.entities, [], [first, second]), predicates: snapshot.ontology.predicates.filter(p => names.has(p.name)).map(p => ({ name: p.name, description: p.description })) };
}
const canonical = (value: unknown): string => JSON.stringify(value, (_, item: unknown) => item && !Array.isArray(item) && typeof item === 'object'
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
export function currentContinuity(snapshot: ContentSnapshot, record: DecisionRecord): boolean {
  if (record.request.scenario !== 'continuity') return false;
  const request = record.request;
  const first = snapshot.claims.find(row => row.claimRef === request.first.claimRef);
  const second = snapshot.claims.find(row => row.claimRef === request.second.claimRef);
  if (!first || !second || first.origin || second.origin || first.claim.status === 'rejected' || second.claim.status === 'rejected' || !relatedPair(first, second)) return false;
  const stale = new Set(reviewRefs(snapshot));
  if (stale.has(first.claimRef) || stale.has(second.claimRef)) return false;
  const expected = continuityRequest(snapshot, first, second);
  return canonical(request) === canonical(expected) && record.profileVersion === prepareDecision(expected).profileVersion;
}
