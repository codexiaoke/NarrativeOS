import type { ProductionState } from '@narrativeos/contracts/production';
import type { WorkflowGraph, WorkflowRecord, WorkflowCompatibility } from '@narrativeos/contracts/production';
import type { ReferenceMediaRecordSchema } from '@narrativeos/contracts/production';
import type { Static } from '@narrativeos/contracts/common';
export interface ProductionRepository {
  read(scopeRef: string): ProductionState | undefined;
  save(state: ProductionState, expectedRevision: string): void;
  pending(): { scopeRef: string; jobRef: string }[];
}
export interface VideoFiles {
  put(bytes: Buffer): Promise<{ sha256: string; mimeType: 'video/mp4' | 'video/webm'; sizeBytes: number }>;
  read(sha256: string): Promise<Buffer>;
}
export interface ReferenceMediaFiles {
  put(bytes: Buffer, declaredMimeType: Static<typeof ReferenceMediaRecordSchema>['mimeType']): Promise<{
    sha256: string; mimeType: Static<typeof ReferenceMediaRecordSchema>['mimeType']; sizeBytes: number }>;
  read(sha256: string): Promise<Buffer>;
}
export interface OutputArtifactFiles {
  put(bytes: Buffer, filename: string, expected?: { sha256: string; sizeBytes: number }): Promise<{ sha256: string; sizeBytes: number; mimeType: string }>;
  read(sha256: string): Promise<Buffer>;
}
export interface H3LatentInspection {
  format: 'narrativeos-h3-av-v1'; sha256: string; sizeBytes: number;
  video: { dtype: 'F32' | 'F16' | 'BF16'; shape: number[]; frameCount: number; frameRate: 24;
    durationSeconds: number; width: number; height: number };
  audio: { dtype: 'F32' | 'F16' | 'BF16'; shape: number[]; latentFrames: number; latentFrameRate: 40; durationSeconds: number };
}
export interface H3LatentFiles {
  inspect(input: { sha256: string; sizeBytes: number }): Promise<H3LatentInspection>;
  read(sha256: string): Promise<Buffer>;
}
export interface ComfyClient {
  queueEmpty?(input: { baseUrl: string }): Promise<boolean>;
  checkWorkflow?(input: { baseUrl: string; graph: WorkflowGraph }): Promise<WorkflowCompatibility>;
  submit(input: { baseUrl: string; jobRef: string; workflow: WorkflowRecord; graph: WorkflowGraph;
    prompt: string; globalPrompt?: string; negativePrompt?: string; generationDuration?: number;
    shotPrompts?: { slotId: string; prompt: string; negativePrompt?: string }[];
    references: { slotId: string; sha256: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }[];
    mediaReferences?: { slotId: string; sha256: string; kind: 'audio' | 'video'; mimeType: 'audio/wav' | 'audio/mpeg' | 'video/mp4' }[];
    latentReferences?: { slotId: string; sha256: string; sizeBytes: number }[];
    continuation?: { sourceEndSeconds: number; contextSeconds: number; newContentStartSeconds: number;
      newContentDurationSeconds: number; redrawStrength?: number };
    readLatentArtifact?(sha256: string): Promise<Buffer>;
    readReferenceMedia?(sha256: string): Promise<Buffer>;
    readImage(sha256: string): Promise<Buffer> }): Promise<{ promptId: string }>;
  inspect(input: { baseUrl: string; promptId: string; outputNodeId: string; outputPackNodeId?: string }): Promise<
    { status: 'running' } | { status: 'failed'; code: string } | { status: 'complete'; filename: string; subfolder: string; type: string; pack?: { filename: string; subfolder: string; type: string } }
  >;
  reconcile(input: { baseUrl: string; jobRef: string; outputNodeId: string }): Promise<{ promptId: string } | undefined>;
  cancel?(input: { baseUrl: string; promptId: string }): Promise<boolean>;
  collect(input: { baseUrl: string; filename: string; subfolder: string; type: string }): Promise<Buffer>;
}
