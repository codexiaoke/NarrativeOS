import type { VideoApiSelection } from '@narrativeos/contracts/production/video-api';

export interface VideoApiClient {
  submit(input: { selection: VideoApiSelection; prompt: string; durationSeconds: number; references: { sha256: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }[]; readImage(sha256: string): Promise<Buffer> }): Promise<{ taskId: string }>;
  inspect(taskId: string): Promise<{ status: 'running' } | { status: 'failed'; code: string } | { status: 'complete'; videoUrl: string }>;
  collect(videoUrl: string): Promise<Buffer>;
}
export interface VideoApiAccess {
  client: VideoApiClient;
  settings(): Promise<{ configured: boolean; enabled: boolean; maxConcurrent: number }>;
}
