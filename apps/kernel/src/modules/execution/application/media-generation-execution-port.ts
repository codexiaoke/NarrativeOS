import {
  type MediaGenerationExecutionInput,
  type MediaGenerationExecutionOutput,
} from '@narrativeos/contracts';

export interface MediaGenerationExecutionPort {
  execute(input: MediaGenerationExecutionInput): Promise<MediaGenerationExecutionOutput>;
}
