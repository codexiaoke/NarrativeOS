import { describe, expect, it } from 'vitest';

import {
  sceneDirectingRequiredCoverageIssues,
  sceneDirectingSemanticOutputSchema,
} from './scene-directing-output-semantic';

describe('required director coverage', () => {
  const output = {
    analysis: { beatAnalyses: [{ beatIndex: 2 }], requiredDialogueLineIndices: [3] },
    staging: {
      movements: [{ actionBlockIndex: 6 }, { actionBlockIndex: null }, { actionBlockIndex: 6 }],
    },
    coverage: {
      coverageUnits: [
        {
          required: true,
          scriptBeatIndices: [2],
          dialogueLineIndices: [3],
          actionBlockIndices: [6],
        },
      ],
    },
  };
  it('accepts covered beats, dialogue and actions without requiring null actions', () => {
    expect(sceneDirectingRequiredCoverageIssues(output)).toEqual([]);
  });
  it('reports exact missing source indices and does not count optional coverage', () => {
    const result = sceneDirectingRequiredCoverageIssues({
      ...output,
      coverage: {
        coverageUnits: [
          { ...output.coverage.coverageUnits[0], required: false },
          {
            required: true,
            scriptBeatIndices: [],
            dialogueLineIndices: [],
            actionBlockIndices: [5],
          },
        ],
      },
    });
    expect(result).toHaveLength(3);
    expect(result.map((issue) => issue.message)).toEqual([
      expect.stringContaining('scriptBeatIndices: [2]'),
      expect.stringContaining('dialogueLineIndices: [3]'),
      expect.stringContaining('actionBlockIndices: [6]'),
    ]);
  });
  it('blocks the submitted full candidate before adoption when a staged action is uncovered', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      analysis: { ...value.analysis, ...output.analysis },
      staging: {
        ...value.staging,
        movements: value.staging.movements.map((movement) => ({
          ...movement,
          actionBlockIndex: 7,
        })),
      },
      coverage: output.coverage,
    });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['coverage', 'coverageUnits'],
            message: expect.stringContaining('actionBlockIndices: [7]'),
          }),
        ]),
      );
  });
});

describe('scene directing semantic output', () => {
  it('accepts a continuous movement chain', () => {
    expect(sceneDirectingSemanticOutputSchema.safeParse(candidate('workbench')).success).toBe(true);
  });

  it('rejects a participant endpoint that contradicts the movement chain', () => {
    const result = sceneDirectingSemanticOutputSchema.safeParse(candidate('door'));

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'The last movement must end at the participant exit anchor.',
            path: ['staging', 'participants', 0, 'exitAnchorKey'],
          }),
        ]),
      );
    }
  });

  it('accepts a single-character profile whose analysis uses the same POV entity', () => {
    expect(sceneDirectingSemanticOutputSchema.safeParse(candidate('workbench')).success).toBe(true);
  });

  it('rejects multiple profile POV entities for a single-character profile', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      profile: { ...value.profile, pointOfViewEntityIndices: [0, 1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Single-character POV requires exactly one profile POV entity.',
            path: ['profile', 'pointOfViewEntityIndices'],
          }),
        ]),
      );
    }
  });

  it('rejects analysis POV entities that contradict a single-character profile', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      analysis: { pointOfViewEntityIndices: [0, 1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message:
              'Single-character profile requires analysis to use the same exactly-one POV entity.',
            path: ['analysis', 'pointOfViewEntityIndices'],
          }),
        ]),
      );
    }
  });

  it('rejects a different analysis POV entity from the single-character profile', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      analysis: { pointOfViewEntityIndices: [1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toEqual(
        expect.objectContaining({ path: ['analysis', 'pointOfViewEntityIndices'] }),
      );
    }
  });

  it('rejects revision-process language in final directing fields', () => {
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...candidate('workbench'),
      summary: '保留上一版结构，重生成完整候选供审阅。',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message:
              'Final directing content must not mention candidate-generation or revision process.',
            path: ['summary'],
          }),
        ]),
      );
    }
  });

  it('rejects whole-film wording in a scene-level approach', () => {
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...candidate('workbench'),
      approach: '全片按林夏单人物视点推进。',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Scene-level summary and approach must describe the current scene, not 全片.',
            path: ['approach'],
          }),
        ]),
      );
    }
  });

  it('rejects malformed wording anywhere in final directing content', () => {
    const value = candidate('workbench');
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...value,
      analysis: {
        ...value.analysis,
        exitState: '林夏只转头转向望向灯塔。',
      },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Final directing content contains malformed or non-executable wording.',
            path: ['analysis', 'exitState'],
          }),
        ]),
      );
    }
  });

  it('rejects audio described as visually readable', () => {
    const result = sceneDirectingSemanticOutputSchema.safeParse({
      ...candidate('workbench'),
      coverage: {
        coverageUnits: [{ purpose: '把碎片声音本体直接拍清可读。' }],
      },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Audio must be described as audible, not visually readable.',
            path: ['coverage', 'coverageUnits', 0, 'purpose'],
          }),
        ]),
      );
    }
  });
});

function candidate(exitAnchorKey: string) {
  return {
    analysis: { pointOfViewEntityIndices: [0] },
    approach: '用工作台轴线保护对话与动作连续。',
    profile: { narrativePov: 'single_character', pointOfViewEntityIndices: [0] },
    staging: {
      movements: [
        {
          fromAnchorKey: 'door',
          order: 0,
          storyEntityIndex: 0,
          toAnchorKey: 'workbench',
        },
      ],
      participants: [{ entryAnchorKey: 'door', exitAnchorKey, storyEntityIndex: 0 }],
      spatialAnchors: [{ anchorKey: 'door' }, { anchorKey: 'workbench' }],
    },
    summary: '人物先核实信号来源，再作出行动取舍。',
  };
}
