CREATE TABLE global_workflow_library (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision TEXT NOT NULL,
  state_json TEXT NOT NULL CHECK (json_valid(state_json))
) STRICT;
