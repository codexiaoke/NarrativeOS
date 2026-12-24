import type { CraftRecord, LifeAsset } from '@narrativeos/contracts/craft';
export interface CraftCatalog {
  list(): CraftRecord[];
  readImage(asset: LifeAsset): Promise<Uint8Array>;
}
