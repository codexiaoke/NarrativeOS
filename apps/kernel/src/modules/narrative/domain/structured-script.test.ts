import { describe, expect, it } from 'vitest';

import type { StructuredScriptDraft } from '@narrativeos/contracts';

import {
  blockingStructuredScriptReleaseDiagnostics,
  structuredScriptContentHash,
  validateContinuousDialogueDraft,
} from './structured-script';

const id = (suffix: number): string =>
  `28000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('Structured Script domain', () => {
  it('produces the same content hash for equivalent object key order', () => {
    expect(
      structuredScriptContentHash({
        coordinates: { branchId: 'branch', canonScopeId: 'canon' },
        title: '第一稿',
      }),
    ).toBe(
      structuredScriptContentHash({
        title: '第一稿',
        coordinates: { canonScopeId: 'canon', branchId: 'branch' },
      }),
    );
  });

  it('keeps authored array order in the content identity', () => {
    expect(structuredScriptContentHash({ elements: ['action', 'dialogue'] })).not.toBe(
      structuredScriptContentHash({ elements: ['dialogue', 'action'] }),
    );
  });

  it('validates interruption, continuation and shared PerformanceBeat order', () => {
    expect(() => validateContinuousDialogueDraft(continuousDialogue())).not.toThrow();
  });

  it('rejects continuation branches and invalid cross-line ordering', () => {
    const script = continuousDialogue();
    expect(() =>
      validateContinuousDialogueDraft({
        ...script,
        dialogueLines: [
          ...script.dialogueLines,
          {
            ...script.dialogueLines[2]!,
            dialogueLineId: id(33),
            order: 5,
            text: '另一条分支。',
          },
        ],
      }),
    ).toThrow('cannot branch');
    expect(() =>
      validateContinuousDialogueDraft({
        ...script,
        dialogueLines: script.dialogueLines.map((line) =>
          line.dialogueLineId === id(31) ? { ...line, continuationOfDialogueLineId: id(32) } : line,
        ),
      }),
    ).toThrow('earlier line');
  });

  it('rejects duplicate interaction endpoints and cross-Beat Action references', () => {
    const script = continuousDialogue();
    expect(() =>
      validateContinuousDialogueDraft({
        ...script,
        dialogueInteractions: [
          ...script.dialogueInteractions,
          { ...script.dialogueInteractions[0]!, dialogueInteractionId: id(42) },
        ],
      }),
    ).toThrow('endpoints must be unique');
    expect(() =>
      validateContinuousDialogueDraft({
        ...script,
        performanceBeats: [{ ...script.performanceBeats[0]!, actionBlockId: id(99) }],
      }),
    ).toThrow('same Script Beat');
  });

  it('keeps informational diagnostics advisory while blocking release warnings', () => {
    const analysis = {
      diagnostics: [
        {
          code: 'SCRIPT_REACTION_WITHOUT_ACTION' as const,
          message: 'Reaction beat has no same-Beat Action reference.',
          ownerId: id(61),
          ownerKind: 'performance_beat' as const,
          severity: 'info' as const,
        },
        {
          code: 'SCRIPT_BEAT_WITHOUT_ELEMENTS' as const,
          message: 'Script Beat has no Action Block or Dialogue Line.',
          ownerId: id(20),
          ownerKind: 'script_beat' as const,
          severity: 'warning' as const,
        },
      ],
      plotPlanVersionId: id(70),
      projectId: id(71),
      structuredScriptVersionId: id(72),
    };

    expect(blockingStructuredScriptReleaseDiagnostics(analysis)).toEqual([analysis.diagnostics[1]]);
  });
});

function continuousDialogue(): StructuredScriptDraft {
  const line = (
    dialogueLineId: string,
    speakerCharacterId: string,
    order: number,
    text: string,
    continuationOfDialogueLineId: string | null,
  ): StructuredScriptDraft['dialogueLines'][number] => ({
    communicatedPropositionIds: [],
    continuationOfDialogueLineId,
    deliveryIntent: '自然。',
    dialogueLineId,
    emotionalIntent: '克制。',
    isVoiceOver: false,
    language: 'zh-CN',
    order,
    referencedStoryEventIds: [],
    scriptBeatId: id(20),
    speakerCharacterId,
    speechPresentationIntent: 'unspecified',
    targetDurationMilliseconds: null,
    text,
  });
  return {
    actionBlocks: [
      {
        order: 0,
        referencedStoryEventIds: [],
        scriptActionBlockId: id(21),
        scriptBeatId: id(20),
        text: '甲抬头。',
      },
    ],
    dialogueInteractions: [
      {
        anchorDialogueLineId: id(31),
        dialogueInteractionId: id(41),
        entrantDialogueLineId: id(32),
        interactionIntent: 'interruption',
        overlapIntent: { kind: 'qualitative', value: 'brief' },
        reason: '乙打断甲。',
        timingRelation: 'overlap',
      },
    ],
    dialogueLines: [
      line(id(31), id(51), 1, '我只是想说——', null),
      line(id(32), id(52), 2, '你已经说得够多了。', null),
      line(id(33), id(51), 4, '——这不是我的决定。', id(31)),
    ],
    language: 'zh-CN',
    performanceBeats: [
      {
        actionBlockId: id(21),
        audibility: 'inaudible',
        characterIds: [id(51)],
        durationIntent: { kind: 'qualitative', value: 'short' },
        kind: 'reaction',
        note: '甲停住。',
        order: 3,
        scriptBeatId: id(20),
        scriptPerformanceBeatId: id(61),
      },
    ],
    scenes: [
      {
        entryText: '',
        exitText: '',
        heading: '内景 房间 日',
        order: 0,
        productionNotes: '',
        sceneContractId: id(11),
        scriptSceneId: id(10),
        summary: '争执。',
      },
    ],
    scriptBeats: [
      {
        beatContractId: id(12),
        order: 0,
        realizationSummary: '甲被乙打断。',
        scriptBeatId: id(20),
        scriptSceneId: id(10),
      },
    ],
    title: '连续对白测试',
  };
}
