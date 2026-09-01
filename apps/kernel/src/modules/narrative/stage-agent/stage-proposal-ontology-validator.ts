import type {
  NarrativeOntologySnapshot,
  StoryAssertion,
  StoryStageAgentProposal,
  StorylineProposal,
  WorldBuildingProposal,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { missingMentionedCharacterParticipants } from '../domain/event-participant-consistency';

export type WorldProposalRepair =
  | {
      readonly assertionIndex: number;
      readonly kind: 'dropped_invalid_assertion';
      readonly predicateDefinitionId: string;
      readonly reason:
        | 'domain_mismatch'
        | 'field_mismatch'
        | 'range_mismatch'
        | 'unknown_predicate'
        | 'unknown_reference';
    }
  | {
      readonly entityIndex: number;
      readonly kind: 'dropped_duplicate_entity';
      readonly proposedEntityKey: string;
      readonly reason: 'duplicate_in_proposal' | 'matches_formal_entity';
    };

export function normalizeWorldProposal(
  proposal: WorldBuildingProposal,
  ontology: NarrativeOntologySnapshot,
  worldState: WorldStateSnapshot,
): {
  readonly proposal: WorldBuildingProposal;
  readonly repairs: readonly WorldProposalRepair[];
} {
  if (ontology.state !== 'ready') return { proposal, repairs: [] };
  const repairs: WorldProposalRepair[] = [];
  const knownEntityIdentities = new Set(
    worldState.entities.map((entity) => entityIdentity(entity.entityTypeId, entity.displayName)),
  );
  const acceptedEntityIdentities = new Set(knownEntityIdentities);
  const entities = proposal.entities.filter((entity, entityIndex) => {
    const identity = entityIdentity(entity.entityTypeId, entity.displayName);
    if (!acceptedEntityIdentities.has(identity)) {
      acceptedEntityIdentities.add(identity);
      return true;
    }
    repairs.push({
      entityIndex,
      kind: 'dropped_duplicate_entity',
      proposedEntityKey: entity.proposedEntityKey,
      reason: knownEntityIdentities.has(identity)
        ? 'matches_formal_entity'
        : 'duplicate_in_proposal',
    });
    return false;
  });
  const entityTypes = new Map(
    worldState.entities.map((entity) => [entity.storyEntityId, entity.entityTypeId]),
  );
  const proposedTypes = new Map(
    entities.map((entity) => [entity.proposedEntityKey, entity.entityTypeId]),
  );
  const typeParents = new Map(
    ontology.release.types.map((definition) => [definition.typeId, definition.baseTypeId]),
  );
  const relations = new Map(
    ontology.release.relations.map((definition) => [definition.relationId, definition]),
  );
  const fields = new Map(
    ontology.release.fields.map((definition) => [definition.fieldId, definition]),
  );
  const typeFor = (ref: WorldBuildingProposal['assertions'][number]['subject']) =>
    ref.kind === 'proposed'
      ? proposedTypes.get(ref.proposedEntityKey)
      : entityTypes.get(ref.storyEntityId);
  const isAllowed = (actual: string, allowed: readonly string[]): boolean => {
    let current: string | null | undefined = actual;
    while (current !== null && current !== undefined) {
      if (allowed.includes(current)) return true;
      current = typeParents.get(current);
    }
    return false;
  };
  const drop = (
    assertionIndex: number,
    predicateDefinitionId: string,
    reason: Extract<WorldProposalRepair, { kind: 'dropped_invalid_assertion' }>['reason'],
  ): false => {
    repairs.push({
      assertionIndex,
      kind: 'dropped_invalid_assertion',
      predicateDefinitionId,
      reason,
    });
    return false;
  };
  const assertions = proposal.assertions.filter((assertion, assertionIndex) => {
    const subjectType = typeFor(assertion.subject);
    if (subjectType === undefined) {
      return drop(assertionIndex, assertion.predicateDefinitionId, 'unknown_reference');
    }
    if (assertion.predicateKind === 'relation') {
      const relation = relations.get(assertion.predicateDefinitionId);
      if (relation === undefined) {
        return drop(assertionIndex, assertion.predicateDefinitionId, 'unknown_predicate');
      }
      if (!isAllowed(subjectType, relation.domainTypeIds)) {
        return drop(assertionIndex, assertion.predicateDefinitionId, 'domain_mismatch');
      }
      const objectType = typeFor(assertion.object);
      if (objectType === undefined) {
        return drop(assertionIndex, assertion.predicateDefinitionId, 'unknown_reference');
      }
      if (!isAllowed(objectType, relation.rangeTypeIds)) {
        return drop(assertionIndex, assertion.predicateDefinitionId, 'range_mismatch');
      }
      return true;
    }
    const field = fields.get(assertion.predicateDefinitionId);
    if (field === undefined) {
      return drop(assertionIndex, assertion.predicateDefinitionId, 'unknown_predicate');
    }
    if (!isAllowed(subjectType, [field.ownerTypeId]) || field.valueKind !== assertion.value.kind) {
      return drop(assertionIndex, assertion.predicateDefinitionId, 'field_mismatch');
    }
    return true;
  });
  return {
    proposal:
      assertions.length === proposal.assertions.length &&
      entities.length === proposal.entities.length
        ? proposal
        : { ...proposal, assertions, entities },
    repairs,
  };
}

function entityIdentity(entityTypeId: string, displayName: string): string {
  return `${entityTypeId}:${displayName
    .normalize('NFKC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase('zh-CN')}`;
}

export type StorylineStateDeltaRepair =
  | {
      readonly assertionId: string;
      readonly eventIndex: number;
      readonly fromEndWorldOrdinal: number;
      readonly kind: 'adjusted_end_ordinal' | 'dropped_redundant_end';
      readonly reason:
        'already_ended' | 'bounded_fact' | 'duplicate_in_proposal' | 'minimum_duration';
      readonly toEndWorldOrdinal: number | null;
    }
  | {
      readonly eventIndex: number;
      readonly fromStartWorldOrdinal: number;
      readonly kind: 'adjusted_assertion_start';
      readonly reason: 'event_outcome';
      readonly toStartWorldOrdinal: number;
    };

export function normalizeStorylineStateDeltas(
  proposal: StorylineProposal,
  baselineAssertions: readonly StoryAssertion[],
): {
  readonly proposal: StorylineProposal;
  readonly repairs: readonly StorylineStateDeltaRepair[];
} {
  const assertions = new Map(
    baselineAssertions.map((assertion) => [assertion.assertionId, assertion]),
  );
  const plannedEndings = new Set<string>();
  const repairs: StorylineStateDeltaRepair[] = [];
  let eventIndex = 0;
  const normalizeEvent = <
    T extends StorylineProposal['events'][number] | StorylineProposal['eventRevisions'][number],
  >(
    event: T,
  ): T => {
    const currentEventIndex = eventIndex++;
    const stateDeltas: StorylineProposal['events'][number]['stateDeltas'][number][] = [];
    for (const delta of event.stateDeltas) {
      const eventOutcomeOrdinal = event.worldRange.endOrdinal ?? event.worldRange.startOrdinal;
      if (delta.kind === 'assert_fact') {
        if (delta.worldRange.startOrdinal >= eventOutcomeOrdinal) {
          stateDeltas.push(delta);
          continue;
        }
        repairs.push({
          eventIndex: currentEventIndex,
          fromStartWorldOrdinal: delta.worldRange.startOrdinal,
          kind: 'adjusted_assertion_start',
          reason: 'event_outcome',
          toStartWorldOrdinal: eventOutcomeOrdinal,
        });
        stateDeltas.push({
          ...delta,
          worldRange: {
            endOrdinal:
              delta.worldRange.endOrdinal === null
                ? null
                : Math.max(delta.worldRange.endOrdinal, eventOutcomeOrdinal),
            startOrdinal: eventOutcomeOrdinal,
          },
        });
        continue;
      }
      if (delta.kind !== 'end_fact') {
        stateDeltas.push(delta);
        continue;
      }
      const assertion = assertions.get(delta.assertionId);
      if (assertion === undefined) {
        stateDeltas.push(delta);
        continue;
      }
      const minimumEndWorldOrdinal = Math.max(
        assertion.worldRange.startOrdinal + 1,
        eventOutcomeOrdinal,
      );
      if (minimumEndWorldOrdinal > 2_147_483_647) {
        stateDeltas.push(delta);
        continue;
      }
      const normalizedEndWorldOrdinal = Math.max(delta.endWorldOrdinal, minimumEndWorldOrdinal);

      if (
        assertion.endedAtWorldOrdinal !== null &&
        normalizedEndWorldOrdinal >= assertion.endedAtWorldOrdinal
      ) {
        repairs.push({
          assertionId: delta.assertionId,
          eventIndex: currentEventIndex,
          fromEndWorldOrdinal: delta.endWorldOrdinal,
          kind: 'dropped_redundant_end',
          reason: 'already_ended',
          toEndWorldOrdinal: null,
        });
        continue;
      }
      if (
        assertion.worldRange.endOrdinal !== null &&
        normalizedEndWorldOrdinal >= assertion.worldRange.endOrdinal
      ) {
        repairs.push({
          assertionId: delta.assertionId,
          eventIndex: currentEventIndex,
          fromEndWorldOrdinal: delta.endWorldOrdinal,
          kind: 'dropped_redundant_end',
          reason: 'bounded_fact',
          toEndWorldOrdinal: null,
        });
        continue;
      }
      if (plannedEndings.has(delta.assertionId)) {
        repairs.push({
          assertionId: delta.assertionId,
          eventIndex: currentEventIndex,
          fromEndWorldOrdinal: delta.endWorldOrdinal,
          kind: 'dropped_redundant_end',
          reason: 'duplicate_in_proposal',
          toEndWorldOrdinal: null,
        });
        continue;
      }
      plannedEndings.add(delta.assertionId);
      if (normalizedEndWorldOrdinal !== delta.endWorldOrdinal) {
        repairs.push({
          assertionId: delta.assertionId,
          eventIndex: currentEventIndex,
          fromEndWorldOrdinal: delta.endWorldOrdinal,
          kind: 'adjusted_end_ordinal',
          reason: 'minimum_duration',
          toEndWorldOrdinal: normalizedEndWorldOrdinal,
        });
      }
      stateDeltas.push({ ...delta, endWorldOrdinal: normalizedEndWorldOrdinal });
    }
    return {
      ...event,
      stateDeltas,
    } as T;
  };

  const events = proposal.events.map((event) => normalizeEvent(event));
  const eventRevisions = proposal.eventRevisions.map((event) => normalizeEvent(event));
  return {
    proposal: {
      ...proposal,
      eventRevisions,
      events,
    },
    repairs,
  };
}

export function worldProposalOntologyIssues(
  proposal: StoryStageAgentProposal,
  ontology: NarrativeOntologySnapshot,
  worldState: WorldStateSnapshot,
): readonly string[] {
  if (proposal.stageId !== 'world_building') return [];
  if (ontology.state !== 'ready') return ['人物与世界本体尚未就绪。'];

  const entityTypes = new Map(
    worldState.entities.map((entity) => [entity.storyEntityId, entity.entityTypeId]),
  );
  const proposedTypes = new Map(
    proposal.entities.map((entity) => [entity.proposedEntityKey, entity.entityTypeId]),
  );
  const typeParents = new Map(
    ontology.release.types.map((definition) => [definition.typeId, definition.baseTypeId]),
  );
  const relations = new Map(
    ontology.release.relations.map((definition) => [definition.relationId, definition]),
  );
  const fields = new Map(
    ontology.release.fields.map((definition) => [definition.fieldId, definition]),
  );
  const issues: string[] = [];
  const currentEntityVersions = new Map(
    worldState.entities.map((entity) => [entity.storyEntityId, entity]),
  );
  const currentAssertions = new Map(
    worldState.assertions.map((assertion) => [assertion.assertionId, assertion]),
  );

  const typeFor = (ref: (typeof proposal.assertions)[number]['subject']): string | undefined =>
    ref.kind === 'proposed'
      ? proposedTypes.get(ref.proposedEntityKey)
      : entityTypes.get(ref.storyEntityId);
  const isAllowed = (actual: string, allowed: readonly string[]): boolean => {
    let current: string | null | undefined = actual;
    while (current !== null && current !== undefined) {
      if (allowed.includes(current)) return true;
      current = typeParents.get(current);
    }
    return false;
  };

  proposal.assertions.forEach((assertion, index) => {
    const subjectType = typeFor(assertion.subject);
    if (subjectType === undefined) {
      issues.push(`第 ${index + 1} 条事实引用了不存在的主体。`);
      return;
    }
    if (
      assertion.supersedesAssertionId !== null &&
      !currentAssertions.has(assertion.supersedesAssertionId)
    ) {
      issues.push(`第 ${index + 1} 条事实替代了不存在的正式事实。`);
    } else if (assertion.supersedesAssertionId !== null) {
      const superseded = currentAssertions.get(assertion.supersedesAssertionId);
      if (
        superseded !== undefined &&
        (assertion.subject.kind !== 'existing' ||
          superseded.subject.kind !== 'entity' ||
          assertion.subject.storyEntityId !== superseded.subject.storyEntityId ||
          assertion.predicateDefinitionId !== superseded.predicateDefinitionId)
      ) {
        issues.push(`第 ${index + 1} 条事实只能替代同一主体和谓词的正式事实。`);
      }
    }
    if (assertion.predicateKind === 'relation') {
      const relation = relations.get(assertion.predicateDefinitionId);
      const objectType = typeFor(assertion.object);
      if (relation === undefined) {
        issues.push(`第 ${index + 1} 条关系使用了未发布的谓词。`);
        return;
      }
      if (!isAllowed(subjectType, relation.domainTypeIds)) {
        issues.push(`关系“${relation.label}”不允许该主体类型。`);
      }
      if (objectType === undefined) {
        issues.push(`第 ${index + 1} 条关系引用了不存在的客体。`);
      } else if (!isAllowed(objectType, relation.rangeTypeIds)) {
        issues.push(`关系“${relation.label}”不允许该客体类型。`);
      }
      return;
    }

    const field = fields.get(assertion.predicateDefinitionId);
    if (field === undefined) {
      issues.push(`第 ${index + 1} 条字段事实使用了未发布的字段。`);
      return;
    }
    if (!isAllowed(subjectType, [field.ownerTypeId])) {
      issues.push(`字段“${field.label}”不属于该主体类型。`);
    }
    if (field.valueKind !== assertion.value.kind) {
      issues.push(`字段“${field.label}”的值类型不正确。`);
    }
  });

  proposal.entityRevisions.forEach((revision, index) => {
    const current = currentEntityVersions.get(revision.storyEntityId);
    if (current === undefined) {
      issues.push(`第 ${index + 1} 个人物或世界档案修改引用了不存在的实体。`);
      return;
    }
    if (current.storyEntityVersionId !== revision.expectedStoryEntityVersionId) {
      issues.push(`第 ${index + 1} 个人物或世界档案修改基于过期版本。`);
    }
    if (current.entityTypeId !== revision.entityTypeId) {
      issues.push(`第 ${index + 1} 个人物或世界档案修改不能改变实体类型。`);
    }
  });

  proposal.assertionEnds.forEach((ending, index) => {
    if (!currentAssertions.has(ending.assertionId)) {
      issues.push(`第 ${index + 1} 个事实终止操作引用了不存在的正式事实。`);
    }
  });

  return issues;
}

export function storylineProposalOntologyIssues(
  proposal: StoryStageAgentProposal,
  ontology: NarrativeOntologySnapshot,
  worldState: WorldStateSnapshot,
  baselineAssertions: readonly StoryAssertion[] = worldState.assertions,
): readonly string[] {
  if (proposal.stageId !== 'storyline') return [];
  if (ontology.state !== 'ready') return ['故事线本体尚未就绪。'];
  const entityTypes = new Map(
    worldState.entities.map((entity) => [entity.storyEntityId, entity.entityTypeId]),
  );
  const characters = worldState.entities.filter(
    (entity) => entity.entityTypeId === 'nos.core.character',
  );
  const events = new Map(worldState.events.map((event) => [event.storyEventId, event]));
  const assertions = new Map(
    baselineAssertions.map((assertion) => [assertion.assertionId, assertion]),
  );
  const fields = new Map(
    ontology.release.fields.map((definition) => [definition.fieldId, definition]),
  );
  const relations = new Map(
    ontology.release.relations.map((definition) => [definition.relationId, definition]),
  );
  const typeParents = new Map(
    ontology.release.types.map((definition) => [definition.typeId, definition.baseTypeId]),
  );
  const isAllowed = (actual: string, allowed: readonly string[]): boolean => {
    let current: string | null | undefined = actual;
    while (current !== null && current !== undefined) {
      if (allowed.includes(current)) return true;
      current = typeParents.get(current);
    }
    return false;
  };
  const issues: string[] = [];
  for (const [eventIndex, event] of [...proposal.events, ...proposal.eventRevisions].entries()) {
    if (
      event.location !== null &&
      entityTypes.get(event.location.storyEntityId) !== 'nos.core.location'
    ) {
      issues.push(`第 ${eventIndex + 1} 个事件引用了不存在或非地点的发生地。`);
    }
    for (const participant of event.participants) {
      if (!entityTypes.has(participant.storyEntityId)) {
        issues.push(`第 ${eventIndex + 1} 个事件引用了不存在的参与实体。`);
      }
    }
    for (const character of missingMentionedCharacterParticipants(event, characters)) {
      issues.push(
        `第 ${eventIndex + 1} 个事件正文提到人物“${character.displayName}”，但参与者未包含该人物。`,
      );
    }
    for (const predecessor of event.causalPredecessors) {
      if (predecessor.kind === 'existing' && !events.has(predecessor.storyEventId)) {
        issues.push(`第 ${eventIndex + 1} 个事件引用了不存在的直接前因。`);
      }
    }
    for (const [deltaIndex, delta] of event.stateDeltas.entries()) {
      if (delta.kind === 'end_fact') {
        const assertion = assertions.get(delta.assertionId);
        if (assertion === undefined) {
          issues.push(
            `第 ${eventIndex + 1} 个事件的第 ${deltaIndex + 1} 个变化终止了不存在的事实。`,
          );
        } else if (
          delta.endWorldOrdinal <= assertion.worldRange.startOrdinal ||
          (assertion.worldRange.endOrdinal !== null &&
            delta.endWorldOrdinal > assertion.worldRange.endOrdinal) ||
          assertion.endedAtWorldOrdinal !== null
        ) {
          issues.push(`第 ${eventIndex + 1} 个事件的第 ${deltaIndex + 1} 个事实终止时间无效。`);
        }
        continue;
      }
      const subjectType = entityTypes.get(delta.subject.storyEntityId);
      if (subjectType === undefined) {
        issues.push(`第 ${eventIndex + 1} 个事件的第 ${deltaIndex + 1} 个变化引用了不存在的主体。`);
        continue;
      }
      if (delta.supersedesAssertionId !== null && !assertions.has(delta.supersedesAssertionId)) {
        issues.push(`第 ${eventIndex + 1} 个事件的第 ${deltaIndex + 1} 个变化替代了不存在的事实。`);
      }
      if (delta.predicateKind === 'field') {
        const field = fields.get(delta.predicateDefinitionId);
        if (field === undefined) {
          issues.push(`第 ${eventIndex + 1} 个事件使用了未发布字段。`);
        } else if (
          !isAllowed(subjectType, [field.ownerTypeId]) ||
          field.valueKind !== delta.value.kind
        ) {
          issues.push(`第 ${eventIndex + 1} 个事件的字段主体或值类型不正确。`);
        }
        continue;
      }
      const relation = relations.get(delta.predicateDefinitionId);
      const objectType = entityTypes.get(delta.object.storyEntityId);
      if (relation === undefined) {
        issues.push(`第 ${eventIndex + 1} 个事件使用了未发布关系。`);
      } else if (
        objectType === undefined ||
        !isAllowed(subjectType, relation.domainTypeIds) ||
        !isAllowed(objectType, relation.rangeTypeIds)
      ) {
        issues.push(`第 ${eventIndex + 1} 个事件的关系主体或客体类型不正确。`);
      }
    }
  }
  proposal.eventRevisions.forEach((revision, index) => {
    const current = events.get(revision.storyEventId);
    if (current === undefined) {
      issues.push(`第 ${index + 1} 个事件修订引用了不存在的正式事件。`);
    } else if (current.storyEventVersionId !== revision.expectedStoryEventVersionId) {
      issues.push(`第 ${index + 1} 个事件修订基于过期版本。`);
    }
  });
  return issues;
}
