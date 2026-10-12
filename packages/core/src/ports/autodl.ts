import type { AutoDLListOutput, AutoDLInstanceDetails, AutoDLCreateInput } from '@narrativeos/contracts/configuration/autodl';
export interface AutoDLClient {
  list(token: string, page: number): Promise<AutoDLListOutput>;
  status(token: string, instanceUuid: string): Promise<string>;
  power(token: string, instanceUuid: string, action: 'start' | 'stop'): Promise<void>;
  details?(token: string, instanceUuid: string): Promise<AutoDLInstanceDetails>;
  create?(token: string, input: Pick<AutoDLCreateInput, 'gpuSpec' | 'gpuAmount' | 'expandSystemDiskGb' | 'dataCenters'> & { applicationUuid: string; applicationVersion: string; providerName: string }): Promise<string>;
}
