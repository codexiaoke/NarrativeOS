CREATE TABLE content_snapshots (
  revision TEXT PRIMARY KEY REFERENCES revisions(revision),
  scope_ref TEXT NOT NULL REFERENCES branches(scope_ref),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json))
) STRICT;
CREATE INDEX content_snapshots_scope ON content_snapshots(scope_ref, revision);
CREATE TABLE current_claims (
  scope_ref TEXT NOT NULL REFERENCES branches(scope_ref),
  claim_ref TEXT NOT NULL,
  subject_ref TEXT NOT NULL,
  predicate TEXT NOT NULL,
  object_ref TEXT,
  record_json TEXT NOT NULL CHECK(json_valid(record_json)),
  PRIMARY KEY(scope_ref, claim_ref)
) STRICT;
CREATE INDEX current_claims_subject ON current_claims(scope_ref, subject_ref);
CREATE INDEX current_claims_object ON current_claims(scope_ref, object_ref);
