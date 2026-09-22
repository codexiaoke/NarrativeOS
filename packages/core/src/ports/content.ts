import type { ContentSnapshot, ClaimRecord } from '@narrativeos/contracts/changes';
export interface ContentRepository {
  isInitialRevision(scopeRef: string, revision: string): boolean;
  initialize(snapshot: ContentSnapshot): void;
  read(scopeRef: string, revision: string): ContentSnapshot | undefined;
  save(input: { snapshot: ContentSnapshot; expectedRevision: string; projectRef: string; branchRef: string; clientId: string; createdAt: string; summary: string }): void;
  adjacent(scopeRef: string, entityRef: string): ClaimRecord[];
}
