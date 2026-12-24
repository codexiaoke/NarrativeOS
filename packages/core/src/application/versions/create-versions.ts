import { reviewRefs } from '../../domain/ontology/validate-content.js';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import { VersionsListInputSchema, VersionsCompareInputSchema, type VersionsListInput, type VersionsListOutput, type VersionsCompareInput, type VersionsCompareOutput, type VersionDifference } from '@narrativeos/contracts/versions';
import type { Persistence } from '../../ports/persistence.js';
import type { ExecutionContext } from '../execution-context.js';
import type { System } from '../../ports/system.js';
export function createVersionReaders(ports: { persistence: Persistence; system: System; readSnapshot(scopeRef: string, revision: string | undefined, ctx: ExecutionContext): ContentSnapshot }) {
  return {
    versionsList(input: VersionsListInput, ctx: ExecutionContext): VersionsListOutput {
      if (!Value.Check(VersionsListInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '版本列表参数不符合契约。', retryable: false });
      const current = ports.readSnapshot(input.scopeRef, input.revision, ctx);
      const limit = input.limit ?? 20;
      const rows = ports.persistence.read.content.listRevisions(input.scopeRef, current.revision, input.before, limit + 1);
      return { scopeRef: input.scopeRef, revision: current.revision, versions: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1]!.revision : null };
    },
    versionsCompare(input: VersionsCompareInput, ctx: ExecutionContext): VersionsCompareOutput {
      if (!Value.Check(VersionsCompareInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '版本比较参数不符合契约。', retryable: false });
      const from = ports.readSnapshot(input.scopeRef, input.fromRevision, ctx); const to = ports.readSnapshot(input.scopeRef, input.toRevision, ctx);
      const differences: VersionDifference[] = [];
      const oldEntities = new Map(from.entities.map(e => [e.entityRef, e])); const newEntities = new Map(to.entities.map(e => [e.entityRef, e]));
      for (const ref of new Set([...oldEntities.keys(), ...newEntities.keys()])) {
        const before = oldEntities.get(ref) ?? null; const after = newEntities.get(ref) ?? null;
        if (ports.system.fingerprint(before) !== ports.system.fingerprint(after)) differences.push({ kind: 'entity', ref, cursor: `entity:${ref}`, change: !before ? 'added' : !after ? 'removed' : 'modified', before, after });
      }
      const oldClaims = new Map(from.claims.map(c => [c.claimRef, c])); const newClaims = new Map(to.claims.map(c => [c.claimRef, c]));
      for (const ref of new Set([...oldClaims.keys(), ...newClaims.keys()])) {
        const before = oldClaims.get(ref) ?? null; const after = newClaims.get(ref) ?? null;
        if (ports.system.fingerprint(before) !== ports.system.fingerprint(after)) differences.push({ kind: 'claim', ref, cursor: `claim:${ref}`, change: !before ? 'added' : !after ? 'removed' : 'modified', before, after });
      }
      differences.sort((a, b) => a.cursor.localeCompare(b.cursor));
      const index = input.after ? differences.findIndex(d => d.cursor === input.after) : -1;
      if (input.after && index < 0) throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这次版本比较的分页位置。', retryable: false });
      const page = differences.slice(index + 1, index + 1 + (input.limit ?? 20));
      return { scopeRef: input.scopeRef, fromRevision: from.revision, toRevision: to.revision, differences: page, fromReviewRefs: reviewRefs(from), toReviewRefs: reviewRefs(to), total: differences.length, nextCursor: index + 1 + page.length < differences.length ? page.at(-1)!.cursor : null };
    },
  };
}
