import type { StyleRecord } from '@narrativeos/contracts/styles';
export interface StyleCatalog {
  list(): StyleRecord[];
  readCover(style: StyleRecord): Promise<Uint8Array>;
}
