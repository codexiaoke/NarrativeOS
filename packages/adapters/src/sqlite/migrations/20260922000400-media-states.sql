CREATE TABLE media_states (
  scope_ref TEXT PRIMARY KEY REFERENCES branches(scope_ref) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  state_json TEXT NOT NULL
) STRICT;
