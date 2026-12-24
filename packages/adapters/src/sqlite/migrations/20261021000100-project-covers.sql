ALTER TABLE projects ADD COLUMN cover_state_json TEXT CHECK (cover_state_json IS NULL OR json_valid(cover_state_json));
