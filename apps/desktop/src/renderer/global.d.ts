import type {
  ProjectCreateRequest,
  ProjectDetails,
  ProjectSummary,
  SystemHealthResult,
} from '@narrativeos/contracts';

declare global {
  interface Window {
    readonly narrativeOS: {
      readonly projects: {
        create(input: ProjectCreateRequest['payload']): Promise<ProjectDetails>;
        list(): Promise<readonly ProjectSummary[]>;
        open(projectId: string): Promise<ProjectDetails>;
      };
      readonly system: {
        getHealth(): Promise<SystemHealthResult>;
      };
    };
  }
}

export {};
