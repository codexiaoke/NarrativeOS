import { describe, expect, it, vi } from 'vitest';

import { CommandBus, CommandHandlerNotFoundError, DuplicateCommandHandlerError } from './index';

describe('CommandBus', () => {
  it('dispatches a command to its named handler', async () => {
    const bus = new CommandBus();
    const handler = vi.fn().mockResolvedValue({ projectId: 'project-id' });
    bus.register('project.create', handler);

    await expect(bus.execute('project.create', { name: 'Pilot' })).resolves.toEqual({
      projectId: 'project-id',
    });
    expect(handler).toHaveBeenCalledWith({ name: 'Pilot' });
  });

  it('rejects duplicate registrations', () => {
    const bus = new CommandBus();
    bus.register('project.create', () => undefined);

    expect(() => bus.register('project.create', () => undefined)).toThrow(
      DuplicateCommandHandlerError,
    );
  });

  it('rejects unknown operations', async () => {
    const bus = new CommandBus();

    await expect(bus.execute('unknown', {})).rejects.toBeInstanceOf(CommandHandlerNotFoundError);
  });
});
