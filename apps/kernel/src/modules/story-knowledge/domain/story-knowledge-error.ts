export type StoryKnowledgeErrorCode =
  'CONFLICT' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class StoryKnowledgeError extends Error {
  public constructor(
    public readonly code: StoryKnowledgeErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'StoryKnowledgeError';
  }
}
