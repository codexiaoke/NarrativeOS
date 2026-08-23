import {
  internalKernelRequestSchema,
  internalKernelResponseSchema,
  type InternalKernelRequest,
  type InternalKernelResponse,
} from '@narrativeos/contracts/internal';

export interface KernelTransport {
  onExit(listener: () => void): () => void;
  onMessage(listener: (message: unknown) => void): () => void;
  postMessage(message: unknown): void;
}

export type KernelClientErrorCode = 'DUPLICATE_REQUEST' | 'KERNEL_TIMEOUT' | 'KERNEL_UNAVAILABLE';

export class KernelClientError extends Error {
  public constructor(
    public readonly code: KernelClientErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'KernelClientError';
  }
}

interface PendingRequest {
  readonly operation: InternalKernelRequest['operation'];
  readonly reject: (error: KernelClientError) => void;
  readonly resolve: (response: InternalKernelResponse) => void;
  readonly timeout: ReturnType<typeof setTimeout>;
}

export class KernelClient {
  readonly #pendingRequests = new Map<string, PendingRequest>();
  readonly #removeExitListener: () => void;
  readonly #removeMessageListener: () => void;
  #closed = false;

  public constructor(
    private readonly transport: KernelTransport,
    private readonly timeoutMilliseconds = 5_000,
  ) {
    this.#removeMessageListener = transport.onMessage((message) => {
      this.#handleMessage(message);
    });
    this.#removeExitListener = transport.onExit(() => {
      this.#closeWithError(
        new KernelClientError('KERNEL_UNAVAILABLE', 'Production Kernel is unavailable.'),
      );
    });
  }

  public request(
    request: InternalKernelRequest,
    options: { readonly timeoutMilliseconds?: number } = {},
  ): Promise<InternalKernelResponse> {
    const validatedRequest = internalKernelRequestSchema.parse(request);

    if (this.#closed) {
      return Promise.reject(
        new KernelClientError('KERNEL_UNAVAILABLE', 'Production Kernel is unavailable.'),
      );
    }

    if (this.#pendingRequests.has(validatedRequest.requestId)) {
      return Promise.reject(
        new KernelClientError('DUPLICATE_REQUEST', 'A request with this ID is already pending.'),
      );
    }

    return new Promise<InternalKernelResponse>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pendingRequests.delete(validatedRequest.requestId);
        reject(new KernelClientError('KERNEL_TIMEOUT', 'Production Kernel did not respond.'));
      }, options.timeoutMilliseconds ?? this.timeoutMilliseconds);

      this.#pendingRequests.set(validatedRequest.requestId, {
        operation: validatedRequest.operation,
        reject,
        resolve,
        timeout,
      });

      try {
        this.transport.postMessage(validatedRequest);
      } catch {
        clearTimeout(timeout);
        this.#pendingRequests.delete(validatedRequest.requestId);
        reject(new KernelClientError('KERNEL_UNAVAILABLE', 'Production Kernel is unavailable.'));
      }
    });
  }

  public close(): void {
    this.#closeWithError(
      new KernelClientError('KERNEL_UNAVAILABLE', 'Production Kernel client was closed.'),
    );
  }

  #handleMessage(message: unknown): void {
    const parsed = internalKernelResponseSchema.safeParse(message);

    if (!parsed.success) {
      return;
    }

    const pendingRequest = this.#pendingRequests.get(parsed.data.requestId);

    if (pendingRequest === undefined || pendingRequest.operation !== parsed.data.operation) {
      return;
    }

    clearTimeout(pendingRequest.timeout);
    this.#pendingRequests.delete(parsed.data.requestId);
    pendingRequest.resolve(parsed.data);
  }

  #closeWithError(error: KernelClientError): void {
    if (this.#closed) {
      return;
    }

    this.#closed = true;
    this.#removeMessageListener();
    this.#removeExitListener();

    for (const pendingRequest of this.#pendingRequests.values()) {
      clearTimeout(pendingRequest.timeout);
      pendingRequest.reject(error);
    }

    this.#pendingRequests.clear();
  }
}
