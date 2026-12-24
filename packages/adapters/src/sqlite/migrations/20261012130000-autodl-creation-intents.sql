CREATE TABLE autodl_creation_requests (
  request_ref TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  state_json TEXT NOT NULL CHECK (json_valid(state_json)),
  UNIQUE (client_id, idempotency_key)
) STRICT;
