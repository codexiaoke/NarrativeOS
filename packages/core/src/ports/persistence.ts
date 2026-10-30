import type { RecycleState, RecycleWriteOutput } from '@narrativeos/contracts/recycle';
import type { CraftApplyOutput, ExampleCreateOutput } from '@narrativeos/contracts/craft';
import type { StyleLibraryState, StyleWriteOutput } from '@narrativeos/contracts/styles';
import type { CreativeReviewRepository } from './reviews.js';
import type { CreativeReviewWriteOutput } from '@narrativeos/contracts/reviews';
import type { ContentRepository } from './content.js';
import type { ChangesCommitOutput } from '@narrativeos/contracts/changes';
import type { DecisionRecord } from '@narrativeos/contracts/decisions';
import type { Project, ProjectOpen, ProjectCreateOutput, ProjectCoverState, ProjectCoverWriteOutput } from '@narrativeos/contracts/projects';
import type { MediaWriteOutput, ImagePrepareOutput } from '@narrativeos/contracts/media';
import type { StudioWriteOutput } from '@narrativeos/contracts/studio';
import type { MediaRepository } from './media.js';
import type { StudioRepository } from './studio.js';
import type { GlobalWorkflowState } from '@narrativeos/contracts/production/workflows';
import type { ProductionRepository } from './production.js';
import type { ProductionWriteOutput } from '@narrativeos/contracts/production';
import type { AssetSemanticsWriteOutput } from '@narrativeos/contracts/library/semantics';
import type { LibraryRepository } from './library.js';
import type { AutoDLCreationRepository } from './autodl-creations.js';

export interface OperationRecord {
  clientId: string; action: string; scopeRef: string; key: string;
  fingerprint: string; result: RecycleWriteOutput | CraftApplyOutput | ExampleCreateOutput | StyleWriteOutput | ProjectCreateOutput | ProjectCoverWriteOutput | ChangesCommitOutput | MediaWriteOutput | ImagePrepareOutput | StudioWriteOutput | ProductionWriteOutput | AssetSemanticsWriteOutput | CreativeReviewWriteOutput;
}
export interface ProjectRepository {
  listScopes(input: { allowedProjectRefs: readonly string[] | null; includeDeleted?: boolean }): ProjectOpen[];
  list(input: { after?: string; limit: number; allowedProjectRefs: readonly string[] | null }): Project[];
  open(projectRef: string, branchRef?: string, includeDeleted?: boolean): ProjectOpen | undefined;
  create(value: ProjectOpen): void;
  openScope(scopeRef: string, includeDeleted?: boolean): ProjectOpen | undefined;
  deletion(projectRef: string): string | undefined;
  setDeleted(projectRef: string, deletedAt: string | null): void;
  readCover(projectRef: string): ProjectCoverState | undefined;
  saveCover(state: ProjectCoverState, expectedRevision: string): void;
}
export interface StoredDecision { record: DecisionRecord; fingerprint: string; providerIdentity: string; clientId: string }
export interface DecisionRepository {
  continuityPair(scopeRef: string, firstRef: string, secondRef: string): StoredDecision[];
  find(scopeRef: string, fingerprint: string, providerIdentity: string): StoredDecision | undefined;
  read(scopeRef: string, decisionRef: string): StoredDecision | undefined;
  save(value: StoredDecision): void;
}
export interface UnitOfWork {
  projects: ProjectRepository;
  recycle: { read(scopeRef: string): RecycleState | undefined; list(): RecycleState[]; save(state: RecycleState, expectedRevision: string): void };
  content: ContentRepository;
  media: MediaRepository;
  studio: StudioRepository;
  production: ProductionRepository;
  styles: { read(): StyleLibraryState | undefined; save(state: StyleLibraryState, expectedRevision: string): void };
  globalWorkflows: { read(): GlobalWorkflowState | undefined; save(state: GlobalWorkflowState, expectedRevision: string): void };
  library: LibraryRepository;
  reviews: CreativeReviewRepository;
  autodlCreations: AutoDLCreationRepository;
  decisions: DecisionRepository;
  operations: {
    find(input: Pick<OperationRecord, 'clientId' | 'action' | 'scopeRef' | 'key'>): OperationRecord | undefined;
    save(value: OperationRecord): void;
  };
  appendProjectCreated(value: ProjectOpen, clientId: string): void;
}
export interface Persistence {
  read: Pick<UnitOfWork, 'recycle' | 'projects' | 'decisions' | 'content' | 'media' | 'studio' | 'production' | 'globalWorkflows' | 'styles' | 'library' | 'reviews' | 'autodlCreations'>;
  transaction<T>(work: (tx: UnitOfWork) => T): T;
  close(): void;
}
