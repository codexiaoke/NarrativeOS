CREATE TABLE style_library (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  revision TEXT NOT NULL,
  state_json TEXT NOT NULL
) STRICT;
