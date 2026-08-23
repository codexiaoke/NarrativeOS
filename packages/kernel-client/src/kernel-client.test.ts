import {
  PROTOCOL_VERSION,
  createProjectListRequest,
  createSystemHealthRequest,
  type SystemHealthResponse,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { KernelClient, type KernelTransport } from './index';

const requestId = '1e41fc26-39bd-4ad5-a565-77130be8c0aa';

class FakeKernelTransport implements KernelTransport {
  readonly sent: unknown[] = [];
  #exitListeners = new Set<() => void>();
  #messageListeners = new Set<(message: unknown) => void>();

  public emitExit(): void {
    for (const listener of this.#exitListeners) {
      listener();
    }
  }

  public emitMessage(message: unknown): void {
    for (const listener of this.#messageListeners) {
      listener(message);
    }
  }

  public onExit(listener: () => void): () => void {
    this.#exitListeners.add(listener);
    return () => this.#exitListeners.delete(listener);
  }

  public onMessage(listener: (message: unknown) => void): () => void {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }

  public postMessage(message: unknown): void {
    this.sent.push(message);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('KernelClient', () => {
  it('correlates a valid response by request ID', async () => {
    const transport = new FakeKernelTransport();
    const client = new KernelClient(transport);
    const response: SystemHealthResponse = {
      ok: true,
      operation: 'system.getHealth',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        service: 'production-kernel',
        startedAt: '2026-08-23T10:00:00.000Z',
        status: 'ready',
      },
    };

    const pending = client.request(createSystemHealthRequest(requestId));
    transport.emitMessage(response);

    await expect(pending).resolves.toEqual(response);
    expect(transport.sent).toEqual([createSystemHealthRequest(requestId)]);
    client.close();
  });

  it('correlates a second typed operation through the same transport', async () => {
    const transport = new FakeKernelTransport();
    const client = new KernelClient(transport);
    const request = createProjectListRequest(requestId, 20);
    const pending = client.request(request);
    const response = {
      ok: true,
      operation: 'project.list' as const,
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result: { items: [] },
    };

    transport.emitMessage(response);

    await expect(pending).resolves.toEqual(response);
    expect(transport.sent).toEqual([request]);
    client.close();
  });

  it('does not resolve a request with a different operation', async () => {
    const transport = new FakeKernelTransport();
    const client = new KernelClient(transport);
    const pending = client.request(createSystemHealthRequest(requestId));

    transport.emitMessage({
      ok: true,
      operation: 'project.list',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result: { items: [] },
    });
    const response: SystemHealthResponse = {
      ok: true,
      operation: 'system.getHealth',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        service: 'production-kernel',
        startedAt: '2026-08-23T10:00:00.000Z',
        status: 'ready',
      },
    };
    transport.emitMessage(response);

    await expect(pending).resolves.toEqual(response);
    client.close();
  });

  it('times out and removes an unanswered request', async () => {
    vi.useFakeTimers();
    const transport = new FakeKernelTransport();
    const client = new KernelClient(transport, 100);
    const pending = client.request(createSystemHealthRequest(requestId));

    const expectation = expect(pending).rejects.toMatchObject({
      code: 'KERNEL_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(100);
    await expectation;
    client.close();
  });

  it('rejects pending work when the Kernel exits', async () => {
    const transport = new FakeKernelTransport();
    const client = new KernelClient(transport);
    const pending = client.request(createSystemHealthRequest(requestId));

    transport.emitExit();

    await expect(pending).rejects.toMatchObject({
      code: 'KERNEL_UNAVAILABLE',
    });
  });

  it('ignores malformed messages until the request times out', async () => {
    vi.useFakeTimers();
    const transport = new FakeKernelTransport();
    const client = new KernelClient(transport, 100);
    const pending = client.request(createSystemHealthRequest(requestId));

    transport.emitMessage({ requestId, result: { status: 'compromised' } });

    const expectation = expect(pending).rejects.toMatchObject({
      code: 'KERNEL_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(100);
    await expectation;
    client.close();
  });
});
