export type QueryHandler = (payload: unknown) => Promise<unknown> | unknown;

export class DuplicateQueryHandlerError extends Error {
  public constructor(operation: string) {
    super(`A query handler is already registered for "${operation}".`);
    this.name = 'DuplicateQueryHandlerError';
  }
}

export class QueryHandlerNotFoundError extends Error {
  public constructor(operation: string) {
    super(`No query handler is registered for "${operation}".`);
    this.name = 'QueryHandlerNotFoundError';
  }
}

export class QueryBus {
  readonly #handlers = new Map<string, QueryHandler>();

  public register(operation: string, handler: QueryHandler): void {
    if (this.#handlers.has(operation)) {
      throw new DuplicateQueryHandlerError(operation);
    }

    this.#handlers.set(operation, handler);
  }

  public async execute(operation: string, payload: unknown): Promise<unknown> {
    const handler = this.#handlers.get(operation);

    if (handler === undefined) {
      throw new QueryHandlerNotFoundError(operation);
    }

    return handler(payload);
  }
}
