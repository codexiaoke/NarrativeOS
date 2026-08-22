import { describe, expect, it, vi } from 'vitest';

import { DuplicateQueryHandlerError, QueryBus, QueryHandlerNotFoundError } from './index';

describe('QueryBus', () => {
  it('dispatches a query to its named handler', async () => {
    const bus = new QueryBus();
    const handler = vi.fn().mockResolvedValue({ status: 'ready' });
    bus.register('system.getHealth', handler);

    await expect(bus.execute('system.getHealth', {})).resolves.toEqual({ status: 'ready' });
    expect(handler).toHaveBeenCalledWith({});
  });

  it('rejects duplicate registrations', () => {
    const bus = new QueryBus();
    bus.register('system.getHealth', () => undefined);

    expect(() => bus.register('system.getHealth', () => undefined)).toThrow(
      DuplicateQueryHandlerError,
    );
  });

  it('rejects unknown operations', async () => {
    const bus = new QueryBus();

    await expect(bus.execute('unknown', {})).rejects.toBeInstanceOf(QueryHandlerNotFoundError);
  });
});
