import type { Project, ProjectOpen, ProjectCreateOutput } from '@narrativeos/contracts/projects';

export interface OperationRecord {
  clientId: string; action: string; scopeRef: string; key: string;
  fingerprint: string; result: ProjectCreateOutput;
}
export interface ProjectRepository {
  list(input: { after?: string; limit: number; allowedProjectRefs: readonly string[] | null }): Project[];
  open(projectRef: string, branchRef?: string): ProjectOpen | undefined;
  create(value: ProjectOpen): void;
}
export interface UnitOfWork {
  projects: ProjectRepository;
  operations: {
    find(input: Pick<OperationRecord, 'clientId' | 'action' | 'scopeRef' | 'key'>): OperationRecord | undefined;
    save(value: OperationRecord): void;
  };
  appendProjectCreated(value: ProjectOpen, clientId: string): void;
}
export interface Persistence {
  read: Pick<UnitOfWork, 'projects'>;
  transaction<T>(work: (tx: UnitOfWork) => T): T;
  close(): void;
}
