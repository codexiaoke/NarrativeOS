import { describe, expect, it } from 'vitest';

import {
  createProductionStartSceneDirectingAgentRunRequest,
  createProductionListSceneDirectingAgentWorkspacesRequest,
  productionStartSceneDirectingAgentRunRequestSchema,
  sceneDirectingAgentProjectWorkspaceSchema,
  sceneDirectingAgentProposalSchema,
} from './directing-agent';
import { kernelRequestSchema } from './kernel-protocol';
import { PROTOCOL_VERSION } from './protocol';

const id = (suffix: number): string =>
  `3a000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('Scene directing agent contracts', () => {
  it('builds a strict project-scoped run command', () => {
    const request = createProductionStartSceneDirectingAgentRunRequest(id(1), {
      idempotencyKey: id(2),
      instruction: '第一场拍得克制一点，先别解释海上的船影。',
      projectId: id(3),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: id(4),
    });

    expect(request.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(request.operation).toBe('production.startSceneDirectingAgentRun');
    expect(kernelRequestSchema.parse(request)).toEqual(request);
    expect(() =>
      productionStartSceneDirectingAgentRunRequestSchema.parse({
        ...request,
        payload: { ...request.payload, candidateId: id(5) },
      }),
    ).toThrow();
  });

  it('accepts a resolved proposal without formal plan identities or rationale', () => {
    const proposal = sceneDirectingAgentProposalSchema.parse(proposalFixture());

    expect(proposal.summary).toBe('把真相藏在人物的停顿和空间距离里。');
    expect(proposal.profile).toBeNull();
    expect(proposal).not.toHaveProperty('rationale');
    expect(proposal.analysis).not.toHaveProperty('sceneDramaticAnalysisId');
    expect(proposal.staging).not.toHaveProperty('stagingPlanId');
    expect(proposal.coverage).not.toHaveProperty('coveragePlanId');
  });

  it('defines a bounded project workspace query for persisted scene activity', () => {
    const request = createProductionListSceneDirectingAgentWorkspacesRequest(id(20), {
      limit: 50,
      projectId: id(3),
    });

    expect(request.operation).toBe('production.listSceneDirectingAgentWorkspaces');
    expect(kernelRequestSchema.parse(request)).toEqual(request);
    expect(
      sceneDirectingAgentProjectWorkspaceSchema.parse({
        items: [],
        projectId: id(3),
        truncated: false,
      }),
    ).toMatchObject({ items: [], truncated: false });
  });

  it('rejects free-form model and workflow fields', () => {
    expect(() =>
      sceneDirectingAgentProposalSchema.parse({
        ...proposalFixture(),
        modelReasoning: '不应进入候选。',
      }),
    ).toThrow();
  });
});

function proposalFixture() {
  return {
    analysis: {
      audienceInformation: [],
      beatAnalyses: [
        {
          audienceIntent: 'hide' as const,
          conflict: '顾鸣想确认线索，沈叔想让调查停下。',
          objective: '让顾鸣确认档案被人动过。',
          performanceActions: ['顾鸣先观察沈叔的反应，再翻开档案。'],
          scriptBeatId: id(10),
          strategy: '先用静默和眼神建立压力，再让证据进入画面。',
          subtext: '两个人都知道旧事故不只是一次意外。',
          turningPoint: '顾鸣发现档案上有重复墨写。',
        },
      ],
      conflict: '追查真相与维持沉默正面冲突。',
      exitState: '顾鸣决定继续查，沈叔第一次显露害怕。',
      mustPreserve: ['档案上的重复墨写必须在沈叔承认之前被看见。'],
      objective: '让证据逼近，同时保留幽灵船的未知。',
      pointOfViewCharacterIds: [id(11)],
      prohibitedEarlyDisclosurePropositionIds: [],
      requiredDialogueLineIds: [id(12)],
      valueShift: { from: '试探', to: '确认有人隐瞒' },
    },
    approach: '镜头贴近顾鸣的观察，避免解释性闪回，用海风和纸页声维持压力。',
    coverage: {
      coverageUnits: [
        {
          alternativeStrategy: '空间不足时改为顾鸣肩后中景。',
          continuityProtections: ['axis', 'eyeline'] as const,
          coverageType: 'master' as const,
          coverageUnitId: id(20),
          coveredActionBlockIds: [id(13)],
          coveredDialogueLineIds: [id(12)],
          coveredScriptBeatIds: [id(10)],
          performanceActions: ['保留翻页前的停顿。'],
          purpose: '保护证据出现、沈叔反应和顾鸣确认三个连续动作。',
          required: true,
        },
      ],
      editorialRiskNotes: ['不能在沈叔反应前切到档案特写。'],
    },
    openQuestions: ['沈叔第一次回避时是否需要一个更明显的手部动作？'],
    profile: null,
    staging: {
      movements: [
        {
          description: '顾鸣从旧窗边走到档案桌，沈叔留在门边。',
          fromAnchorId: id(30),
          interactionEntityId: id(14),
          movementId: id(31),
          order: 0,
          scriptActionBlockId: id(13),
          scriptBeatId: id(10),
          storyEntityId: id(11),
          toAnchorId: id(32),
        },
      ],
      participants: [
        {
          entryAnchorId: id(30),
          exitAnchorId: id(32),
          finalFacing: 'camera_left' as const,
          initialEyelineTargetEntityId: id(14),
          initialFacing: 'scene_front' as const,
          storyEntityId: id(11),
        },
      ],
      spatialAnchors: [
        {
          anchorKind: 'zone' as const,
          label: '旧窗边',
          spatialAnchorId: id(30),
          storyEntityId: null,
        },
        {
          anchorKind: 'prop_position' as const,
          label: '档案桌',
          spatialAnchorId: id(32),
          storyEntityId: id(14),
        },
      ],
      spatialAxis: '旧窗到档案桌建立主轴，沈叔始终停在轴线外侧。',
    },
    summary: '把真相藏在人物的停顿和空间距离里。',
  };
}
