import { describe, expect, it } from 'vitest';

import { DEEPSEEK_CREDENTIAL_REF } from './ai-provider';
import {
  createNarrativeStartScreenplayAgentRunRequest,
  screenplayAgentProposalSchema,
} from './screenplay-agent';

let sequence = 0;
function id(): string {
  sequence += 1;
  return `00000000-0000-4000-8000-${sequence.toString().padStart(12, '0')}`;
}

describe('screenplay agent contract', () => {
  it('accepts ordinary-language runs through a fixed provider contract', () => {
    const request = createNarrativeStartScreenplayAgentRunRequest(id(), {
      idempotencyKey: id(),
      instruction: '把第一场写得更紧张一些，但不要改变故事事实。',
      projectId: id(),
      provider: {
        baseUrl: 'https://api.deepseek.com',
        credentialRef: DEEPSEEK_CREDENTIAL_REF,
        dataOutboundApproved: true,
        modelId: 'deepseek-chat',
        providerId: 'deepseek',
      },
    });
    expect(request.operation).toBe('narrative.startScreenplayAgentRun');
  });

  it('rejects coverage that does not match script scene order', () => {
    const sceneContractId = id();
    expect(
      screenplayAgentProposalSchema.safeParse({
        coverage: {
          nextScope: null,
          sceneContractIds: [id()],
          status: 'complete',
        },
        rationale: '测试候选。',
        script: {
          actionBlocks: [],
          dialogueInteractions: [],
          dialogueLines: [],
          language: 'zh-CN',
          performanceBeats: [],
          scenes: [
            {
              entryText: '',
              exitText: '',
              heading: '内景·房间·夜',
              order: 0,
              productionNotes: '',
              sceneContractId,
              scriptSceneId: id(),
              summary: '测试场景。',
            },
          ],
          scriptBeats: [
            {
              beatContractId: id(),
              order: 0,
              realizationSummary: '测试节拍。',
              scriptBeatId: id(),
              scriptSceneId: id(),
            },
          ],
          title: '测试剧本',
        },
        summary: '测试候选。',
      }).success,
    ).toBe(false);
  });
});
