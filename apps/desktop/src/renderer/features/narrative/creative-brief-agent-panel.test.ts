import { describe, expect, it } from 'vitest';

import { hasPendingResearchTasks } from './creative-setting-workbench-model';

describe('hasPendingResearchTasks', () => {
  it('keeps polling when one task needs attention but other tasks are still active', () => {
    expect(
      hasPendingResearchTasks([
        { status: 'needs_attention' },
        { status: 'queued' },
        { status: 'running' },
      ]),
    ).toBe(true);
  });

  it('stops polling only after every research task reaches a terminal state', () => {
    expect(hasPendingResearchTasks([{ status: 'needs_attention' }, { status: 'succeeded' }])).toBe(
      false,
    );
  });
});
