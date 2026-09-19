import { z } from 'zod';

const stagingContinuityShapeSchema = z
  .object({
    movements: z.array(
      z
        .object({
          fromAnchorKey: z.string(),
          order: z.number().int(),
          storyEntityIndex: z.number().int(),
          toAnchorKey: z.string(),
        })
        .passthrough(),
    ),
    participants: z.array(
      z
        .object({
          entryAnchorKey: z.string(),
          exitAnchorKey: z.string(),
          storyEntityIndex: z.number().int(),
        })
        .passthrough(),
    ),
    spatialAnchors: z.array(z.object({ anchorKey: z.string() }).passthrough()),
  })
  .passthrough();

const pointOfViewAnalysisShapeSchema = z
  .object({ pointOfViewEntityIndices: z.array(z.number().int()) })
  .passthrough();
const pointOfViewProfileShapeSchema = z
  .object({
    narrativePov: z.string(),
    pointOfViewEntityIndices: z.array(z.number().int()),
  })
  .passthrough();
const directingProcessLanguagePattern =
  /上一版|重(?:新)?生成|仅修正|修正过程|修改过程|用户反馈|指令执行|如约|供审阅|展示完整候选|previous version|regenerat(?:e|ed|ion)|user feedback/iu;
const directingMalformedLanguagePattern =
  /转头转向|置顶替代|身体不运转开|提通(?:旧)?收录机|番案|执意立走|立走/iu;
const directingAudioAsVisualPattern =
  /(?:声音|音频|音轨|对白|广播)(?:内容|碎片|本体)?[^，。；\n]{0,12}(?:画面)?可读|碎片声(?:音|源)(?:本体)?[^，。；\n]{0,12}(?:拍清)?可读/iu;
const directingWholeFilmPattern = /全片/u;

const requiredCoverageShape = z.object({
  analysis: z.object({
    beatAnalyses: z.array(z.object({ beatIndex: z.number().int() })),
    requiredDialogueLineIndices: z.array(z.number().int()),
  }),
  staging: z.object({
    movements: z.array(z.object({ actionBlockIndex: z.number().int().nullable() })),
  }),
  coverage: z.object({
    coverageUnits: z.array(
      z.object({
        required: z.boolean(),
        actionBlockIndices: z.array(z.number().int()),
        dialogueLineIndices: z.array(z.number().int()),
        scriptBeatIndices: z.array(z.number().int()),
      }),
    ),
  }),
});

/** Mirror adoption's coverage invariant while the model can still repair its indexed output. */
export function sceneDirectingRequiredCoverageIssues(
  output: unknown,
): readonly SceneDirectingProcessLanguageIssue[] {
  const parsed = requiredCoverageShape.safeParse(output);
  if (!parsed.success) return []; // The full output schema handles missing or malformed fields.
  const { analysis, staging, coverage } = parsed.data;
  const required = coverage.coverageUnits.filter((unit) => unit.required);
  const requirements = [
    ['scriptBeatIndices', analysis.beatAnalyses.map((beat) => beat.beatIndex)],
    ['dialogueLineIndices', analysis.requiredDialogueLineIndices],
    [
      'actionBlockIndices',
      staging.movements.flatMap((movement) =>
        movement.actionBlockIndex === null ? [] : [movement.actionBlockIndex],
      ),
    ],
  ] as const;
  return requirements.flatMap(([field, indices]) => {
    const covered = new Set(required.flatMap((unit) => unit[field]));
    const missing = [...new Set(indices)].filter((index) => !covered.has(index));
    return missing.length
      ? [
          {
            path: ['coverage', 'coverageUnits'],
            message: `Required coverage is missing ${field}: [${missing.join(', ')}]. Add these source indices to matching required coverage units; optional units do not count. Preserve the analyzed beats, required dialogue and staged actions.`,
          },
        ]
      : [];
  });
}
export type SceneDirectingStagingContinuityValue = z.infer<typeof stagingContinuityShapeSchema>;

export interface SceneDirectingStagingContinuityIssue {
  readonly message: string;
  readonly path: readonly (number | string)[];
}

export interface SceneDirectingPointOfViewConsistencyValue {
  readonly analysis?: { readonly pointOfViewEntityIndices: readonly number[] } | undefined;
  readonly profile?:
    | {
        readonly narrativePov: string;
        readonly pointOfViewEntityIndices: readonly number[];
      }
    | null
    | undefined;
}

export interface SceneDirectingPointOfViewConsistencyIssue {
  readonly message: string;
  readonly path: readonly (number | string)[];
}

export interface SceneDirectingProcessLanguageValue {
  readonly analysis?: unknown;
  readonly approach?: string | undefined;
  readonly coverage?: unknown;
  readonly openQuestions?: unknown;
  readonly profile?: unknown;
  readonly staging?: unknown;
  readonly summary?: string | undefined;
}

export interface SceneDirectingProcessLanguageIssue {
  readonly message: string;
  readonly path: readonly (number | string)[];
}

export function sceneDirectingProcessLanguageIssues(
  output: SceneDirectingProcessLanguageValue,
): readonly SceneDirectingProcessLanguageIssue[] {
  const issues: SceneDirectingProcessLanguageIssue[] = [];
  for (const field of ['summary', 'approach'] as const) {
    const value = output[field];
    if (value !== undefined && directingProcessLanguagePattern.test(value)) {
      issues.push({
        message:
          'Final directing content must not mention candidate-generation or revision process.',
        path: [field],
      });
    }
    if (value !== undefined && directingWholeFilmPattern.test(value)) {
      issues.push({
        message: 'Scene-level summary and approach must describe the current scene, not 全片.',
        path: [field],
      });
    }
  }
  visitStringFields(output, [], (value, path) => {
    if (directingMalformedLanguagePattern.test(value)) {
      issues.push({
        message: 'Final directing content contains malformed or non-executable wording.',
        path,
      });
    }
    if (directingAudioAsVisualPattern.test(value)) {
      issues.push({
        message: 'Audio must be described as audible, not visually readable.',
        path,
      });
    }
  });
  return issues;
}

function visitStringFields(
  value: unknown,
  path: readonly (number | string)[],
  visit: (text: string, path: readonly (number | string)[]) => void,
): void {
  if (typeof value === 'string') {
    visit(value, path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => visitStringFields(item, [...path, index], visit));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  Object.entries(value).forEach(([key, item]) => visitStringFields(item, [...path, key], visit));
}

export function sceneDirectingPointOfViewConsistencyIssues(
  output: SceneDirectingPointOfViewConsistencyValue,
): readonly SceneDirectingPointOfViewConsistencyIssue[] {
  const profile = output.profile;
  if (profile?.narrativePov !== 'single_character') return [];

  const issues: SceneDirectingPointOfViewConsistencyIssue[] = [];
  if (profile.pointOfViewEntityIndices.length !== 1) {
    issues.push({
      message: 'Single-character POV requires exactly one profile POV entity.',
      path: ['profile', 'pointOfViewEntityIndices'],
    });
  }

  const analysisPointOfView = output.analysis?.pointOfViewEntityIndices;
  if (
    analysisPointOfView !== undefined &&
    (analysisPointOfView.length !== 1 ||
      (profile.pointOfViewEntityIndices.length === 1 &&
        analysisPointOfView[0] !== profile.pointOfViewEntityIndices[0]))
  ) {
    issues.push({
      message: 'Single-character profile requires analysis to use the same exactly-one POV entity.',
      path: ['analysis', 'pointOfViewEntityIndices'],
    });
  }

  return issues;
}

export function sceneDirectingStagingContinuityIssues(
  staging: SceneDirectingStagingContinuityValue,
): readonly SceneDirectingStagingContinuityIssue[] {
  const issues: SceneDirectingStagingContinuityIssue[] = [];
  const anchors = new Set(staging.spatialAnchors.map((anchor) => anchor.anchorKey));
  const participantPositions = new Map<number, number>();
  const movementsByEntity = new Map<
    number,
    Array<{ readonly index: number; readonly movement: (typeof staging.movements)[number] }>
  >();

  staging.participants.forEach((participant, participantIndex) => {
    if (participantPositions.has(participant.storyEntityIndex)) {
      issues.push({
        message: 'Staging participants must be unique by story entity.',
        path: ['participants', participantIndex, 'storyEntityIndex'],
      });
    } else {
      participantPositions.set(participant.storyEntityIndex, participantIndex);
    }
    for (const [field, anchorKey] of [
      ['entryAnchorKey', participant.entryAnchorKey],
      ['exitAnchorKey', participant.exitAnchorKey],
    ] as const) {
      if (!anchors.has(anchorKey)) {
        issues.push({
          message: 'Participant anchors must be declared in spatialAnchors.',
          path: ['participants', participantIndex, field],
        });
      }
    }
  });

  staging.movements.forEach((movement, movementIndex) => {
    for (const [field, anchorKey] of [
      ['fromAnchorKey', movement.fromAnchorKey],
      ['toAnchorKey', movement.toAnchorKey],
    ] as const) {
      if (!anchors.has(anchorKey)) {
        issues.push({
          message: 'Movement anchors must be declared in spatialAnchors.',
          path: ['movements', movementIndex, field],
        });
      }
    }
    if (!participantPositions.has(movement.storyEntityIndex)) {
      issues.push({
        message: 'Every moving story entity must be declared as a participant.',
        path: ['movements', movementIndex, 'storyEntityIndex'],
      });
    }
    const movements = movementsByEntity.get(movement.storyEntityIndex) ?? [];
    movements.push({ index: movementIndex, movement });
    movementsByEntity.set(movement.storyEntityIndex, movements);
  });

  staging.participants.forEach((participant, participantIndex) => {
    const movements = [...(movementsByEntity.get(participant.storyEntityIndex) ?? [])].sort(
      (left, right) => left.movement.order - right.movement.order || left.index - right.index,
    );
    if (movements.length === 0) {
      if (participant.entryAnchorKey !== participant.exitAnchorKey) {
        issues.push({
          message: 'A stationary participant must have the same entry and exit anchor.',
          path: ['participants', participantIndex, 'exitAnchorKey'],
        });
      }
      return;
    }
    const first = movements[0];
    const last = movements.at(-1);
    if (first?.movement.fromAnchorKey !== participant.entryAnchorKey) {
      issues.push({
        message: 'The first movement must start at the participant entry anchor.',
        path: ['movements', first?.index ?? 0, 'fromAnchorKey'],
      });
    }
    for (let movementIndex = 1; movementIndex < movements.length; movementIndex += 1) {
      const previous = movements[movementIndex - 1];
      const current = movements[movementIndex];
      if (previous?.movement.toAnchorKey !== current?.movement.fromAnchorKey) {
        issues.push({
          message: 'A participant movement must start where its previous movement ended.',
          path: ['movements', current?.index ?? 0, 'fromAnchorKey'],
        });
      }
      if (previous?.movement.order === current?.movement.order) {
        issues.push({
          message: 'A participant movement sequence must use distinct order values.',
          path: ['movements', current?.index ?? 0, 'order'],
        });
      }
    }
    if (last?.movement.toAnchorKey !== participant.exitAnchorKey) {
      issues.push({
        message: 'The last movement must end at the participant exit anchor.',
        path: ['participants', participantIndex, 'exitAnchorKey'],
      });
    }
  });

  return issues;
}

const sceneDirectingStagingSemanticSchema = stagingContinuityShapeSchema.superRefine(
  (staging, context) => {
    for (const issue of sceneDirectingStagingContinuityIssues(staging)) {
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
    }
  },
);

export const sceneDirectingStagingRevisionOutputSchema = z
  .object({
    proposalKind: z.literal('staging_revision'),
    approach: z
      .string()
      .trim()
      .min(1)
      .max(1_000)
      .describe('最终场内导演方式，例如：以海生的走位连接窗边与门口。不写修改过程或工具字段。'),
    summary: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .describe(
        '最终场内事实，例如：海生从窗边走到门口观察风势。不写“根据要求修正了……”等操作说明。',
      ),
    openQuestions: z
      .array(z.string().trim().min(1).max(500))
      .max(10)
      .describe('原生 JSON 数组，无未决问题时填 []，禁止传入字符串 "[]"。'),
    movementChanges: z
      .array(
        z
          .object({
            movementIndex: z.number().int().min(0).max(499),
            description: z.string().trim().min(1).max(1_000),
          })
          .strict(),
      )
      .min(1)
      .max(500)
      .refine(
        (changes) => new Set(changes.map((change) => change.movementIndex)).size === changes.length,
        'Each existing movement may be changed only once.',
      )
      .describe(
        '原生 JSON 对象数组，每项只能含 movementIndex 与 description。直接填写数组，禁止将数组 JSON 序列化为字符串。',
      ),
  })
  .strict()
  .superRefine((output, context) => {
    for (const issue of sceneDirectingProcessLanguageIssues(output))
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
  });

const spatialRevisionKey = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/u);
const spatialRevisionIndex = z.number().int().min(0).max(499);
const uniqueRevisionIndices = <T extends Record<K, number>, K extends string>(
  values: T[],
  key: K,
) => new Set(values.map((value) => value[key])).size === values.length;

/** Spatial patches never replace narrative analysis, coverage or action identities. */
export const sceneDirectingSpatialRevisionOutputSchema = z
  .object({
    proposalKind: z.literal('staging_spatial_revision'),
    // Optional legacy metadata is accepted for replay; the host derives displayed facts.
    approach: z.string().trim().min(1).max(1_000).optional(),
    summary: z.string().trim().min(1).max(500).optional(),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
    anchorChanges: z
      .array(
        z
          .object({
            anchorIndex: spatialRevisionIndex,
            label: z.string().trim().min(1).max(120).optional(),
            storyEntityIndex: spatialRevisionIndex.nullable().optional(),
          })
          .strict()
          .refine(
            (item) => item.label !== undefined || item.storyEntityIndex !== undefined,
            'An anchor patch must change a field.',
          ),
      )
      .max(200)
      .refine((items) => uniqueRevisionIndices(items, 'anchorIndex'), 'Duplicate anchor index.'),
    addedAnchors: z
      .array(
        z
          .object({
            anchorKey: spatialRevisionKey,
            anchorKind: z.enum(['entry', 'exit', 'prop_position', 'zone']),
            label: z.string().trim().min(1).max(120),
            storyEntityIndex: spatialRevisionIndex.nullable(),
          })
          .strict(),
      )
      .max(20)
      .refine(
        (items) => new Set(items.map((item) => item.anchorKey)).size === items.length,
        'Duplicate new anchor key.',
      ),
    participantChanges: z
      .array(
        z
          .object({
            participantIndex: spatialRevisionIndex,
            entryAnchorKey: spatialRevisionKey.optional(),
            exitAnchorKey: spatialRevisionKey.optional(),
          })
          .strict()
          .refine(
            (item) => item.entryAnchorKey !== undefined || item.exitAnchorKey !== undefined,
            'A participant patch must change a position.',
          ),
      )
      .max(100)
      .refine(
        (items) => uniqueRevisionIndices(items, 'participantIndex'),
        'Duplicate participant index.',
      ),
    movementChanges: z
      .array(
        z
          .object({
            movementIndex: spatialRevisionIndex,
            fromAnchorKey: spatialRevisionKey.optional(),
            toAnchorKey: spatialRevisionKey.optional(),
            description: z.string().trim().min(1).max(1_000).optional(),
          })
          .strict()
          .refine(
            (item) =>
              item.fromAnchorKey !== undefined ||
              item.toAnchorKey !== undefined ||
              item.description !== undefined,
            'A movement patch must change a field.',
          ),
      )
      .max(500)
      .refine(
        (items) => uniqueRevisionIndices(items, 'movementIndex'),
        'Duplicate movement index.',
      ),
  })
  .strict()
  .superRefine((output, context) => {
    if (
      ![
        output.anchorChanges,
        output.addedAnchors,
        output.participantChanges,
        output.movementChanges,
      ].some((items) => items.length)
    )
      context.addIssue({ code: 'custom', message: 'A spatial revision requires a change.' });
    const finalContent = {
      ...output,
      approach: undefined,
      summary: undefined,
      openQuestions: undefined,
    };
    for (const issue of sceneDirectingProcessLanguageIssues(finalContent))
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
  });

const sceneDirectingFullSemanticOutputSchema = z
  .object({
    analysis: pointOfViewAnalysisShapeSchema.optional(),
    approach: z.string().optional(),
    profile: pointOfViewProfileShapeSchema.nullable().optional(),
    staging: sceneDirectingStagingSemanticSchema,
    summary: z.string().optional(),
  })
  .passthrough()
  .superRefine((output, context) => {
    for (const issue of sceneDirectingRequiredCoverageIssues(output)) {
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
    }
    for (const issue of sceneDirectingPointOfViewConsistencyIssues(output)) {
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
    }
    for (const issue of sceneDirectingProcessLanguageIssues(output)) {
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
    }
  });

export const sceneDirectingSemanticOutputSchema = z.unknown().superRefine((output, context) => {
  const revision =
    typeof output === 'object' &&
    output !== null &&
    'proposalKind' in output &&
    output.proposalKind === 'staging_revision';
  const spatialRevision =
    typeof output === 'object' &&
    output !== null &&
    'proposalKind' in output &&
    output.proposalKind === 'staging_spatial_revision';
  const result = (
    spatialRevision
      ? sceneDirectingSpatialRevisionOutputSchema
      : revision
        ? sceneDirectingStagingRevisionOutputSchema
        : sceneDirectingFullSemanticOutputSchema
  ).safeParse(output);
  if (!result.success)
    for (const issue of result.error.issues)
      context.addIssue({ code: 'custom', message: issue.message, path: [...issue.path] });
});
