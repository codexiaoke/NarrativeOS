import { describe, expect, it } from 'vitest';
import { completedWorkflowPrefix } from './workflow-resume';

describe('workflow replay prerequisites', () => {
  it('rechecks saved downstream work after inserting a source correction', () => {
    const completed = ['project', 'source', 'production', 'readback'];
    expect(
      completedWorkflowPrefix(
        ['project', 'source', 'source-correction', 'production', 'readback'],
        completed,
      ),
    ).toEqual(['project', 'source']);
    expect(completed).toEqual(['project', 'source', 'production', 'readback']);
  });

  it('preserves an ordinary partial or fully completed replay in phase order', () => {
    const phases = ['project', 'source', 'production'];
    expect(completedWorkflowPrefix(phases, ['source', 'project'])).toEqual(['project', 'source']);
    expect(completedWorkflowPrefix(phases, phases)).toEqual(phases);
    expect(completedWorkflowPrefix(phases, [])).toEqual([]);
  });
});
