import { describe, expect, it } from 'vitest';

import {
  dialogueInteractionDraftSchema,
  createNarrativeSaveStructuredScriptRequest,
  narrativeGetDialogueFlowRequestSchema,
  narrativeGetStructuredScriptRequestSchema,
  narrativeSaveStructuredScriptRequestSchema,
  structuredScriptDraftSchema,
  type StructuredScriptDraft,
} from './narrative-script';
import { PROTOCOL_VERSION } from './protocol';

const id = (suffix: number): string =>
  `20000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('Narrative structured script contracts', () => {
  it('builds a strict current-Protocol structured script request', () => {
    expect(
      createNarrativeSaveStructuredScriptRequest(id(1), {
        branchId: id(2),
        canonScopeId: id(3),
        expectedCurrentStructuredScriptVersionId: null,
        idempotencyKey: id(4),
        narrativeRealizationId: null,
        plotPlanVersionId: id(5),
        projectId: id(6),
        realityFrameId: id(7),
        reason: '保存结构化剧本。',
        script: minimalScript(),
        storyBaselineId: id(8),
      }),
    ).toMatchObject({
      operation: 'narrative.saveStructuredScriptVersion',
      protocolVersion: PROTOCOL_VERSION,
      payload: { script: { scenes: [{ sceneContractId: id(10) }] } },
    });
  });

  it('rejects duplicate identities, unknown fields and invalid language tags', () => {
    const script = minimalScript();
    expect(
      structuredScriptDraftSchema.safeParse({
        ...script,
        scenes: [script.scenes[0], script.scenes[0]],
      }).success,
    ).toBe(false);
    expect(structuredScriptDraftSchema.safeParse({ ...script, language: 'zh_cn' }).success).toBe(
      false,
    );
    expect(
      narrativeSaveStructuredScriptRequestSchema.safeParse({
        operation: 'narrative.saveStructuredScriptVersion',
        payload: {
          branchId: id(2),
          canonScopeId: id(3),
          expectedCurrentStructuredScriptVersionId: null,
          idempotencyKey: id(4),
          narrativeRealizationId: null,
          plotPlanVersionId: id(5),
          projectId: id(6),
          realityFrameId: id(7),
          reason: '保存结构化剧本。',
          script,
          sql: 'SELECT *',
          storyBaselineId: id(8),
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId: id(1),
      }).success,
    ).toBe(false);
  });

  it('does not allow an ambiguous current and historical query', () => {
    expect(
      narrativeGetStructuredScriptRequestSchema.safeParse({
        operation: 'narrative.getStructuredScript',
        payload: {
          narrativeRealizationId: id(1),
          projectId: id(2),
          structuredScriptVersionId: id(3),
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId: id(4),
      }).success,
    ).toBe(false);
  });

  it('normalizes legacy voice-over values without inventing on-screen intent', () => {
    const line = minimalScript().dialogueLines[0];
    expect(
      structuredScriptDraftSchema.parse({
        ...minimalScript(),
        dialogueLines: [
          {
            ...line,
            isVoiceOver: true,
            speechPresentationIntent: undefined,
          },
        ],
      }).dialogueLines[0],
    ).toMatchObject({ isVoiceOver: true, speechPresentationIntent: 'voice_over' });
    expect(
      structuredScriptDraftSchema.parse({
        ...minimalScript(),
        dialogueLines: [
          {
            ...line,
            speechPresentationIntent: undefined,
          },
        ],
      }).dialogueLines[0],
    ).toMatchObject({ isVoiceOver: false, speechPresentationIntent: 'unspecified' });
  });

  it('rejects contradictory presentation and invalid interruption timing', () => {
    const line = minimalScript().dialogueLines[0];
    expect(
      structuredScriptDraftSchema.safeParse({
        ...minimalScript(),
        dialogueLines: [{ ...line, speechPresentationIntent: 'voice_over' }],
      }).success,
    ).toBe(false);
    expect(
      dialogueInteractionDraftSchema.safeParse({
        anchorDialogueLineId: id(1),
        dialogueInteractionId: id(2),
        entrantDialogueLineId: id(3),
        interactionIntent: 'interruption',
        overlapIntent: { kind: 'qualitative', value: 'brief' },
        reason: '打断。',
        timingRelation: 'same_start',
      }).success,
    ).toBe(false);
  });

  it('requires an exact Script Release for DialogueFlow queries', () => {
    expect(
      narrativeGetDialogueFlowRequestSchema.safeParse({
        operation: 'narrative.getDialogueFlowSnapshot',
        payload: {
          projectId: id(1),
          scriptReleaseId: id(2),
          scriptSceneId: null,
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId: id(3),
      }).success,
    ).toBe(true);
    expect(
      narrativeGetDialogueFlowRequestSchema.safeParse({
        operation: 'narrative.getDialogueFlowSnapshot',
        payload: { projectId: id(1), scriptSceneId: null },
        protocolVersion: PROTOCOL_VERSION,
        requestId: id(3),
      }).success,
    ).toBe(false);
  });
});

function minimalScript(): StructuredScriptDraft {
  return {
    actionBlocks: [
      {
        order: 0,
        referencedStoryEventIds: [],
        scriptActionBlockId: id(12),
        scriptBeatId: id(11),
        text: '主角打开信封。',
      },
    ],
    dialogueLines: [
      {
        communicatedPropositionIds: [],
        continuationOfDialogueLineId: null,
        deliveryIntent: '压低声音。',
        dialogueLineId: id(13),
        emotionalIntent: '怀疑。',
        isVoiceOver: false,
        language: 'zh-CN',
        order: 1,
        referencedStoryEventIds: [],
        scriptBeatId: id(11),
        speakerCharacterId: id(14),
        speechPresentationIntent: 'unspecified',
        targetDurationMilliseconds: 1_500,
        text: '时间不对。',
      },
    ],
    dialogueInteractions: [],
    language: 'zh-CN',
    performanceBeats: [],
    scenes: [
      {
        entryText: '夜色压低。',
        exitText: '主角带走信件。',
        heading: '内景 旧档案室 夜',
        order: 0,
        productionNotes: '',
        sceneContractId: id(10),
        scriptSceneId: id(9),
        summary: '主角发现时间异常。',
      },
    ],
    scriptBeats: [
      {
        beatContractId: id(15),
        order: 0,
        realizationSummary: '检查信件并产生怀疑。',
        scriptBeatId: id(11),
        scriptSceneId: id(9),
      },
    ],
    title: '雾港信件',
  };
}
