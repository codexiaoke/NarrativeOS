import { GuidanceReadInputSchema } from '@narrativeos/contracts/guidance';
import { ProjectOverviewInputSchema } from '@narrativeos/contracts/projects/overview';
import * as Recycle from '@narrativeos/contracts/recycle';
import * as Craft from '@narrativeos/contracts/craft';
import { VideoPlanReadInputSchema, VideoInputsCompareInputSchema } from '@narrativeos/contracts/production/director';
import * as Styles from '@narrativeos/contracts/styles';
import { GlobalWorkflowReadInputSchema, GlobalWorkflowRegisterInputSchema, GlobalWorkflowPublishInputSchema, GlobalWorkflowDefaultInputSchema, GlobalWorkflowCheckInputSchema } from '@narrativeos/contracts/production/workflows';
import { AutoDLReadInputSchema, AutoDLPowerInputSchema } from '@narrativeos/contracts/configuration/autodl';
import { ImagePrepareInputSchema, MediaReadInputSchema } from '@narrativeos/contracts/media';
import { StudioReadInputSchema } from '@narrativeos/contracts/studio';
import { CreativeReviewReadInputSchema, CreativeReviewSaveInputSchema, CreativeReviewDecisionSaveInputSchema, CreativeRevisionSaveInputSchema, CreativeRecheckSaveInputSchema } from '@narrativeos/contracts/reviews';
import { NovelSourceImportInputSchema } from '@narrativeos/contracts/development/import';
import { EntityPayloadSchema, ClaimInputSchema, ChangesCommitInputSchema, ContentReadInputSchema } from '@narrativeos/contracts/changes';
import { SeriesContextInputSchema } from '@narrativeos/contracts/series/read';
import { ScriptOutlineInputSchema } from '@narrativeos/contracts/script';
import { ContinuityReportInputSchema } from '@narrativeos/contracts/continuity';
import { AssetLibraryReadInputSchema, AssetLibraryReuseObjectSchema } from '@narrativeos/contracts/library';
import { OntologyUpgradePreviewInputSchema } from '@narrativeos/contracts/ontology';
import { TaskReadInputSchema } from '@narrativeos/contracts/tasks';
import { GenerationServerReadInputSchema } from '@narrativeos/contracts/configuration';
import { FilmReadinessInputSchema, FilmExportReadInputSchema, FilmExportSubmitInputSchema, FilmExportCancelInputSchema, FilmExportRetryInputSchema } from '@narrativeos/contracts/films';
import { ProductionReadInputSchema, WorkflowRegisterInputSchema, WorkflowCheckInputSchema, VideoPlanSaveInputSchema, ReferenceMediaImportInputSchema,
  ReferenceMediaReuseInputSchema, VoiceIdentityReadInputSchema, VoiceIdentitySaveInputSchema, VideoBatchSubmitInputSchema, VideoBatchCancelInputSchema, SequenceSaveInputSchema } from '@narrativeos/contracts/production';
import { VideoFeedbackSaveInputSchema, VideoAdoptInputSchema } from '@narrativeos/contracts/production';
import { VideoInspectInputSchema } from '@narrativeos/contracts/production/inspection';
import { LatentInspectInputSchema, ContinuationSourceReviewSaveInputSchema } from '@narrativeos/contracts/production';
import { VideoRevisionSaveInputSchema, VideoRevisionReviewSaveInputSchema } from '@narrativeos/contracts/production/reviews';
import { AssetSemanticsReadInputSchema, AssetSemanticsSaveInputSchema, AssetSemanticSearchInputSchema } from '@narrativeos/contracts/library/semantics';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Export the actual contracts, not a second hand-maintained field catalog.
export async function writeContractReferences(skillDirectory: string): Promise<void> {
  const directory = join(skillDirectory, 'references', 'contracts');
  await mkdir(directory, { recursive: true });
  const entries: string[] = [];
  for (const schema of EntityPayloadSchema.anyOf) {
    const name = schema.properties.entityType.const;
    await writeFile(join(directory, `${name}.json`), JSON.stringify(schema, null, 2) + '\n');
    entries.push(`- ${name}：[完整 payload 字段](contracts/${name}.json)`);
  }
  await writeFile(join(directory, 'claim.json'), JSON.stringify(ClaimInputSchema, null, 2) + '\n');
  const operationsDirectory = join(directory, 'operations');
  await mkdir(operationsDirectory);
  const operations: string[] = [];
  for (const schema of ChangesCommitInputSchema.properties.operations.items.anyOf) {
    const action = schema.properties.action.const;
    const readable = JSON.stringify(schema, null, 2);
    // Preserve the complete actual Schema while keeping large union operations
    // below the client's observed single-file display boundary.
    await writeFile(join(operationsDirectory, `${action}.json`), (readable.length < 30000 ? readable : JSON.stringify(schema)) + '\n');
    operations.push(`- ${action}：[完整操作参数](contracts/operations/${action}.json)`);
  }
  const toolSchemas = { project_overview: ProjectOverviewInputSchema, narrativeos_guide: GuidanceReadInputSchema, content_catalog_read: Recycle.RecycleCatalogInputSchema, content_delete_preview: Recycle.RecyclePreviewInputSchema,
    content_delete: Recycle.RecycleDeleteInputSchema, recycle_bin_read: Recycle.RecycleReadInputSchema, recycle_bin_restore: Recycle.RecycleRestoreInputSchema, craft_library_read: Craft.CraftListInputSchema, craft_read: Craft.CraftReadInputSchema, craft_preview: Craft.CraftPreviewInputSchema, shot_recipe_apply: Craft.ShotRecipeApplyInputSchema, life_asset_apply: Craft.LifeAssetApplyInputSchema, example_project_create: Craft.ExampleCreateInputSchema, style_library_read: Styles.StyleListInputSchema, style_read: Styles.StyleReadInputSchema, style_preview: Styles.StylePreviewInputSchema,
    style_save: Styles.StyleSaveInputSchema, style_favorite_set: Styles.StyleFavoriteInputSchema, style_archive_set: Styles.StyleArchiveInputSchema,
    style_project_read: Styles.StyleProjectReadInputSchema, style_apply: Styles.StyleApplyInputSchema, global_workflow_read: GlobalWorkflowReadInputSchema, global_workflow_register: GlobalWorkflowRegisterInputSchema, global_workflow_publish: GlobalWorkflowPublishInputSchema, global_workflow_default_set: GlobalWorkflowDefaultInputSchema, global_workflow_check: GlobalWorkflowCheckInputSchema, compute_status: AutoDLReadInputSchema, compute_power: AutoDLPowerInputSchema, image_prepare: ImagePrepareInputSchema, asset_context_read: MediaReadInputSchema, studio_read: StudioReadInputSchema, creative_review_read: CreativeReviewReadInputSchema, creative_review_save: CreativeReviewSaveInputSchema, creative_review_decision_save: CreativeReviewDecisionSaveInputSchema, creative_revision_save: CreativeRevisionSaveInputSchema, creative_recheck_save: CreativeRecheckSaveInputSchema, novel_source_import: NovelSourceImportInputSchema, series_context_read: SeriesContextInputSchema, context_read: ContentReadInputSchema, script_outline_read: ScriptOutlineInputSchema, continuity_report_read: ContinuityReportInputSchema,
    ontology_upgrade_preview: OntologyUpgradePreviewInputSchema, asset_library_read: AssetLibraryReadInputSchema, asset_library_reuse: AssetLibraryReuseObjectSchema,
    asset_semantics_read: AssetSemanticsReadInputSchema, asset_semantics_save: AssetSemanticsSaveInputSchema, asset_library_search: AssetSemanticSearchInputSchema,
    production_read: ProductionReadInputSchema, video_plan_read: VideoPlanReadInputSchema, video_inputs_compare: VideoInputsCompareInputSchema,
    generation_server_read: GenerationServerReadInputSchema, task_read: TaskReadInputSchema,
    workflow_register: WorkflowRegisterInputSchema, workflow_check: WorkflowCheckInputSchema, video_plan_save: VideoPlanSaveInputSchema,
    reference_media_import: ReferenceMediaImportInputSchema, reference_media_reuse: ReferenceMediaReuseInputSchema,
    voice_identity_read: VoiceIdentityReadInputSchema, voice_identity_save: VoiceIdentitySaveInputSchema,
    video_batch_submit: VideoBatchSubmitInputSchema, video_batch_cancel: VideoBatchCancelInputSchema, sequence_save: SequenceSaveInputSchema,
    video_inspect: VideoInspectInputSchema, latent_inspect: LatentInspectInputSchema, continuation_source_review_save: ContinuationSourceReviewSaveInputSchema, video_feedback_save: VideoFeedbackSaveInputSchema, video_adopt: VideoAdoptInputSchema,
    video_revision_save: VideoRevisionSaveInputSchema, video_revision_review_save: VideoRevisionReviewSaveInputSchema,
    film_readiness: FilmReadinessInputSchema, film_export_read: FilmExportReadInputSchema, film_export_submit: FilmExportSubmitInputSchema,
    film_export_cancel: FilmExportCancelInputSchema, film_export_retry: FilmExportRetryInputSchema };
  const toolsDirectory = join(directory, 'tools'); await mkdir(toolsDirectory); const tools: string[] = [];
  for (const [name, schema] of Object.entries(toolSchemas)) {
    await writeFile(join(toolsDirectory, `${name}.json`), JSON.stringify(schema, null, 2) + '\n'); tools.push(`- ${name}：[完整输入参数](contracts/tools/${name}.json)`);
  }
  await writeFile(join(skillDirectory, 'references', 'contracts.md'), [
    '# 保存字段参考',
    '',
    '由此接入包对应的 contracts 自动生成。宿主展示的工具 Schema 被截断时，只读取本轮需要的类型文件，无需查找应用源码。运行时工具契约及校验结果优先；版本不一致时重新导出接入包。',
    '',
    '下列文件为 entity_create / entity_replace 的完整 payload Schema，required 列出必填字段。entity_update 使用 changes，保留同一 entityType，data 只提交本轮改变的字段；不要据完整 payload 的必填项覆盖未修改内容。',
    '',
    ...entries,
    '',
    '- 图谱断言：[claim 字段](contracts/claim.json)，用于 claim_create / claim_replace。',
    '',
    '以下每个文件对应 changes_commit.operations 中的一个完整操作，包含 action、引用和 payload / changes / claim 等外层结构。不要把对象字段直接平铺到操作上；只读取本轮使用的操作。',
    '',
    ...operations,
    '',
    '以下文件是分集、连续性、素材复用、声音、工作流、队列及成片工具的正式输入 Schema。只按当前动作读取；运行时发现结果优先，不能自行填写通过标记或改写工作流。',
    '',
    ...tools,
    '',
  ].join('\n'));
}
