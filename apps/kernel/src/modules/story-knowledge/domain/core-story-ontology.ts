import { createHash } from 'node:crypto';

import { CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID } from '@narrativeos/contracts';

interface CoreNodeTypeDefinition {
  readonly displayName: string;
  readonly typeKey: string;
}

interface CoreRelationshipRoleDefinition {
  readonly allowedNodeTypeKeys: readonly string[];
  readonly maximum: number;
  readonly minimum: number;
  readonly roleKey: string;
}

interface CoreRelationshipTypeDefinition {
  readonly displayName: string;
  readonly relationshipTypeKey: string;
  readonly roles: readonly CoreRelationshipRoleDefinition[];
}

interface CorePredicateDefinition {
  readonly conflictStrategy: 'allow_overlap' | 'reject_overlap';
  readonly objectNodeTypeKeys: readonly string[];
  readonly predicateKey: string;
  readonly subjectNodeTypeKey: string;
  readonly valueKind: 'boolean' | 'decimal' | 'integer' | 'node_ref' | 'string';
}

const CHARACTER = 'nos.core.character';
const LOCATION = 'nos.core.location';
const OBLIGATION = 'nos.core.obligation';
const ORGANIZATION = 'nos.core.organization';
const PROP = 'nos.core.prop';
const RELATIONSHIP = 'nos.core.relationship';
const RESOURCE = 'nos.core.resource';

export const CORE_STORY_KNOWLEDGE_ONTOLOGY = {
  eventTypes: [
    'nos.event.action',
    'nos.event.death',
    'nos.event.deception',
    'nos.event.decision',
    'nos.event.discovery',
    'nos.event.injury',
    'nos.event.movement',
    'nos.event.relationship_change',
    'nos.event.revelation',
    'nos.event.rule_effect',
    'nos.event.transfer',
  ],
  namespace: 'nos.story-knowledge.core',
  nodeTypes: [
    { displayName: '人物', typeKey: CHARACTER },
    { displayName: '地点', typeKey: LOCATION },
    { displayName: '组织', typeKey: ORGANIZATION },
    { displayName: '道具', typeKey: PROP },
    { displayName: '资源', typeKey: RESOURCE },
    { displayName: '世界规则', typeKey: 'nos.core.world_rule' },
    { displayName: '戏剧义务', typeKey: OBLIGATION },
    { displayName: '人物与组织关系', typeKey: RELATIONSHIP },
  ] satisfies readonly CoreNodeTypeDefinition[],
  packageId: CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
  predicates: [
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.relationship.status',
      subjectNodeTypeKey: RELATIONSHIP,
      valueKind: 'string',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.relationship.trust',
      subjectNodeTypeKey: RELATIONSHIP,
      valueKind: 'decimal',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.relationship.intimacy',
      subjectNodeTypeKey: RELATIONSHIP,
      valueKind: 'decimal',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.relationship.conflict',
      subjectNodeTypeKey: RELATIONSHIP,
      valueKind: 'decimal',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [CHARACTER, ORGANIZATION],
      predicateKey: 'nos.predicate.relationship.power_holder',
      subjectNodeTypeKey: RELATIONSHIP,
      valueKind: 'node_ref',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [LOCATION],
      predicateKey: 'nos.predicate.character.location',
      subjectNodeTypeKey: CHARACTER,
      valueKind: 'node_ref',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.character.injury_status',
      subjectNodeTypeKey: CHARACTER,
      valueKind: 'string',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [CHARACTER, ORGANIZATION],
      predicateKey: 'nos.predicate.prop.holder',
      subjectNodeTypeKey: PROP,
      valueKind: 'node_ref',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.resource.quantity',
      subjectNodeTypeKey: RESOURCE,
      valueKind: 'decimal',
    },
    {
      conflictStrategy: 'reject_overlap',
      objectNodeTypeKeys: [],
      predicateKey: 'nos.predicate.obligation.status',
      subjectNodeTypeKey: OBLIGATION,
      valueKind: 'string',
    },
  ] satisfies readonly CorePredicateDefinition[],
  relationshipTypes: [
    relationship('nos.relationship.kinship.parent_child', '亲子', [
      role('nos.role.kinship.parent', 1, 1, [CHARACTER]),
      role('nos.role.kinship.child', 1, 1, [CHARACTER]),
    ]),
    relationship('nos.relationship.kinship.spouse', '夫妻', [
      role('nos.role.kinship.spouse', 2, 2, [CHARACTER]),
    ]),
    relationship('nos.relationship.kinship.sibling', '手足', [
      role('nos.role.kinship.sibling', 2, 2, [CHARACTER]),
    ]),
    relationship('nos.relationship.institution.reporting', '上下级', [
      role('nos.role.institution.manager', 1, 1, [CHARACTER]),
      role('nos.role.institution.report', 1, 1, [CHARACTER]),
    ]),
    relationship('nos.relationship.institution.authorization', '授权', [
      role('nos.role.institution.grantor', 1, 1, [CHARACTER, ORGANIZATION]),
      role('nos.role.institution.grantee', 1, 1, [CHARACTER, ORGANIZATION]),
    ]),
    relationship('nos.relationship.institution.membership', '组织成员', [
      role('nos.role.institution.organization', 1, 1, [ORGANIZATION]),
      role('nos.role.institution.member', 1, 1, [CHARACTER]),
    ]),
    relationship('nos.relationship.social.alliance', '同盟', [
      role('nos.role.social.party', 2, 2, [CHARACTER, ORGANIZATION]),
    ]),
    relationship('nos.relationship.social.opposition', '对立', [
      role('nos.role.social.party', 2, 2, [CHARACTER, ORGANIZATION]),
    ]),
    relationship('nos.relationship.care.protection', '保护', [
      role('nos.role.care.protector', 1, 1, [CHARACTER, ORGANIZATION]),
      role('nos.role.care.protected', 1, 1, [CHARACTER, ORGANIZATION]),
    ]),
    relationship('nos.relationship.dependency.material', '物质依赖', [
      role('nos.role.dependency.provider', 1, 1, [CHARACTER, ORGANIZATION]),
      role('nos.role.dependency.dependent', 1, 1, [CHARACTER, ORGANIZATION]),
    ]),
    relationship('nos.relationship.debt.obligation', '债务', [
      role('nos.role.debt.creditor', 1, 1, [CHARACTER, ORGANIZATION]),
      role('nos.role.debt.debtor', 1, 1, [CHARACTER, ORGANIZATION]),
    ]),
    relationship('nos.relationship.trust.interpersonal', '信任', [
      role('nos.role.trust.trustor', 1, 1, [CHARACTER]),
      role('nos.role.trust.trustee', 1, 1, [CHARACTER]),
    ]),
  ] satisfies readonly CoreRelationshipTypeDefinition[],
  version: 1,
} as const;

export type CoreStoryKnowledgeOntology = typeof CORE_STORY_KNOWLEDGE_ONTOLOGY;

export function coreStoryKnowledgeOntologyContentHash(): string {
  return createHash('sha256').update(JSON.stringify(CORE_STORY_KNOWLEDGE_ONTOLOGY)).digest('hex');
}

export function createCoreStoryKnowledgeOntologySeedSql(): string {
  const ontology = CORE_STORY_KNOWLEDGE_ONTOLOGY;
  const statements = [
    `INSERT INTO story_knowledge_ontology_packages
      (ontology_package_id, namespace, version, content_hash, created_at)
      VALUES (${sql(ontology.packageId)}, ${sql(ontology.namespace)}, ${ontology.version},
        ${sql(coreStoryKnowledgeOntologyContentHash())}, '2026-08-31T00:00:00.000Z');`,
    ...ontology.nodeTypes.map(
      (nodeType) => `INSERT INTO story_knowledge_ontology_node_types
        (ontology_package_id, node_type_key, display_name)
        VALUES (${sql(ontology.packageId)}, ${sql(nodeType.typeKey)}, ${sql(nodeType.displayName)});`,
    ),
    ...ontology.eventTypes.map(
      (eventTypeKey) => `INSERT INTO story_knowledge_ontology_event_types
        (ontology_package_id, event_type_key)
        VALUES (${sql(ontology.packageId)}, ${sql(eventTypeKey)});`,
    ),
  ];

  for (const relationshipType of ontology.relationshipTypes) {
    statements.push(`INSERT INTO story_knowledge_ontology_relationship_types
      (ontology_package_id, relationship_type_key, display_name)
      VALUES (${sql(ontology.packageId)}, ${sql(relationshipType.relationshipTypeKey)},
        ${sql(relationshipType.displayName)});`);
    for (const relationshipRole of relationshipType.roles) {
      statements.push(`INSERT INTO story_knowledge_ontology_relationship_roles
        (ontology_package_id, relationship_type_key, role_key, minimum_count, maximum_count)
        VALUES (${sql(ontology.packageId)}, ${sql(relationshipType.relationshipTypeKey)},
          ${sql(relationshipRole.roleKey)}, ${relationshipRole.minimum},
          ${relationshipRole.maximum});`);
      for (const nodeTypeKey of relationshipRole.allowedNodeTypeKeys) {
        statements.push(`INSERT INTO story_knowledge_ontology_relationship_role_node_types
          (ontology_package_id, relationship_type_key, role_key, node_type_key)
          VALUES (${sql(ontology.packageId)}, ${sql(relationshipType.relationshipTypeKey)},
            ${sql(relationshipRole.roleKey)}, ${sql(nodeTypeKey)});`);
      }
    }
  }

  for (const predicate of ontology.predicates) {
    statements.push(`INSERT INTO story_knowledge_ontology_predicates
      (ontology_package_id, predicate_key, subject_node_type_key, value_kind, conflict_strategy)
      VALUES (${sql(ontology.packageId)}, ${sql(predicate.predicateKey)},
        ${sql(predicate.subjectNodeTypeKey)}, ${sql(predicate.valueKind)},
        ${sql(predicate.conflictStrategy)});`);
    for (const nodeTypeKey of predicate.objectNodeTypeKeys) {
      statements.push(`INSERT INTO story_knowledge_ontology_predicate_object_types
        (ontology_package_id, predicate_key, node_type_key)
        VALUES (${sql(ontology.packageId)}, ${sql(predicate.predicateKey)},
          ${sql(nodeTypeKey)});`);
    }
  }

  return statements.join('\n');
}

function relationship(
  relationshipTypeKey: string,
  displayName: string,
  roles: readonly CoreRelationshipRoleDefinition[],
): CoreRelationshipTypeDefinition {
  return { displayName, relationshipTypeKey, roles };
}

function role(
  roleKey: string,
  minimum: number,
  maximum: number,
  allowedNodeTypeKeys: readonly string[],
): CoreRelationshipRoleDefinition {
  return { allowedNodeTypeKeys, maximum, minimum, roleKey };
}

function sql(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
