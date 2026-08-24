export const STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_SQL = `
  CREATE TABLE IF NOT EXISTS production_storyboard_animatic_occurrence_transitions (
    animatic_timeline_version_id TEXT NOT NULL
      REFERENCES production_storyboard_animatic_timeline_versions(animatic_timeline_version_id),
    sequence_item_id TEXT NOT NULL,
    record_start_frame INTEGER NOT NULL CHECK (record_start_frame >= 0),
    record_end_frame_exclusive INTEGER NOT NULL CHECK (record_end_frame_exclusive >= 1),
    transition_in_frames INTEGER NOT NULL CHECK (transition_in_frames >= 0),
    transition_out_frames INTEGER NOT NULL CHECK (transition_out_frames >= 0),
    source_kind TEXT NOT NULL CHECK (source_kind = 'storyboard_timing_plan'),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (animatic_timeline_version_id, sequence_item_id),
    UNIQUE (animatic_timeline_version_id, ordinal),
    CHECK (record_end_frame_exclusive > record_start_frame),
    CHECK (transition_in_frames <= record_end_frame_exclusive - record_start_frame),
    CHECK (transition_out_frames <= record_end_frame_exclusive - record_start_frame)
  );
`;
