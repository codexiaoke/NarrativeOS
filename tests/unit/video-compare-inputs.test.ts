import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { compareVideoInputs } from '../../packages/core/src/domain/production/director.js';
import type { ProductionState } from '@narrativeos/contracts/production';

test('video comparison detects a changed shared prompt when every shot prompt is unchanged', () => {
  const shotPrompts = [{ slotId: 'first', shotRef: 'shot_1', shotVersion: 1, durationSeconds: 3,
    promptRef: 'local', promptVersion: 1 }];
  const plan = (planRef: string, promptRef: string) => ({ planRef, version: 1, shotRef: 'shot_1',
    shotVersion: 1, promptRef, promptVersion: 1, workflowRef: 'director', workflowVersion: 1,
    references: [], mediaReferences: [], shotPrompts, generationDuration: 9 });
  const leftJob = { planRef: 'left', planVersion: 1 };
  const rightJob = { planRef: 'right', planVersion: 1 };
  const data = { plans: [plan('left', 'shared-left'), plan('right', 'shared-right')],
    prompts: [
      { promptRef: 'shared-left', version: 1, positive: '左侧床头，右侧入户门' },
      { promptRef: 'shared-right', version: 1, positive: '右侧床头，左侧入户门' },
      { promptRef: 'local', version: 1, positive: '林澈抬头' },
    ], workflows: [{ workflowRef: 'director', version: 1, graphHash: 'same-graph' }],
  } as unknown as ProductionReadOutput;

  assert.deepEqual(compareVideoInputs(data as unknown as ProductionState, leftJob, rightJob).changes, ['提示词']);
});
