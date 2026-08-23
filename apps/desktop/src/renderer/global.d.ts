import type { ProjectSummary, SystemHealthResult } from '@narrativeos/contracts';

declare global {
  interface Window {
    readonly narrativeOS: {
      readonly projects: {
        create(input: {
          readonly idempotencyKey: string;
          readonly name: string;
        }): Promise<ProjectSummary>;
        list(): Promise<readonly ProjectSummary[]>;
        open(projectId: string): Promise<ProjectSummary>;
      };
      readonly system: {
        getHealth(): Promise<SystemHealthResult>;
      };
    };
  }
}

export {};
