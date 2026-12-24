CREATE TABLE decision_records (
  decision_ref TEXT PRIMARY KEY,
  scope_ref TEXT NOT NULL REFERENCES branches(scope_ref),
  source_revision TEXT NOT NULL REFERENCES revisions(revision),
  fingerprint TEXT NOT NULL,
  provider_identity TEXT NOT NULL,
  data_json TEXT NOT NULL CHECK(json_valid(data_json))
) STRICT;
CREATE INDEX decision_records_lookup ON decision_records(scope_ref, fingerprint, provider_identity);
