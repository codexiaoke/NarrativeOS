import type { MediaState } from '@narrativeos/contracts/media';

export interface MediaRepository {
  read(scopeRef: string): MediaState | undefined;
  save(state: MediaState, expectedRevision: string): void;
}

export interface StoredImage {
  sha256: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  sizeBytes: number;
}
export interface MediaFiles {
  put(bytes: Buffer, declaredMimeType: StoredImage['mimeType']): Promise<StoredImage>;
  read(sha256: string): Promise<Buffer>;
}
