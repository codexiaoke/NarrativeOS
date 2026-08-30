import { describe, expect, it } from 'vitest';

import {
  createProductionListSceneShotAgentWorkspacesRequest,
  createProductionStartSceneShotAgentRunRequest,
  sceneShotAgentProposalSchema,
} from './shot-agent';
import { kernelRequestSchema } from './kernel-protocol';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

describe('Scene Shot Agent contracts', () => {
  it('accepts an ordinary creator request without protocol language', () => {
    const instruction = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
    const request = createProductionStartSceneShotAgentRunRequest(id(1), {
      idempotencyKey: id(2),
      instruction,
      projectId: id(3),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: id(4),
    });

    expect(kernelRequestSchema.parse(request)).toEqual(request);
    expect(instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
  });

  it('defines a bounded project query for recoverable shot activity', () => {
    const request = createProductionListSceneShotAgentWorkspacesRequest(id(5), {
      limit: 50,
      projectId: id(3),
    });
    expect(request.operation).toBe('production.listSceneShotAgentWorkspaces');
    expect(kernelRequestSchema.parse(request)).toEqual(request);
  });

  it('rejects free-form model rationale and protocol fields', () => {
    expect(() =>
      sceneShotAgentProposalSchema.parse({
        openQuestions: [],
        rationale: 'hidden chain of thought',
        sequence: [],
        shots: [],
        summary: '镜头候选',
      }),
    ).toThrow();
  });
});
