import type {
  NarrativeOntologySnapshot,
  StoryStageAgentProposal,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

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
