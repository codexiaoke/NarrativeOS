export const CONTINUOUS_DIALOGUE_MIGRATION_SQL = `
  CREATE TABLE narrative_dialogue_line_performance (
    structured_script_version_id TEXT NOT NULL,
    dialogue_line_id TEXT NOT NULL,
    continuation_of_dialogue_line_id TEXT,
    speech_presentation_intent TEXT NOT NULL CHECK (speech_presentation_intent IN (
      'off_screen', 'on_screen', 'unspecified', 'voice_over'
    )),
    PRIMARY KEY (structured_script_version_id, dialogue_line_id),
    FOREIGN KEY (structured_script_version_id, dialogue_line_id)
      REFERENCES narrative_dialogue_lines(structured_script_version_id, dialogue_line_id)
      ON DELETE CASCADE,
    FOREIGN KEY (structured_script_version_id, continuation_of_dialogue_line_id)
      REFERENCES narrative_dialogue_lines(structured_script_version_id, dialogue_line_id)
      DEFERRABLE INITIALLY DEFERRED,
    CHECK (continuation_of_dialogue_line_id IS NULL OR continuation_of_dialogue_line_id <> dialogue_line_id)
  );

  INSERT INTO narrative_dialogue_line_performance (
    structured_script_version_id, dialogue_line_id, continuation_of_dialogue_line_id,
    speech_presentation_intent
  )
  SELECT structured_script_version_id, dialogue_line_id, NULL,
    CASE WHEN is_voice_over = 1 THEN 'voice_over' ELSE 'unspecified' END
  FROM narrative_dialogue_lines;

  CREATE TABLE narrative_script_performance_beats (
    structured_script_version_id TEXT NOT NULL,
    script_performance_beat_id TEXT NOT NULL,
    script_beat_id TEXT NOT NULL,
    element_order INTEGER NOT NULL CHECK (element_order >= 0),
    performance_kind TEXT NOT NULL CHECK (performance_kind IN (
      'breath', 'hesitation', 'nonverbal_vocalization', 'pause', 'reaction', 'silence'
    )),
    action_block_id TEXT,
    audibility TEXT NOT NULL CHECK (audibility IN ('audible', 'inaudible', 'unspecified')),
    duration_kind TEXT NOT NULL CHECK (duration_kind IN (
      'milliseconds', 'qualitative', 'unspecified'
    )),
    duration_qualitative TEXT CHECK (
      duration_qualitative IS NULL OR duration_qualitative IN ('long', 'medium', 'short')
    ),
    duration_minimum_milliseconds INTEGER CHECK (
      duration_minimum_milliseconds IS NULL OR duration_minimum_milliseconds BETWEEN 0 AND 120000
    ),
    duration_preferred_milliseconds INTEGER CHECK (
      duration_preferred_milliseconds IS NULL OR duration_preferred_milliseconds BETWEEN 0 AND 120000
    ),
    duration_maximum_milliseconds INTEGER CHECK (
      duration_maximum_milliseconds IS NULL OR duration_maximum_milliseconds BETWEEN 0 AND 120000
    ),
    note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
    PRIMARY KEY (structured_script_version_id, script_performance_beat_id),
    UNIQUE (structured_script_version_id, script_beat_id, element_order),
    FOREIGN KEY (structured_script_version_id, script_beat_id)
      REFERENCES narrative_script_beats(structured_script_version_id, script_beat_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (structured_script_version_id, action_block_id)
      REFERENCES narrative_script_action_blocks(structured_script_version_id, script_action_block_id)
      DEFERRABLE INITIALLY DEFERRED,
    CHECK (
      (duration_kind = 'unspecified' AND duration_qualitative IS NULL
        AND duration_minimum_milliseconds IS NULL
        AND duration_preferred_milliseconds IS NULL
        AND duration_maximum_milliseconds IS NULL)
      OR
      (duration_kind = 'qualitative' AND duration_qualitative IS NOT NULL
        AND duration_minimum_milliseconds IS NULL
        AND duration_preferred_milliseconds IS NULL
        AND duration_maximum_milliseconds IS NULL)
      OR
      (duration_kind = 'milliseconds' AND duration_qualitative IS NULL
        AND duration_minimum_milliseconds IS NOT NULL
        AND duration_preferred_milliseconds IS NOT NULL
        AND duration_maximum_milliseconds IS NOT NULL
        AND duration_minimum_milliseconds <= duration_preferred_milliseconds
        AND duration_preferred_milliseconds <= duration_maximum_milliseconds)
    )
  );

  CREATE TABLE narrative_script_performance_beat_characters (
    structured_script_version_id TEXT NOT NULL,
    script_performance_beat_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    PRIMARY KEY (structured_script_version_id, script_performance_beat_id, character_id),
    FOREIGN KEY (structured_script_version_id, script_performance_beat_id)
      REFERENCES narrative_script_performance_beats(
        structured_script_version_id, script_performance_beat_id
      ) ON DELETE CASCADE
  );

  CREATE TABLE narrative_dialogue_interactions (
    structured_script_version_id TEXT NOT NULL,
    dialogue_interaction_id TEXT NOT NULL,
    anchor_dialogue_line_id TEXT NOT NULL,
    entrant_dialogue_line_id TEXT NOT NULL,
    timing_relation TEXT NOT NULL CHECK (timing_relation IN ('overlap', 'same_start')),
    interaction_intent TEXT NOT NULL CHECK (interaction_intent IN (
      'chorus', 'interruption', 'neutral_overlap'
    )),
    overlap_kind TEXT NOT NULL CHECK (overlap_kind IN (
      'milliseconds', 'qualitative', 'unspecified'
    )),
    overlap_qualitative TEXT CHECK (
      overlap_qualitative IS NULL OR overlap_qualitative IN ('brief', 'partial', 'substantial')
    ),
    overlap_minimum_milliseconds INTEGER CHECK (
      overlap_minimum_milliseconds IS NULL OR overlap_minimum_milliseconds BETWEEN 1 AND 120000
    ),
    overlap_preferred_milliseconds INTEGER CHECK (
      overlap_preferred_milliseconds IS NULL OR overlap_preferred_milliseconds BETWEEN 1 AND 120000
    ),
    overlap_maximum_milliseconds INTEGER CHECK (
      overlap_maximum_milliseconds IS NULL OR overlap_maximum_milliseconds BETWEEN 1 AND 120000
    ),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    PRIMARY KEY (structured_script_version_id, dialogue_interaction_id),
    UNIQUE (structured_script_version_id, anchor_dialogue_line_id, entrant_dialogue_line_id),
    FOREIGN KEY (structured_script_version_id, anchor_dialogue_line_id)
      REFERENCES narrative_dialogue_lines(structured_script_version_id, dialogue_line_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (structured_script_version_id, entrant_dialogue_line_id)
      REFERENCES narrative_dialogue_lines(structured_script_version_id, dialogue_line_id)
      DEFERRABLE INITIALLY DEFERRED,
    CHECK (anchor_dialogue_line_id <> entrant_dialogue_line_id),
    CHECK (interaction_intent <> 'interruption' OR timing_relation = 'overlap'),
    CHECK (
      (overlap_kind = 'unspecified' AND overlap_qualitative IS NULL
        AND overlap_minimum_milliseconds IS NULL
        AND overlap_preferred_milliseconds IS NULL
        AND overlap_maximum_milliseconds IS NULL)
      OR
      (overlap_kind = 'qualitative' AND overlap_qualitative IS NOT NULL
        AND overlap_minimum_milliseconds IS NULL
        AND overlap_preferred_milliseconds IS NULL
        AND overlap_maximum_milliseconds IS NULL)
      OR
      (overlap_kind = 'milliseconds' AND overlap_qualitative IS NULL
        AND overlap_minimum_milliseconds IS NOT NULL
        AND overlap_preferred_milliseconds IS NOT NULL
        AND overlap_maximum_milliseconds IS NOT NULL
        AND overlap_minimum_milliseconds <= overlap_preferred_milliseconds
        AND overlap_preferred_milliseconds <= overlap_maximum_milliseconds)
    )
  );

  CREATE TABLE narrative_script_release_dialogue_flow_locks (
    script_release_id TEXT PRIMARY KEY NOT NULL
      REFERENCES narrative_script_releases(script_release_id) ON DELETE CASCADE,
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.dialogue-flow:v1'),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64)
  );

  CREATE TABLE narrative_script_release_flow_members (
    script_release_id TEXT NOT NULL
      REFERENCES narrative_script_release_dialogue_flow_locks(script_release_id) ON DELETE CASCADE,
    member_kind TEXT NOT NULL CHECK (member_kind IN (
      'dialogue_interaction', 'performance_beat'
    )),
    member_id TEXT NOT NULL,
    member_version INTEGER NOT NULL CHECK (member_version >= 1),
    PRIMARY KEY (script_release_id, member_kind, member_id)
  );

  CREATE TABLE narrative_script_release_flow_change_items (
    change_item_id TEXT PRIMARY KEY NOT NULL,
    script_release_change_set_id TEXT NOT NULL
      REFERENCES narrative_script_release_change_sets(script_release_change_set_id),
    member_kind TEXT NOT NULL CHECK (member_kind IN (
      'dialogue_interaction', 'performance_beat'
    )),
    member_id TEXT NOT NULL,
    change_type TEXT NOT NULL CHECK (change_type IN ('added', 'modified', 'removed'))
  );

  CREATE TABLE narrative_script_release_flow_change_item_fields (
    change_item_id TEXT NOT NULL
      REFERENCES narrative_script_release_flow_change_items(change_item_id) ON DELETE CASCADE,
    field_path TEXT NOT NULL,
    PRIMARY KEY (change_item_id, field_path)
  );

  CREATE TABLE narrative_script_release_flow_change_item_kinds (
    change_item_id TEXT NOT NULL
      REFERENCES narrative_script_release_flow_change_items(change_item_id) ON DELETE CASCADE,
    dependency_kind TEXT NOT NULL CHECK (dependency_kind IN (
      'audio', 'rights', 'semantic', 'structural', 'technical', 'timing'
    )),
    PRIMARY KEY (change_item_id, dependency_kind)
  );

  CREATE INDEX narrative_dialogue_interactions_line_idx
    ON narrative_dialogue_interactions(structured_script_version_id, anchor_dialogue_line_id);
  CREATE INDEX narrative_script_performance_beats_beat_idx
    ON narrative_script_performance_beats(structured_script_version_id, script_beat_id, element_order);
`;
