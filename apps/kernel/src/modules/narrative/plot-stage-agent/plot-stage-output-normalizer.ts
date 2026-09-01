import { z } from 'zod';

const uuidSchema = z.uuid();

export function normalizePlotStageModelOutput(input: unknown, createId: () => string): unknown {
  const proposal = objectValue(input);
  if (proposal?.proposalKind === 'episode_expansion') {
    const changeSet = objectValue(proposal.changeSet);
    if (changeSet === undefined) return input;
    return {
      ...proposal,
      changeSet: {
        ...changeSet,
        episodeContractUpserts: arrayValue(changeSet.episodeContractUpserts).map((episode) => {
          const normalized = pickObject(episode, [
            'endingHook',
            'episodeContractId',
            'episodeNumber',
            'logline',
            'openingHook',
            'sceneContractIds',
            'seasonNumber',
            'targetDurationSeconds',
            'title',
          ]);
          return {
            ...normalized,
            episodeContractId: validOrCreatedId(normalized.episodeContractId, createId),
            sceneContractIds: [],
          };
        }),
      },
    };
  }
  if (
    proposal !== undefined &&
    (proposal.stageId === 'plot_structure' ||
      objectValue(proposal.plan)?.stageId === 'plot_structure' ||
      (proposal.proposalKind === undefined && objectValue(proposal.plan) !== undefined))
  ) {
    return normalizePlotStructureProposal(proposal, createId);
  }
  if (proposal === undefined || proposal.stageId !== 'scene_planning') return input;
  const changeSet = objectValue(proposal.changeSet);
  if (changeSet === undefined) return input;
  const treatmentInputs = arrayValue(changeSet.sceneTreatmentUpserts);
  const normalizedTreatmentInputs =
    treatmentInputs.length === 1
      ? [restoreLiftedTreatmentFields(treatmentInputs[0], changeSet)]
      : treatmentInputs;
  const sceneContractUpserts = arrayValue(changeSet.sceneContractUpserts).map((item) =>
    pickObject(item, [
      'advancesObligationIds',
      'closesObligationIds',
      'discourseStartOrdinal',
      'episodeContractId',
      'exitState',
      'goal',
      'hook',
      'locationStoryEntityId',
      'obstacle',
      'plotThreadIds',
      'povCharacterId',
      'presentCharacterIds',
      'requiredActions',
      'sceneContractId',
      'title',
      'turn',
      'worldStartOrdinal',
    ]),
  );
  const onlyScene = sceneContractUpserts.length === 1 ? sceneContractUpserts[0] : undefined;
  const onlySceneContractId = existingId(onlyScene?.sceneContractId);
  let beatContractUpserts = arrayValue(changeSet.beatContractUpserts).map((item) =>
    pickObject(item, [
      'action',
      'beatContractId',
      'goal',
      'informationChange',
      'order',
      'reaction',
      'sceneContractId',
    ]),
  );
  if (onlyScene !== undefined && onlySceneContractId !== null) {
    beatContractUpserts =
      beatContractUpserts.length > 0
        ? beatContractUpserts.map((beat) => ({
            ...beat,
            sceneContractId: onlySceneContractId,
          }))
        : [minimumBeatForScene(onlyScene, onlySceneContractId, createId)];
  }
  const sceneTreatmentUpserts = normalizedTreatmentInputs.map((treatment) => {
    const normalized = normalizeSceneTreatment(treatment, createId);
    return onlySceneContractId === null
      ? normalized
      : { ...normalized, sceneContractId: onlySceneContractId };
  });

  return {
    ...proposal,
    changeSet: {
      beatContractUpserts,
      removedBeatContractIds: arrayValue(changeSet.removedBeatContractIds),
      removedSceneContractIds: arrayValue(changeSet.removedSceneContractIds),
      removedSceneTreatmentIds: arrayValue(changeSet.removedSceneTreatmentIds),
      sceneContractUpserts,
      sceneTreatmentUpserts,
    },
  };
}

function minimumBeatForScene(
  scene: Readonly<Record<string, unknown>>,
  sceneContractId: string,
  createId: () => string,
): Readonly<Record<string, unknown>> {
  const requiredAction = arrayValue(scene.requiredActions).find(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  return {
    action: requiredAction ?? textValue(scene.turn, '人物以可拍的行动推进场景。'),
    beatContractId: createId(),
    goal: textValue(scene.goal, '推进当前场景目标。'),
    informationChange: textValue(scene.turn, '当前场景的信息状态发生变化。'),
    order: 0,
    reaction: textValue(scene.exitState, '人物根据新信息做出反应。'),
    sceneContractId,
  };
}

function textValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

function normalizePlotStructureProposal(
  proposal: Readonly<Record<string, unknown>>,
  createId: () => string,
): unknown {
  const sourcePlan = objectValue(proposal.plan);
  if (sourcePlan === undefined) return proposal;
  const plan = restoreMisnestedPlotStructureFields(sourcePlan);
  const id = createPlotLocalIdMapper(createId);
  const plotThreads = arrayValue(plan.plotThreads).map((input, index) => {
    const item = objectValue(input) ?? {};
    return {
      ...item,
      arcContractIds: localIdList(item.arcContractIds, 'arc', id),
      endSceneContractId: nullableLocalId(item.endSceneContractId, 'scene', id),
      participantCharacterIds: existingIdList(item.participantCharacterIds),
      plotThreadId: id('plot_thread', item.plotThreadId, `plot-thread-${index + 1}`),
      startSceneContractId: nullableLocalId(item.startSceneContractId, 'scene', id),
    };
  });
  const obligations = arrayValue(plan.dramaticObligations).map((input, index) => {
    const item = objectValue(input) ?? {};
    return {
      ...item,
      actualPayoffSceneContractId: nullableLocalId(
        item.actualPayoffSceneContractId,
        'scene',
        id,
      ),
      dramaticObligationId: id(
        'obligation',
        item.dramaticObligationId,
        `obligation-${index + 1}`,
      ),
      plotThreadId: id('plot_thread', item.plotThreadId, 'plot-thread-1'),
      setupSceneContractId: id('scene', item.setupSceneContractId, 'scene-1'),
    };
  });
  const arcs = arrayValue(plan.arcContracts).map((input, index) => {
    const item = objectValue(input) ?? {};
    const subject = objectValue(item.subject);
    return {
      ...item,
      arcContractId: id('arc', item.arcContractId, `arc-${index + 1}`),
      forbiddenStoryEventIds: existingIdList(item.forbiddenStoryEventIds),
      obligationIds: localIdList(item.obligationIds, 'obligation', id),
      requiredStoryEventIds: existingIdList(item.requiredStoryEventIds),
      subject:
        subject?.kind === 'plot_thread'
          ? {
              kind: 'plot_thread',
              plotThreadId: id('plot_thread', subject.plotThreadId, 'plot-thread-1'),
            }
          : subject === undefined
            ? item.subject
            : { ...subject, characterId: existingId(subject.characterId) ?? subject.characterId },
    };
  });
  const scenes = arrayValue(plan.sceneContracts).map((input, index) => {
    const item = objectValue(input) ?? {};
    const disclosure = objectValue(item.disclosureContract) ?? {};
    const presentCharacterIds = existingIdList(item.presentCharacterIds);
    const advancesObligationIds = localIdList(item.advancesObligationIds, 'obligation', id);
    return {
      ...item,
      advancesObligationIds,
      closesObligationIds: localIdList(item.closesObligationIds, 'obligation', id).filter(
        (obligationId) => !advancesObligationIds.includes(obligationId),
      ),
      disclosureContract: {
        ...disclosure,
        allowedReveals: arrayValue(disclosure.allowedReveals).flatMap((input) => {
          const reveal = objectValue(input);
          const propositionId = existingId(reveal?.propositionId);
          return reveal === undefined || propositionId === null
            ? []
            : [{ ...reveal, propositionId }];
        }),
        mustNotRevealPropositionIds: existingIdList(disclosure.mustNotRevealPropositionIds),
      },
      forbiddenStoryEventIds: existingIdList(item.forbiddenStoryEventIds),
      locationStoryEntityId: existingId(item.locationStoryEntityId),
      plotThreadIds: localIdList(item.plotThreadIds, 'plot_thread', id),
      povCharacterId:
        existingId(item.povCharacterId) ?? presentCharacterIds[0] ?? item.povCharacterId,
      presentCharacterIds,
      requiredStoryEventIds: existingIdList(item.requiredStoryEventIds),
      sceneContractId: id('scene', item.sceneContractId, `scene-${index + 1}`),
      stateDeltaRequirements: normalizeStateDeltaRequirements(
        item.stateDeltaRequirements,
        id,
      ),
    };
  });
  const beats = arrayValue(plan.beatContracts).map((input, index) => {
    const item = objectValue(input) ?? {};
    return {
      ...item,
      beatContractId: id('beat', item.beatContractId, `beat-${index + 1}`),
      nextBeatContractId: nullableLocalId(item.nextBeatContractId, 'beat', id),
      previousBeatContractId: nullableLocalId(item.previousBeatContractId, 'beat', id),
      referencedStoryEventIds: existingIdList(item.referencedStoryEventIds),
      sceneContractId: id('scene', item.sceneContractId, 'scene-1'),
      stateDeltaRequirements: normalizeStateDeltaRequirements(
        item.stateDeltaRequirements,
        id,
      ),
    };
  });
  const episodes = arrayValue(plan.episodeContracts).map((input, index) => {
    const item = objectValue(input) ?? {};
    return {
      ...item,
      episodeContractId: id('episode', item.episodeContractId, `episode-${index + 1}`),
      sceneContractIds: localIdList(item.sceneContractIds, 'scene', id),
    };
  });
  const climaxInput = pickObject(plan.climaxContract, [
    'activeChoice',
    'aftermath',
    'allowedUnresolvedObligationIds',
    'climaxContractId',
    'cost',
    'failureRisk',
    'finalCharacterState',
    'irreversibleStateDeltaRequirements',
    'mustResolveObligationIds',
    'opposingForce',
    'predecessorStoryEventIds',
    'primaryPlotThreadId',
    'protagonistCharacterId',
    'requiredSetupObligationIds',
    'themeQuestion',
  ]);
  const climaxRequirements = normalizeStateDeltaRequirements(
    climaxInput.irreversibleStateDeltaRequirements,
    id,
  );
  const firstObligationId = obligations[0]?.dramaticObligationId;
  const climaxContract = {
    ...climaxInput,
    allowedUnresolvedObligationIds: localIdList(
      climaxInput.allowedUnresolvedObligationIds,
      'obligation',
      id,
    ),
    climaxContractId: id('climax', climaxInput.climaxContractId, 'climax-1'),
    irreversibleStateDeltaRequirements:
      climaxRequirements.length > 0 || typeof firstObligationId !== 'string'
        ? climaxRequirements
        : [
            {
              fromState: 'advanced',
              kind: 'obligation_transition_required',
              obligationId: firstObligationId,
              toState: 'fulfilled',
            },
          ],
    mustResolveObligationIds: localIdList(
      climaxInput.mustResolveObligationIds,
      'obligation',
      id,
    ),
    predecessorStoryEventIds: existingIdList(climaxInput.predecessorStoryEventIds),
    primaryPlotThreadId: id(
      'plot_thread',
      climaxInput.primaryPlotThreadId,
      'plot-thread-1',
    ),
    protagonistCharacterId:
      existingId(climaxInput.protagonistCharacterId) ??
      existingIdList(plotThreads[0]?.participantCharacterIds)[0] ??
      climaxInput.protagonistCharacterId,
    requiredSetupObligationIds: localIdList(
      climaxInput.requiredSetupObligationIds,
      'obligation',
      id,
    ),
  };
  const treatments = arrayValue(plan.sceneTreatments).map((input, index) =>
    normalizePlotStructureTreatment(input, index, id),
  );
  const definedSceneIds = new Set(
    scenes.flatMap((scene) =>
      typeof scene.sceneContractId === 'string' ? [scene.sceneContractId] : [],
    ),
  );
  const primarySceneId = scenes[0]?.sceneContractId;
  const availableSceneId = (value: unknown): string | null => {
    if (typeof value === 'string' && definedSceneIds.has(value)) return value;
    return typeof primarySceneId === 'string' ? primarySceneId : null;
  };
  const normalizedPlotThreads = plotThreads.map((thread) => ({
    ...thread,
    endSceneContractId:
      thread.endSceneContractId === null ? null : availableSceneId(thread.endSceneContractId),
    startSceneContractId:
      thread.startSceneContractId === null ? null : availableSceneId(thread.startSceneContractId),
  }));
  const normalizedObligations = obligations.map((obligation) => ({
    ...obligation,
    actualPayoffSceneContractId:
      obligation.actualPayoffSceneContractId === null
        ? null
        : availableSceneId(obligation.actualPayoffSceneContractId),
    setupSceneContractId:
      availableSceneId(obligation.setupSceneContractId) ?? obligation.setupSceneContractId,
  }));
  const normalizedBeats = normalizeBeatSequences(
    beats.map((beat) => ({
      ...beat,
      sceneContractId: availableSceneId(beat.sceneContractId) ?? beat.sceneContractId,
    })),
  );
  const assignedSceneIds = new Set<string>();
  const normalizedEpisodes = episodes.map((episode) => {
    const sceneContractIds = [...new Set(arrayValue(episode.sceneContractIds))].filter(
      (value): value is string => {
        if (
          typeof value !== 'string' ||
          !definedSceneIds.has(value) ||
          assignedSceneIds.has(value)
        ) {
          return false;
        }
        assignedSceneIds.add(value);
        return true;
      },
    );
    return {
      ...episode,
      sceneContractIds,
    };
  });
  const unassignedSceneIds = scenes.flatMap((scene) =>
    typeof scene.sceneContractId === 'string' && !assignedSceneIds.has(scene.sceneContractId)
      ? [scene.sceneContractId]
      : [],
  );
  if (unassignedSceneIds.length > 0 && normalizedEpisodes[0] !== undefined) {
    normalizedEpisodes[0] = {
      ...normalizedEpisodes[0],
      sceneContractIds: [...normalizedEpisodes[0].sceneContractIds, ...unassignedSceneIds],
    };
  }
  const normalizedTreatments = treatments.map((treatment) => ({
    ...treatment,
    sceneContractId: availableSceneId(treatment.sceneContractId) ?? treatment.sceneContractId,
  }));

  return {
    ...(proposal.decisionProposals === undefined
      ? {}
      : { decisionProposals: proposal.decisionProposals }),
    openQuestions: proposal.openQuestions,
    plan: {
      arcContracts: arcs,
      beatContracts: normalizedBeats,
      climaxContract,
      dramaticObligations: normalizedObligations,
      episodeContracts: normalizedEpisodes,
      plotThreads: normalizedPlotThreads,
      sceneContracts: scenes,
      sceneTreatments: normalizedTreatments,
      themeStatement: plan.themeStatement,
    },
    rationale: proposal.rationale,
    stageId: 'plot_structure',
    summary: proposal.summary,
  };
}

function restoreMisnestedPlotStructureFields(
  plan: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const climax = objectValue(plan.climaxContract);
  if (climax === undefined) return plan;
  const restored = { ...plan };
  for (const key of [
    'dramaticObligations',
    'episodeContracts',
    'plotThreads',
    'sceneContracts',
    'sceneTreatments',
    'themeStatement',
  ] as const) {
    if (!(key in restored) && key in climax) restored[key] = climax[key];
  }
  return restored;
}

type PlotLocalIdMapper = (namespace: string, value: unknown, fallback: string) => string;

function createPlotLocalIdMapper(createId: () => string): PlotLocalIdMapper {
  const ids = new Map<string, string>();
  return (namespace, value, fallback) => {
    if (uuidSchema.safeParse(value).success) return value as string;
    const localKey = typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
    const key = `${namespace}:${localKey}`;
    const current = ids.get(key);
    if (current !== undefined) return current;
    const created = createId();
    ids.set(key, created);
    return created;
  };
}

function normalizeStateDeltaRequirements(
  value: unknown,
  id: PlotLocalIdMapper,
): readonly Readonly<Record<string, unknown>>[] {
  return arrayValue(value).flatMap<Readonly<Record<string, unknown>>>((input) => {
    const item = objectValue(input);
    if (item?.kind === 'assertion_required') {
      const assertionId = existingId(item.assertionId);
      return assertionId === null ? [] : [{ assertionId, kind: item.kind }];
    }
    if (item?.kind === 'epistemic_transition_required') {
      const holderCharacterId = existingId(item.holderCharacterId);
      const propositionId = existingId(item.propositionId);
      return holderCharacterId === null || propositionId === null
        ? []
        : [{ ...item, holderCharacterId, propositionId }];
    }
    if (item?.kind === 'disclosure_transition_required') {
      const propositionId = existingId(item.propositionId);
      return propositionId === null ? [] : [{ ...item, propositionId }];
    }
    if (item?.kind === 'obligation_transition_required') {
      const terminalStates = ['fulfilled', 'intentionally_abandoned', 'invalidated'] as const;
      if (
        terminalStates.includes(
          item.fromState as (typeof terminalStates)[number],
        ) && item.fromState !== item.toState
      ) {
        return [];
      }
      const fromState =
        item.fromState === 'opened' &&
        terminalStates.includes(item.toState as (typeof terminalStates)[number])
          ? 'advanced'
          : item.fromState;
      const toState =
        fromState === 'advanced' &&
        !terminalStates.includes(item.toState as (typeof terminalStates)[number])
          ? 'fulfilled'
          : item.toState;
      return [
        {
          ...item,
          fromState,
          obligationId: id('obligation', item.obligationId, 'obligation-1'),
          toState,
        },
      ];
    }
    return [];
  });
}

function normalizeBeatSequences(
  beats: readonly Readonly<Record<string, unknown>>[],
): readonly Readonly<Record<string, unknown>>[] {
  const byScene = new Map<
    string,
    { readonly beat: Readonly<Record<string, unknown>>; readonly sourceIndex: number }[]
  >();
  beats.forEach((beat, sourceIndex) => {
    const sceneContractId = String(beat.sceneContractId ?? '');
    byScene.set(sceneContractId, [
      ...(byScene.get(sceneContractId) ?? []),
      { beat, sourceIndex },
    ]);
  });
  const normalized = new Map<number, Readonly<Record<string, unknown>>>();
  for (const sequence of byScene.values()) {
    sequence.sort((left, right) => {
      const leftOrder = typeof left.beat.order === 'number' ? left.beat.order : left.sourceIndex;
      const rightOrder = typeof right.beat.order === 'number' ? right.beat.order : right.sourceIndex;
      return leftOrder - rightOrder || left.sourceIndex - right.sourceIndex;
    });
    sequence.forEach(({ beat, sourceIndex }, index) => {
      normalized.set(sourceIndex, {
        ...beat,
        nextBeatContractId: sequence[index + 1]?.beat.beatContractId ?? null,
        order: index,
        previousBeatContractId: sequence[index - 1]?.beat.beatContractId ?? null,
      });
    });
  }
  return beats.map((beat, index) => normalized.get(index) ?? beat);
}

function normalizePlotStructureTreatment(
  input: unknown,
  treatmentIndex: number,
  id: PlotLocalIdMapper,
): Readonly<Record<string, unknown>> {
  const treatment = objectValue(input) ?? {};
  return {
    ...treatment,
    elements: arrayValue(treatment.elements).map((input, elementIndex) => {
      const element = objectValue(input) ?? {};
      return element.kind === 'dialogue'
        ? {
            ...element,
            addresseeCharacterIds: existingIdList(element.addresseeCharacterIds),
            referencedStoryEventIds: existingIdList(element.referencedStoryEventIds),
            sceneTreatmentElementId: id(
              'treatment_element',
              element.sceneTreatmentElementId,
              `treatment-${treatmentIndex + 1}-element-${elementIndex + 1}`,
            ),
            speakerCharacterId: existingId(element.speakerCharacterId) ?? element.speakerCharacterId,
          }
        : {
            ...element,
            referencedStoryEventIds: existingIdList(element.referencedStoryEventIds),
            sceneTreatmentElementId: id(
              'treatment_element',
              element.sceneTreatmentElementId,
              `treatment-${treatmentIndex + 1}-element-${elementIndex + 1}`,
            ),
          };
    }),
    participants: arrayValue(treatment.participants).flatMap((input) => {
      const participant = objectValue(input);
      const characterId = existingId(participant?.characterId);
      return participant === undefined || characterId === null
        ? []
        : [{ ...participant, characterId }];
    }),
    sceneContractId: id('scene', treatment.sceneContractId, 'scene-1'),
    sceneTreatmentId: id(
      'treatment',
      treatment.sceneTreatmentId,
      `treatment-${treatmentIndex + 1}`,
    ),
  };
}

function localIdList(
  value: unknown,
  namespace: string,
  id: PlotLocalIdMapper,
): readonly string[] {
  return arrayValue(value).map((item, index) => id(namespace, item, `${namespace}-${index + 1}`));
}

function nullableLocalId(
  value: unknown,
  namespace: string,
  id: PlotLocalIdMapper,
): string | null {
  return value === null || value === undefined ? null : id(namespace, value, `${namespace}-1`);
}

function existingId(value: unknown): string | null {
  return uuidSchema.safeParse(value).success ? (value as string) : null;
}

function existingIdList(value: unknown): readonly string[] {
  return arrayValue(value).flatMap((item) => {
    const parsed = existingId(item);
    return parsed === null ? [] : [parsed];
  });
}

function restoreLiftedTreatmentFields(
  input: unknown,
  changeSet: Readonly<Record<string, unknown>>,
): unknown {
  const treatment = objectValue(input);
  if (treatment === undefined) return input;
  const restored = { ...treatment };
  for (const key of ['elements', 'exitHook', 'participants'] as const) {
    if (!(key in restored) && key in changeSet) restored[key] = changeSet[key];
  }
  return restored;
}

function normalizeSceneTreatment(
  input: unknown,
  createId: () => string,
): Readonly<Record<string, unknown>> {
  const treatment = pickObject(input, [
    'atmosphere',
    'dramaticAction',
    'elements',
    'exitHook',
    'heading',
    'participants',
    'sceneContractId',
    'sceneTreatmentId',
    'turn',
  ]);
  return {
    ...treatment,
    elements: arrayValue(treatment.elements).map((element) =>
      normalizeSceneTreatmentElement(element, createId),
    ),
    participants: arrayValue(treatment.participants).map((participant) =>
      pickObject(participant, ['characterId', 'exitChange', 'hiddenGoal', 'tactic', 'visibleGoal']),
    ),
    sceneTreatmentId: validOrCreatedId(treatment.sceneTreatmentId, createId),
  };
}

function normalizeSceneTreatmentElement(
  input: unknown,
  createId: () => string,
): Readonly<Record<string, unknown>> {
  const element = objectValue(input);
  if (element?.kind === 'dialogue') {
    const dialogue = pickObject(element, [
      'addresseeCharacterIds',
      'kind',
      'preservation',
      'purpose',
      'referencedStoryEventIds',
      'sceneTreatmentElementId',
      'speakerCharacterId',
      'subtext',
      'text',
    ]);
    return {
      ...dialogue,
      addresseeCharacterIds: arrayValue(dialogue.addresseeCharacterIds),
      referencedStoryEventIds: arrayValue(dialogue.referencedStoryEventIds),
      sceneTreatmentElementId: validOrCreatedId(dialogue.sceneTreatmentElementId, createId),
    };
  }
  const action = pickObject(element, [
    'kind',
    'referencedStoryEventIds',
    'sceneTreatmentElementId',
    'text',
  ]);
  return {
    ...action,
    referencedStoryEventIds: arrayValue(action.referencedStoryEventIds),
    sceneTreatmentElementId: validOrCreatedId(action.sceneTreatmentElementId, createId),
  };
}

function validOrCreatedId(value: unknown, createId: () => string): string {
  return uuidSchema.safeParse(value).success ? (value as string) : createId();
}

function arrayValue(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function pickObject(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  const object = objectValue(value);
  if (object === undefined) return {};
  return Object.fromEntries(keys.filter((key) => key in object).map((key) => [key, object[key]]));
}
