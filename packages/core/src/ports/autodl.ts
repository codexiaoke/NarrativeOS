import type { AutoDLListOutput } from '@narrativeos/contracts/configuration/autodl';
export interface AutoDLClient {
  list(token: string, page: number): Promise<AutoDLListOutput>;
  status(token: string, instanceUuid: string): Promise<string>;
  power(token: string, instanceUuid: string, action: 'start' | 'stop'): Promise<void>;
}
