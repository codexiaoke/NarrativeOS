import type { RecycleBody } from '@narrativeos/contracts/recycle';
export interface RecycleFiles { verify(body: RecycleBody): Promise<void> }
