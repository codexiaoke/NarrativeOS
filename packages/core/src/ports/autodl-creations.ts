import type { AutoDLCreateRecord } from '@narrativeos/contracts/configuration/autodl';
export interface AutoDLCreationRepository {
  read(requestRef: string): AutoDLCreateRecord | undefined;
  find(clientId: string, idempotencyKey: string): AutoDLCreateRecord | undefined;
  list(): AutoDLCreateRecord[];
  save(record: AutoDLCreateRecord): void;
}
