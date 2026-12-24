import type { McpProfile } from '@narrativeos/contracts/guidance';
// A fixed installation choice, never changed by search or a conversation turn.
// Configuration administration and uncommon maintenance remain in the full profile.
export const CREATION_ACTIONS: ReadonlySet<string> = new Set([
  'narrativeos_guide', 'project_list', 'project_open', 'project_overview', 'project_create', 'context_read', 'changes_commit', 'graph_query', 'impact_assess',
  'script_outline_read', 'series_context_read', 'production_read', 'shot_save', 'video_prompt_save', 'task_read',
  'asset_context_read', 'studio_read', 'image_prepare', 'visual_subject_save', 'visual_prompt_save', 'asset_import', 'visual_import',
  'asset_adopt', 'visual_adopt', 'asset_review', 'visual_review', 'asset_library_read', 'asset_library_reuse', 'image_preview',
  'content_catalog_read', 'content_delete_preview', 'content_delete', 'recycle_bin_read', 'recycle_bin_restore', 'versions_list', 'versions_compare',
  'creative_review_read', 'creative_review_save', 'creative_review_decision_save', 'creative_revision_save', 'creative_recheck_save',
  'style_project_read', 'style_library_read', 'style_read', 'style_apply', 'style_preview', 'craft_library_read', 'craft_read', 'craft_preview',
  'video_api_read', 'video_job_reconcile', 'video_plan_save', 'video_plan_read', 'video_inputs_compare', 'global_workflow_read', 'workflow_check', 'generation_server_read',
  'video_job_submit', 'video_job_cancel', 'video_job_close', 'video_job_retry', 'video_inspect', 'video_feedback_save', 'video_adopt',
  'video_revision_save', 'video_revision_review_save', 'sequence_save', 'film_preview_read', 'film_preview_submit', 'film_export_read', 'film_export_submit',
]);
export function inCapabilityProfile(name: string, profile: McpProfile): boolean { return profile === 'full' || CREATION_ACTIONS.has(name); }
