CREATE TABLE projects (
  project_ref TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE branches (
  branch_ref TEXT PRIMARY KEY,
  project_ref TEXT NOT NULL REFERENCES projects(project_ref),
  scope_ref TEXT NOT NULL UNIQUE,
  revision TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 1 CHECK(is_default IN (0,1))
) STRICT;
CREATE UNIQUE INDEX branches_default ON branches(project_ref) WHERE is_default = 1;
CREATE TABLE revisions (
  revision TEXT PRIMARY KEY,
  branch_ref TEXT NOT NULL REFERENCES branches(branch_ref),
  client_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json))
) STRICT;
CREATE TABLE operations (
  client_id TEXT NOT NULL,
  action TEXT NOT NULL,
  scope_ref TEXT NOT NULL,
  operation_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  result_json TEXT NOT NULL CHECK(json_valid(result_json)),
  PRIMARY KEY(client_id, action, scope_ref, operation_key)
) STRICT;
CREATE TABLE outbox (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_ref TEXT NOT NULL REFERENCES projects(project_ref),
  scope_ref TEXT NOT NULL,
  revision TEXT NOT NULL REFERENCES revisions(revision),
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  created_at TEXT NOT NULL
) STRICT;
