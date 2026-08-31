export const STORY_KNOWLEDGE_VERSIONED_LINKS_MIGRATION_SQL = `
  CREATE TABLE story_knowledge_relationship_participants_v2 (
    relationship_node_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_node_revisions(node_revision_id),
    relationship_id TEXT NOT NULL
      REFERENCES story_knowledge_relationships(relationship_id),
    node_id TEXT NOT NULL REFERENCES story_knowledge_nodes(node_id),
    role_key TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (relationship_node_revision_id, node_id, role_key),
    UNIQUE (relationship_node_revision_id, ordinal)
  );

  INSERT INTO story_knowledge_relationship_participants_v2 (
    relationship_node_revision_id, relationship_id, node_id, role_key, ordinal
  )
  SELECT revision.node_revision_id, participant.relationship_id,
    participant.node_id, participant.role_key, participant.ordinal
  FROM story_knowledge_relationship_participants participant
  JOIN story_knowledge_node_revisions revision
    ON revision.node_id = participant.relationship_id
   AND revision.revision_id = participant.created_revision_id;

  DROP TABLE story_knowledge_relationship_participants;
  ALTER TABLE story_knowledge_relationship_participants_v2
    RENAME TO story_knowledge_relationship_participants;

  CREATE INDEX story_knowledge_relationship_participants_revision_idx
    ON story_knowledge_relationship_participants(relationship_node_revision_id, ordinal);

  CREATE TABLE story_knowledge_fact_evidence (
    fact_id TEXT NOT NULL REFERENCES story_knowledge_facts(fact_id),
    evidence_id TEXT NOT NULL REFERENCES story_knowledge_evidence(evidence_id),
    PRIMARY KEY (fact_id, evidence_id)
  );

  CREATE TABLE story_knowledge_event_revision_evidence (
    event_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_event_revisions(event_revision_id),
    evidence_id TEXT NOT NULL REFERENCES story_knowledge_evidence(evidence_id),
    PRIMARY KEY (event_revision_id, evidence_id)
  );

  INSERT INTO story_knowledge_fact_evidence (fact_id, evidence_id)
  SELECT owner_id, evidence_id
  FROM story_knowledge_evidence_links
  WHERE owner_kind = 'fact';

  INSERT INTO story_knowledge_event_revision_evidence (event_revision_id, evidence_id)
  SELECT revision.event_revision_id, link.evidence_id
  FROM story_knowledge_evidence_links link
  JOIN story_knowledge_event_revisions revision ON revision.event_id = link.owner_id
  WHERE link.owner_kind = 'event';

  DROP TABLE story_knowledge_evidence_links;

  CREATE INDEX story_knowledge_fact_evidence_fact_idx
    ON story_knowledge_fact_evidence(fact_id);
  CREATE INDEX story_knowledge_event_revision_evidence_revision_idx
    ON story_knowledge_event_revision_evidence(event_revision_id);
`;
