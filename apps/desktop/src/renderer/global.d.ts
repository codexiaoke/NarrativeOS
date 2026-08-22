import type { SystemHealthResult } from '@narrativeos/contracts';

declare global {
  interface Window {
    readonly narrativeOS: {
      readonly system: {
        getHealth(): Promise<SystemHealthResult>;
      };
    };
  }
}

export {};
