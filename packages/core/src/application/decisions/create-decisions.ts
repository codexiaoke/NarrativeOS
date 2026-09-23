import { BusinessError, Value } from '@narrativeos/contracts/common';
import { DecisionEvaluateInputSchema, DecisionReadInputSchema, type DecisionEvaluateInput, type DecisionReadInput, type DecisionRecord, type DecisionOutput } from '@narrativeos/contracts/decisions';
import type { Persistence } from '../../ports/persistence.js';
import type { DecisionProvider } from '../../ports/decision-provider.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { prepareDecision, interpretDecision } from '../../domain/decisions/evaluate.js';

export function createDecisions(ports: { persistence: Persistence; system: System; getDecisionProvider: () => Promise<DecisionProvider> }) {
  const { persistence, system, getDecisionProvider } = ports;
  const inFlight = new Map<string, Promise<DecisionRecord>>();
  function scope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write') {
    authorize(ctx, permission);
    const project = persistence.read.projects.openScope(scopeRef);
    if (!project) throw new BusinessError({ code: 'NOT_FOUND', message: '项目范围不存在，请重新打开项目。', retryable: false });
    authorize(ctx, permission, project.project.projectRef);
    return project;
  }
  function requireRevision(actual: string, expected: string) {
    if (actual !== expected) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '项目已更新，请重新读取后再判断。', currentRevision: actual, retryable: false });
  }
  return {
    async decisionEvaluate(input: DecisionEvaluateInput, ctx: ExecutionContext): Promise<DecisionOutput> {
      if (!Value.Check(DecisionEvaluateInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '判断参数不符合契约。', retryable: false });
      const project = scope(input.scopeRef, ctx, 'write');
      requireRevision(project.scope.revision, input.expectedRevision);
      const decisionProvider = await getDecisionProvider();
      const prepared = prepareDecision(input.request, JSON.stringify(project));
      const fingerprint = system.fingerprint({ scopeRef: input.scopeRef, revision: input.expectedRevision, ...prepared });
      const prior = persistence.read.decisions.find(input.scopeRef, fingerprint, decisionProvider.identity);
      // A floating model alias is not an immutable version: reuse only for a short, bounded window.
      const age = prior ? Date.parse(system.now()) - Date.parse(prior.record.createdAt) : Infinity;
      if (prior && prior.record.provider.status === 'answered' && age >= 0 && age < 120000) return { record: prior.record, currentRevision: project.scope.revision, isCurrent: true, reused: true };
      const key = system.fingerprint([fingerprint, decisionProvider.identity]);
      let pending = inFlight.get(key);
      const reused = !!pending;
      if (!pending) {
        pending = (async () => {
          const provider = await decisionProvider.evaluate(prepared);
          const record: DecisionRecord = { decisionRef: system.newRef('decision'), scopeRef: input.scopeRef, sourceRevision: input.expectedRevision,
            request: input.request, profileVersion: prepared.profileVersion, createdAt: system.now(), status: interpretDecision(input.request.scenario, provider), provider };
          // The external call has finished; never hold a database transaction across network I/O.
          persistence.transaction(tx => tx.decisions.save({ record, fingerprint, providerIdentity: decisionProvider.identity, clientId: ctx.clientId }));
          return record;
        })();
        inFlight.set(key, pending);
        void pending.finally(() => inFlight.delete(key)).catch(() => {});
      }
      const record = await pending;
      const current = scope(input.scopeRef, ctx, 'write');
      requireRevision(current.scope.revision, input.expectedRevision);
      return { record, currentRevision: current.scope.revision, isCurrent: true, reused };
    },
    decisionRead(input: DecisionReadInput, ctx: ExecutionContext): DecisionOutput {
      if (!Value.Check(DecisionReadInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '判断读取参数不符合契约。', retryable: false });
      const project = scope(input.scopeRef, ctx, 'read');
      const saved = persistence.read.decisions.read(input.scopeRef, input.decisionRef);
      if (!saved) throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到该范围内的判断记录。', retryable: false });
      const snapshot = persistence.read.content.read(input.scopeRef, project.scope.revision);
      const versions = new Map(snapshot?.entities.map(entity => [entity.entityRef, entity.recordRevision]));
      const matchesCurrentEvidence = (refs: readonly { entityRef: string; recordRevision: string }[]) =>
        refs.length > 0 && refs.every(ref => versions.get(ref.entityRef) === ref.recordRevision);
      // A formal commit evaluates against its pre-commit revision, then binds the
      // judgment to records in the newly committed revision. An unchanged binding
      // is current evidence even though sourceRevision names the old revision.
      const attached = snapshot?.entities.some(entity => [entity.confirmation, entity.pendingReview].some(check =>
        check && 'decisionRef' in check && check.decisionRef === input.decisionRef && matchesCurrentEvidence(check.evidenceVersions)))
        || snapshot?.claims.some(claim => claim.decisionRefs.includes(input.decisionRef) && matchesCurrentEvidence(claim.evidenceVersions));
      return { record: saved.record, currentRevision: project.scope.revision,
        isCurrent: saved.record.sourceRevision === project.scope.revision || !!attached, reused: true };
    },
  };
}
