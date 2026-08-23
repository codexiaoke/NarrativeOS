export type CommandHandler = (payload: unknown) => Promise<unknown> | unknown;

export class DuplicateCommandHandlerError extends Error {
  public constructor(operation: string) {
    super(`A command handler is already registered for "${operation}".`);
    this.name = 'DuplicateCommandHandlerError';
  }
}

export class CommandHandlerNotFoundError extends Error {
  public constructor(operation: string) {
    super(`No command handler is registered for "${operation}".`);
    this.name = 'CommandHandlerNotFoundError';
  }
}

export class CommandBus {
  readonly #handlers = new Map<string, CommandHandler>();

  public register(operation: string, handler: CommandHandler): void {
    if (this.#handlers.has(operation)) {
      throw new DuplicateCommandHandlerError(operation);
    }

    this.#handlers.set(operation, handler);
  }

  public async execute(operation: string, payload: unknown): Promise<unknown> {
    const handler = this.#handlers.get(operation);

    if (handler === undefined) {
      throw new CommandHandlerNotFoundError(operation);
    }

    return handler(payload);
  }
}
