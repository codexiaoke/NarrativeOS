import type { DeliveryBriefRelease, ScriptRelease } from '@narrativeos/contracts';

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export interface DeliveryBriefReader {
  get(input: {
    readonly deliveryBriefReleaseId: string | null;
    readonly projectId: string;
  }): Promise<{
    readonly currentReleaseId: string | null;
    readonly items: readonly DeliveryBriefRelease[];
  }>;
}

export interface ScriptReleaseReader {
  get(input: { readonly projectId: string; readonly scriptReleaseId: string | null }): Promise<{
    readonly currentReleaseId: string | null;
    readonly items: readonly ScriptRelease[];
  }>;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}
