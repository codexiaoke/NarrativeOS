export type MediaGenerationErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class MediaGenerationError extends Error {
  public readonly retryable = false;

  public constructor(
    public readonly code: MediaGenerationErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'MediaGenerationError';
  }
}
