import type { FilmSpec, FilmArtifact, FilmReadiness } from '@narrativeos/contracts/films';
export interface FilmRenderer {
  shutdown(): void;
  check(): Promise<FilmReadiness>;
  lookup(exportRef: string, fingerprint: string): Promise<FilmArtifact | undefined>;
  render(input: { exportRef: string; fingerprint: string; spec: FilmSpec;
    isCancelled(): boolean; onProgress(progress: number, stage: string): void }): Promise<FilmArtifact>;
  file(sha256: string, range?: { start: number; end: number }): Promise<{ sizeBytes: number; stream: AsyncIterable<Uint8Array> }>;
  fileSize(sha256: string): Promise<number>;
}
