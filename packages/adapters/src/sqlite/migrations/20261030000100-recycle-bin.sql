ALTER TABLE projects ADD COLUMN deleted_at TEXT;
CREATE TABLE recycle_states (
  scope_ref TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  state_json TEXT NOT NULL
) STRICT;
