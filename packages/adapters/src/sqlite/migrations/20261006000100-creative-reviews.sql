CREATE TABLE creative_review_states (
  scope_ref TEXT PRIMARY KEY REFERENCES branches(scope_ref) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  state_json TEXT NOT NULL CHECK (json_valid(state_json))
) STRICT;
