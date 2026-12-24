import type { VersionRecord } from '@narrativeos/contracts/versions';
import type { ContentSnapshot, ClaimRecord } from '@narrativeos/contracts/changes';
export interface ContentRepository {
  listRevisions(scopeRef: string, revision: string, before: string | undefined, limit: number): VersionRecord[];
  isInitialRevision(scopeRef: string, revision: string): boolean;
  initialize(snapshot: ContentSnapshot): void;
  read(scopeRef: string, revision: string): ContentSnapshot | undefined;
  save(input: { snapshot: ContentSnapshot; expectedRevision: string; projectRef: string; branchRef: string; clientId: string; createdAt: string; summary: string; restoredFrom?: string }): void;
  adjacent(scopeRef: string, entityRef: string): ClaimRecord[];
}
