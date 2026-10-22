import * as Styles from '@narrativeos/contracts/styles';
import { GlobalWorkflowReadInputSchema, GlobalWorkflowReadOutputSchema, GlobalWorkflowRegisterInputSchema, GlobalWorkflowPublishInputSchema, GlobalWorkflowDefaultInputSchema, GlobalWorkflowCheckInputSchema, GlobalWorkflowWriteOutputSchema } from '@narrativeos/contracts/production/workflows';
import { RecommendedWorkflowReadInputSchema, RecommendedWorkflowReadOutputSchema, RecommendedWorkflowSelectInputSchema, RecommendedWorkflowFileInputSchema, RecommendedWorkflowFileOutputSchema } from '@narrativeos/contracts/production/recommended-workflows';
import { AutoDLReadInputSchema, AutoDLSettingsOutputSchema, AutoDLPowerInputSchema, AutoDLPowerOutputSchema,
  AutoDLApplicationCheckInputSchema, AutoDLApplicationCheckOutputSchema, AutoDLCreateInputSchema, AutoDLCreateOutputSchema,
  AutoDLCreateStatusInputSchema, AutoDLCreateReadInputSchema, AutoDLCreateReadOutputSchema } from '@narrativeos/contracts/configuration/autodl';
import { CreativeReviewReadInputSchema, CreativeReviewReadOutputSchema, CreativeReviewSaveInputSchema, CreativeReviewDecisionSaveInputSchema, CreativeRevisionSaveInputSchema, CreativeRecheckSaveInputSchema, CreativeReviewWriteOutputSchema } from '@narrativeos/contracts/reviews';
import { NovelSourceImportInputSchema, NovelSourceImportOutputSchema } from '@narrativeos/contracts/development/import';
import { VersionsListInputSchema, VersionsListOutputSchema, VersionsCompareInputSchema, VersionsCompareOutputSchema } from '@narrativeos/contracts/versions';
import { inputError } from './input-error.js';
import { BusinessError, Value, type Static, type TObject } from '@narrativeos/contracts/common';
import { ProjectCreateInputSchema, ProjectCreateOutputSchema, ProjectListInputSchema, ProjectListOutputSchema, ProjectOpenInputSchema, ProjectOpenSchema,
  ProjectCoverReadInputSchema, ProjectCoverStateSchema, ProjectCoverImportInputSchema, ProjectCoverSetInputSchema, ProjectCoverWriteOutputSchema } from '@narrativeos/contracts/projects';
import { DecisionReadInputSchema, DecisionOutputSchema } from '@narrativeos/contracts/decisions';
import type { Application, ExecutionContext } from '../create-application.js';
import { authorize } from '../access/authorize.js';
import { ChangesCommitInputSchema, ChangesCommitOutputSchema, ContentReadInputSchema, ContentReadOutputSchema, ImpactInputSchema, ImpactOutputSchema } from '@narrativeos/contracts/changes';
import { GraphReadInputSchema, GraphReadOutputSchema } from '@narrativeos/contracts/changes';
import { SeriesContextInputSchema, SeriesContextOutputSchema } from '@narrativeos/contracts/series/read';
import { ScriptOutlineInputSchema, ScriptOutlineOutputSchema } from '@narrativeos/contracts/script';
import { ContinuityReportInputSchema, ContinuityReportOutputSchema } from '@narrativeos/contracts/continuity';
import { OntologyUpgradePreviewInputSchema, OntologyUpgradePreviewOutputSchema } from '@narrativeos/contracts/ontology';
import { AssetLibraryReadInputSchema, AssetLibraryReadOutputSchema, AssetLibraryReuseObjectSchema, AssetLibraryReuseOutputSchema } from '@narrativeos/contracts/library';
import { MediaReadInputSchema, MediaReadOutputSchema, LookSaveInputSchema, RequirementSaveInputSchema,
  ImagePromptSaveInputSchema, AssetImportInputSchema, AssetAdoptInputSchema, AssetReviewInputSchema, MediaWriteOutputSchema,
  ImagePrepareInputSchema, ImagePrepareOutputSchema, ImagePreviewInputSchema, ImagePreviewOutputSchema } from '@narrativeos/contracts/media';
import { StudioReadInputSchema, StudioReadOutputSchema, VisualSubjectSaveInputSchema, VisualPromptSaveInputSchema,
  VisualImportInputSchema, VisualAdoptInputSchema, VisualReviewInputSchema, StudioWriteOutputSchema } from '@narrativeos/contracts/studio';
import { ProductionReadInputSchema, ProductionReadOutputSchema, ShotSaveInputSchema, SpatialLayoutSaveInputSchema, VideoPromptSaveInputSchema, VideoPromptDeleteInputSchema,
  WorkflowRegisterInputSchema, VideoPlanSaveInputSchema, VideoJobSubmitInputSchema, VideoJobCancelInputSchema,
  VideoJobRetryInputSchema, VideoFeedbackSaveInputSchema, VideoAdoptInputSchema, SequenceSaveInputSchema,
  ReferenceMediaImportInputSchema, ProductionWriteOutputSchema, WorkflowCheckInputSchema, WorkflowCheckOutputSchema } from '@narrativeos/contracts/production';
import { VoiceIdentityReadInputSchema, VoiceIdentityReadOutputSchema, VoiceIdentitySaveInputSchema, ReferenceMediaReuseInputSchema } from '@narrativeos/contracts/production';
import { GenerationServerReadInputSchema, GenerationServerCatalogSchema } from '@narrativeos/contracts/configuration';
import { TaskReadInputSchema, TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import { VideoBatchSubmitInputSchema, VideoBatchCancelInputSchema } from '@narrativeos/contracts/production';
import { FilmReadinessInputSchema, FilmReadinessOutputSchema, FilmExportSubmitInputSchema, FilmExportCancelInputSchema, FilmExportRetryInputSchema, FilmExportReadInputSchema, FilmExportReadOutputSchema } from '@narrativeos/contracts/films';
import { FilmPreviewSubmitInputSchema, FilmPreviewReadOutputSchema } from '@narrativeos/contracts/films';
import { VideoInspectInputSchema, VideoInspectOutputSchema } from '@narrativeos/contracts/production/inspection';
import { LatentInspectInputSchema, LatentInspectOutputSchema, ContinuationSourceReviewSaveInputSchema } from '@narrativeos/contracts/production';
import { VideoRevisionSaveInputSchema, VideoRevisionReviewSaveInputSchema } from '@narrativeos/contracts/production/reviews';
import { AssetSemanticsReadInputSchema, AssetSemanticsReadOutputSchema, AssetSemanticsSaveInputSchema, AssetSemanticsWriteOutputSchema,
  AssetSemanticSearchInputSchema, AssetSemanticSearchOutputSchema } from '@narrativeos/contracts/library/semantics';
export interface BinaryContent { bytes: Uint8Array; mimeType: string }
export interface Capability {
  name: string; path: string; description: string; inputSchema: TObject; outputSchema: TObject;
  permission: 'read' | 'write'; readOnly: boolean; idempotent: boolean; external: boolean; destructive?: boolean;
  invoke(input: unknown, context: ExecutionContext): Promise<Record<string, unknown>>;
  readBinary?: (input: unknown, context: ExecutionContext, output: Record<string, unknown>) => Promise<BinaryContent | BinaryContent[]>;
}
function define<I extends TObject, O extends TObject>(definition: Omit<Capability, 'invoke' | 'inputSchema' | 'outputSchema' | 'readBinary'> & {
  inputSchema: I; outputSchema: O; run(input: Static<I>, context: ExecutionContext): Static<O> | Promise<Static<O>>;
  readBinary?: (input: Static<I>, context: ExecutionContext, output: Static<O>) => Promise<BinaryContent | BinaryContent[]>;
}): Capability {
  const { run, readBinary, ...metadata } = definition;
  return { ...metadata, async invoke(input, ctx) {
    authorize(ctx, metadata.permission);
    if (!Value.Check(metadata.inputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: inputError(metadata.inputSchema, input), retryable: false });
    const output = await run(input, ctx);
    if (!Value.Check(metadata.outputSchema, output)) throw new BusinessError({ code: 'INTERNAL_ERROR', message: '服务返回格式异常，请稍后重试。', retryable: true });
    return output as Record<string, unknown>;
  }, ...(readBinary ? { async readBinary(input: unknown, ctx: ExecutionContext, output: Record<string, unknown>) {
    authorize(ctx, metadata.permission);
    if (!Value.Check(metadata.inputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: inputError(metadata.inputSchema, input), retryable: false });
    return readBinary(input as Static<I>, ctx, output as Static<O>);
  } } : {}) };
}
export function createCapabilities(application: Application): readonly Capability[] {
  const media = application.media;
  const studio = application.studio;
  const production = application.production;
  const library = application.library;
  const films = production?.films;
  return [
    define({ name: 'style_library_read', path: '/api/styles/list', description: '浏览画面与创作风格；按类别、关键词、收藏或个人库筛选。列表仅摘要，详情需 style_read；封面只供展示，不作生成参考。', inputSchema: Styles.StyleListInputSchema, outputSchema: Styles.StyleListOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.styles.list }),
    define({ name: 'style_read', path: '/api/styles/read', description: '读取准确版本风格，包括人物、场景、道具、对白与分镜示例。内容是创作参考，不覆盖用户委托和项目生产约束。', inputSchema: Styles.StyleReadInputSchema, outputSchema: Styles.StyleReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.styles.read }),
    define({ name: 'style_save', path: '/api/styles/save', description: '新建或编辑个人风格；编辑追加版本。内置项另存时省略 styleRef。可上传展示封面；省略保留，null清除。需要全局写权限。', inputSchema: Styles.StyleSaveInputSchema, outputSchema: Styles.StyleWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.styles.save }),
    define({ name: 'style_favorite_set', path: '/api/styles/favorite', description: '收藏或取消收藏共享风格，不应用到作品。', inputSchema: Styles.StyleFavoriteInputSchema, outputSchema: Styles.StyleWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.styles.favorite }),
    define({ name: 'style_archive_set', path: '/api/styles/archive', description: '归档或恢复个人风格。保留所有版本及作品中已经选择的快照。', inputSchema: Styles.StyleArchiveInputSchema, outputSchema: Styles.StyleWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.styles.archive }),
    define({ name: 'style_project_read', path: '/api/styles/project/read', description: '读取作品正式版本选定的画面与创作风格、个别调整和结果关联；后续美术、对白、分镜及视频提示应按需读取。空选择不推断默认画风。', inputSchema: Styles.StyleProjectReadInputSchema, outputSchema: Styles.StyleProjectReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.styles.projectRead }),
    define({ name: 'style_apply', path: '/api/styles/apply', description: '按用户明确选择保存作品风格到正式研发方向，冻结准确库版本并记录图谱来源。selection=null取消该类选择，resultRefs显式关联受此方向影响的正文；不重写正文、不改旧素材、视频或工作流。', inputSchema: Styles.StyleApplyInputSchema, outputSchema: ChangesCommitOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.styles.apply }),
    define({ name: 'style_preview', path: '/api/styles/preview', description: '查看风格展示封面，返回真实图片；不是人物、场景或视频生成参考。', inputSchema: Styles.StylePreviewInputSchema, outputSchema: Styles.StylePreviewOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.styles.previewRead, readBinary: (input, ctx) => application.styles.preview(input, ctx) }),
    ...(application.autodl ? [
      define({ name: 'compute_status', path: '/api/autodl/status', description: '检查网页已绑定的 AutoDL 实例状态与空闲关机监控，不开机、不计费、不返回 Token；实例运行不等于 ComfyUI 已就绪。', inputSchema: AutoDLReadInputSchema, outputSchema: AutoDLSettingsOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: true, run: (_input, ctx) => application.autodl!.refresh(ctx) }),
      define({ name: 'compute_power', path: '/api/autodl/power', description: '对网页已绑定的 AutoDL 实例开机或关机。start 开始计费，仅在用户授权使用算力、生成准备完成后调用；stop 检查本机任务和远端队列。回执只表示请求已发送，随后用 compute_status 核对；未知状态不盲目重发。不创建或释放实例。', inputSchema: AutoDLPowerInputSchema, outputSchema: AutoDLPowerOutputSchema, permission: 'write', readOnly: false, idempotent: false, external: true, run: application.autodl.power }),
      define({ name: 'compute_application_check', path: '/api/autodl/application/check', description: '只读核对指定实例实际应用ID与版本是否匹配准确推荐资源。读取不创建或开机；版本相同仍须检查真实工作流、节点和模型，不代表候选声画质量通过。', inputSchema: AutoDLApplicationCheckInputSchema, outputSchema: AutoDLApplicationCheckOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: true, run: application.autodl.applicationCheck }),
      define({ name: 'compute_instance_create', path: '/api/autodl/instances/create', description: '按用户明确的创建与按量计费授权创建固定版本推荐应用实例。明确GPU规格、数量、地区及系统盘扩容；应用版本由发行资源固定，不使用latest。意图先持久化，未知响应不重发；同一请求重放只读取原结果。不开关已有实例，不释放实例。', inputSchema: AutoDLCreateInputSchema, outputSchema: AutoDLCreateOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: application.autodl.instanceCreate }),
      define({ name: 'compute_creation_status', path: '/api/autodl/creation/status', description: '对账已保存的实例创建请求，按唯一请求标记和准确应用版本查找实际实例；服务重启和响应丢失后使用本动作，不重发创建。不唯一、分页未覆盖或暂未找到时继续保留未确认记录。', inputSchema: AutoDLCreateStatusInputSchema, outputSchema: AutoDLCreateOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: true, run: application.autodl.creationStatus }),
      define({ name: 'compute_creation_read', path: '/api/autodl/creation/read', description: '读取最近20项实例创建意图、准确应用版本及已确认结果，total明确总记录数。读取不发送创建或开机请求，不返回供应商凭证或内部对账标记。', inputSchema: AutoDLCreateReadInputSchema, outputSchema: AutoDLCreateReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.autodl.creationRequestsRead }),
    ] : []),
    define({ name: 'creative_review_read', path: '/api/reviews/read', description: '分页读取故事、剧本、镜头与剪辑的审读意见、取舍、返修和复查。current只表示稿件版本仍一致，不代表质量通过；翻页沿用catalogVersion与nextCursor。', inputSchema: CreativeReviewReadInputSchema, outputSchema: CreativeReviewReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.creativeReviewRead }),
    define({ name: 'creative_review_save', path: '/api/reviews/save', description: '保存客户端或用户对准确稿件版本的具体观察、依据、建议和审读范围。可引用场次blockRef及原文excerpt；不改稿、不评分、不采用。', inputSchema: CreativeReviewSaveInputSchema, outputSchema: CreativeReviewWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.creativeReviewSave }),
    define({ name: 'creative_review_decision_save', path: '/api/reviews/decision/save', description: '记录对审读意见的接受、暂缓或拒绝及理由，保留分歧。记录不改正文，不代表修改完成或质量通过，来源不能冒充用户。', inputSchema: CreativeReviewDecisionSaveInputSchema, outputSchema: CreativeReviewWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.creativeReviewDecisionSave }),
    define({ name: 'creative_revision_save', path: '/api/reviews/revision/save', description: '关联同一原稿版本的具体问题与实际已改的新稿版本，记录修改说明。先用原有写作或镜头接口完成授权修改；本工具只关联，不改稿或推进生成。', inputSchema: CreativeRevisionSaveInputSchema, outputSchema: CreativeReviewWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.creativeRevisionSave }),
    define({ name: 'creative_recheck_save', path: '/api/reviews/recheck/save', description: '对返修的准确新稿版本逐条保存解决、仍存在、不确定或未检查，并记录新问题。允许部分复查；结论只属于该版本，不自动采用或给新版继承通过状态。', inputSchema: CreativeRecheckSaveInputSchema, outputSchema: CreativeReviewWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.creativeRecheckSave }),
    ...(application.inspections ? [define({ name: 'video_inspect', path: '/api/production/video/inspect', description: '读取已保存视频的实际时长、帧率及原声音轨，按 frameTimes 提取最多8帧；可选 audio 指定起点和最多30秒原音。空 frameTimes 可先只查元数据。不生成、不调速、不替换声音。MCP 返回对应图片与 WAV 音频；宿主不支持听音频时说明限制，不能凭元数据声称听过。HTTP 返回同一元数据，文件经鉴权 /api/production/inspection/:inspectionRef/:sha256?scopeRef=...&jobRef=... 读取。缓存可重建，结论由客户端审看后保存。', inputSchema: VideoInspectInputSchema, outputSchema: VideoInspectOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.inspections.videoInspect,
      readBinary: async (input, ctx, output) => Promise.all(output.artifacts.map(row => application.inspections!.inspectionFileRead(input.scopeRef, input.jobRef, output.inspectionRef, row.sha256, ctx))) })] : []),
    define({ name: 'novel_source_import', path: '/api/novels/import', description: '原样导入已取得的小说纯文本，保存导入批次、容量片段顺序和原文位置，原子返回来源引用。单次最多一百万字符；不划分剧情、不生成剧本、不抓取网址。', inputSchema: NovelSourceImportInputSchema, outputSchema: NovelSourceImportOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.novelSourceImport }),
    ...(films ? [
      define({ name: 'film_readiness', path: '/api/films/readiness', description: '检查本机成片渲染工具与中文字幕字体；返回实际工具版本。不代表素材质量或导出已通过。', inputSchema: FilmReadinessInputSchema, outputSchema: FilmReadinessOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: films.filmReadiness }),
      define({ name: 'film_export_read', path: '/api/films/read', description: '读取指定作品的后台成片导出状态、实际成片信息和旧剪辑版本复核提示；读取不开始导出。', inputSchema: FilmExportReadInputSchema, outputSchema: FilmExportReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: films.filmExportRead }),
      define({ name: 'film_preview_read', path: '/api/films/preview/read', description: '读取讨论用组装预览、准确素材原声来源及缺段时间点。缺段保留带文字黑场，原声仅取已明确选择视频；不自动采用候选或判断质量。', inputSchema: FilmExportReadInputSchema, outputSchema: FilmPreviewReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: films.filmPreviewRead }),
      define({ name: 'film_preview_submit', path: '/api/films/preview/submit', description: '按准确已保存剪辑顺序一键持久组装本机讨论预览，使用已选择的成功视频及入点，缺段带文字黑场占位；只保留视频素材原声，声音意图和试读不冒充原声。不选择最新候选、不生成缺段、不改正式剪辑或采用状态，原始文件和质量反馈保留。', inputSchema: FilmPreviewSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmPreviewSubmit }),
      define({ name: 'film_export_submit', path: '/api/films/submit', description: '将当前已复核剪辑方案和明确画幅、帧率保存为后台导出，format 默认 mp4，也可指定 otio_bundle 剪辑工程。固定时间轴、字幕、图文及真实音轨，立即返回 exportRef；不生成缺失视频，不将声音线索合成音轨。工程含独立轨道、相对素材、SRT、透明文字图层及原文，原声增益已写入 WAV；不是剪辑软件原生标题。文件通过 /api/films/files/:exportRef?scopeRef=... 预览或下载。', inputSchema: FilmExportSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmExportSubmit }),
      define({ name: 'film_export_cancel', path: '/api/films/cancel', description: '取消指定成片导出，保留记录；后台停止本次渲染，不影响视频生成任务或其他导出。', inputSchema: FilmExportCancelInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmExportCancel }),
      define({ name: 'film_export_retry', path: '/api/films/retry', description: '为失败或取消的成片创建新导出，保留原尝试。原剪辑已有新版或依赖待复核时先确认并保存，不借旧引用导出新版。', inputSchema: FilmExportRetryInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmExportRetry }),
    ] : []),
    define({ name: 'task_read', path: '/api/tasks/read', description: '读取有权限作品与分支的视频生成、成片及剪辑工程任务，按作品、类型、状态、服务器或逐字检索筛选。返回固定版本分页、可取得的真实耗时、取消/重试是否可用及视频采用状态；云端等待与生成未拆分时合并，导出仅记录累计耗时且明确未分步骤。服务器和批次筛选仅返回相应生成任务。读取不触发生成。', inputSchema: TaskReadInputSchema, outputSchema: TaskReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.taskRead }),
    ...(library ? [
      define({ name: 'asset_semantics_read', path: '/api/assets/semantics/read', description: '读取素材语义索引基线、客户端保存的内容描述与概念、向量模型信息及过期状态；不返回整段向量、不分析文件。先读取真实图片或视频并由客户端 LLM 描述，再保存索引。索引是检索辅助，不成为故事事实或质量结论。', inputSchema: AssetSemanticsReadInputSchema, outputSchema: AssetSemanticsReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: library.assetSemanticsRead }),
      define({ name: 'asset_semantics_save', path: '/api/assets/semantics/save', description: '保存外部客户端对真实素材的语义描述与概念，绑定候选、文件哈希和来源版本。expectedLibraryRevision 来自 asset_semantics_read，expectedSourceRevision 来自 asset_library_read；可选 embedding 必须由真实嵌入能力提供，声明准确模型及版本，不能由聊天模型编造数值。更新追加索引版本；不调用模型、不自动采用、不改变设定。', inputSchema: AssetSemanticsSaveInputSchema, outputSchema: AssetSemanticsWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: library.assetSemanticsSave }),
      define({ name: 'asset_library_search', path: '/api/assets/library/search', description: '按意义找素材：客户端 LLM 先理解用户意图，method=concepts 传提炼的概念及必要同义表达，再审看和判断返回素材；服务只匹配已保存的语义描述。具备真实嵌入能力时 method=embedding 传同一模型/版本/维数的查询向量，按余弦相似度检索；不可编造向量或把相似度当质量分数。query 仅保存本次意图供目录核对，不会被服务自动解析。仅返回有权限、索引有效且适用本次方法的素材；coverage 明确漏检、过期和未索引范围，结果为空不等于素材不存在。翻页固定 catalogVersion 与同一查询。', inputSchema: AssetSemanticSearchInputSchema, outputSchema: AssetSemanticSearchOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: library.assetSemanticSearch }),
      define({ name: 'asset_library_read', path: '/api/assets/library/read', description: '检索当前连接可读取的所有作品素材，包括人物、场景、道具、分镜图、音视频参考及生成视频。支持类型、作品和文字筛选；分页固定目录版本，目录变化须重新读取。返回候选、采用及复核状态，不进行语义检索或自动采用。', inputSchema: AssetLibraryReadInputSchema, outputSchema: AssetLibraryReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: library.assetLibraryRead }),
      define({ name: 'asset_library_reuse', path: '/api/assets/library/reuse', description: '将有读取权限的来源图片复用为目标作品指定用途的新候选，保存来源作品、状态版本与说明。人物须匹配图片用途，场景、道具、分镜须匹配设计类型；来源与目标需要有效版本且不待复核。targetKind=character 时填 requirementRef、expectedMediaRevision；studio 时填 subjectRef、expectedStudioRevision；两组字段不可混用。不自动采用。', inputSchema: AssetLibraryReuseObjectSchema, outputSchema: AssetLibraryReuseOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: library.assetLibraryReuse }),
    ] : []),
    define({ name: 'continuity_report_read', path: '/api/script/continuity/read', description: '读取固定版本中的相关显式断言、分集范围、来源引用与覆盖情况，供客户端 LLM 审读。reviewState 仅表示关联版本是否变化，不表示内容通过、相容或冲突。未覆盖的正文需要按需读取；支持分页与范围筛选。',
      inputSchema: ContinuityReportInputSchema, outputSchema: ContinuityReportOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.continuityReportRead }),
    define({ name: 'series_context_read', path: '/api/series/context', description: '按固定版本组织 IP、季度、分集、人物状态、伏笔与明确上下文引用。focusRef 限定创作范围，includeRefs 补充客户端指定记录；分页保持相同筛选及 revision。共享 IP 在 sharedBible 中给出有权限来源的固定版本，另按其 scopeRef/revision/focusRef 读取，不自动同步。报告不推断人物当前状态、不编写剧情、不判断语义正确。', inputSchema: SeriesContextInputSchema, outputSchema: SeriesContextOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.seriesContextRead }),
    define({ name: 'script_outline_read', path: '/api/script/outline', description: '按集数分页读取分集目录、外部客户端已存概要、场次数和未分集数量。翻页固定 revision；用 context_read.episodeRef 读取一集的场次，relatedToRef 读取人物或故事线的显式关联，query 逐字检索正文。不自动生成摘要，不把集内顺序当作故事时间。',
      inputSchema: ScriptOutlineInputSchema, outputSchema: ScriptOutlineOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.scriptOutlineRead }),
    define({ name: 'ontology_upgrade_preview', path: '/api/ontology/upgrade/preview', description: '只读查看当前作品能否采用服务已安装的新版本体及新增类型、关系。实际升级通过 changes_commit 的独立 ontology_upgrade 操作显式提交，形成新修订；不修改旧快照。',
      inputSchema: OntologyUpgradePreviewInputSchema, outputSchema: OntologyUpgradePreviewOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.ontologyUpgradePreview }),
    ...(production ? [
      define({ name: 'latent_inspect', path: '/api/production/latent/inspect', description: '只读核对准确生成候选的潜空间归档、SHA256、联合音画形状、原生时钟与执行图来源。返回 available/missing/unsupported/corrupt 及续接谱系，不返回二进制、不选择最新候选、不生成或判定质量。结束点属于原始候选素材；源变化需另行复核。', inputSchema: LatentInspectInputSchema, outputSchema: LatentInspectOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.latentInspect }),
      define({ name: 'continuation_source_review_save', path: '/api/production/continuation/source/review', description: '保存客户端对准确续接目标版本、来源候选及潜空间哈希的明确复用或拒绝决定和观察理由。仅解除该目标的旧源变更复核提示；源依赖或目标版本改变后复用决定失效。技术文件、时钟、哈希校验始终执行，不全局通过、不采用、不生成。', inputSchema: ContinuationSourceReviewSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.continuationSourceReviewSave }),
      define({ name: 'video_revision_save', path: '/api/production/video/revision/save', description: '将已保存的视频问题关联到一份准确版本的返修方案，记录具体修改意图。feedbackRefs 来自 production_read；targetPlanRef 与 expectedPlanVersion 来自已保存方案。保存不提交任务、不改变工作流，不要求每个问题立即解决。', inputSchema: VideoRevisionSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoRevisionSave }),
      define({ name: 'video_revision_review_save', path: '/api/production/video/revision/review', description: '审看返修方案产生的真实候选后，逐条记录 resolved/persists/uncertain/not_checked 与观察依据。candidateJobRef 必须匹配返修的准确方案版本；可提供 video_inspect 得到的 inspectionRef 保存声画抽取依据，时间点属于新候选。支持部分复查；未记录的问题继续待查。软件仅验证引用、文件及版本，不评价内容或自动采用；结论不会迁移到其他候选或新版方案。', inputSchema: VideoRevisionReviewSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoRevisionReviewSave }),
      define({ name: 'video_batch_submit', path: '/api/production/batch/submit', description: '将同一作品1至50项方案和明确来源依赖原子入队，items固定planRef、expectedPlanVersion及可选serverRef。executionOrder默认ordered；unordered不越过潜空间来源。latent_continuation草稿可显式填写continuationFrom：source指定已知job或本批更早itemIndex，sourceEnd=artifact_end及真实slotId、contextSeconds、新内容范围和说明；不填假哈希。前项成功完整回收后，后台核对AV归档并保存准确绑定版本再自动提交；前项失败、取消、归档异常或版本变化停止依赖项，不独立降级、不自动选最新候选或采用。顺序本身仍不提供潜空间。整批核对权限、版本、工作流、参考和15秒上限；关闭聊天/网页或服务重启仍恢复队列，未知提交先对账。', inputSchema: VideoBatchSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoBatchSubmit }),
      define({ name: 'video_batch_cancel', path: '/api/production/batch/cancel', description: '取消一个已保存批次中尚未结束的任务，保留已完成结果和原任务历史。本地队列直接取消，云端只逐项请求定向取消，未知提交仍先对账；不停止其他批次或服务器任务。', inputSchema: VideoBatchCancelInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoBatchCancel }),
      define({ name: 'generation_server_read', path: '/api/production/servers/read', description: '读取已配置算力服务器、启用状态、默认选择和并发上限。供原工作流检查或视频提交显式选择 serverRef；读取不连接云端。配置变化不转移已提交任务，未知提交占用容量并先对账。', inputSchema: GenerationServerReadInputSchema, outputSchema: GenerationServerCatalogSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: (_input, ctx) => production.generationServerRead(ctx) }),
      define({ name: 'voice_identity_read', path: '/api/production/voices/read', description: '读取作品或指定人物的声音身份、版本、真实参考音频引用及人物变更后的复核状态。不生成或分析声音，不把身份保存当作声音质量通过。', inputSchema: VoiceIdentityReadInputSchema, outputSchema: VoiceIdentityReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.voiceIdentityRead }),
      define({ name: 'voice_identity_save', path: '/api/production/voices/save', description: '为当前人物保存用户或外部客户端确定的声音说明与参考音频；修订保留声音身份引用并新增版本。参考可暂缺；视频执行时只能绑定原工作流已声明的音频槽，显式传 voiceRef 与 assetRef；身份或人物版本变化要求复核依赖方案。', inputSchema: VoiceIdentitySaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.voiceIdentitySave }),
      define({ name: 'reference_media_reuse', path: '/api/production/reference/reuse', description: '将可读取作品中的参考音视频，或 sourceCollection=generated 的已保存生成 MP4（可来自旧方案，记录sourceNeedsReview，客户端按使用说明复核） 复用为目标作品参考。生成来源须同时提供 sourceJobRef 与输出 sourceAssetRef；支持16MB以内 MP4，不自动转码。固定来源目录版本、校验和使用说明；供声音身份或已导入工作流参考槽选择。不改变工作流、不自动采用、绑定或生成。', inputSchema: ReferenceMediaReuseInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.referenceMediaReuse }),
      define({ name: 'global_workflow_read', path: '/api/workflows/global/read', description: '读取全局视频工作流库及默认项，返回已导入原始API图的输入映射摘要和库版本。全局项可直接供各作品方案使用；默认项只用于未明确指定工作流的新方案。', inputSchema: GlobalWorkflowReadInputSchema, outputSchema: GlobalWorkflowReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.globalWorkflows.read }),
      define({ name: 'recommended_workflow_read', path: '/api/workflows/recommended/read', description: '读取团队发布的推荐应用固定版本及配套原始API图、映射版本和指纹；不创建实例、不登记或改默认。应用适配记录不代表候选声画质量通过。', inputSchema: RecommendedWorkflowReadInputSchema, outputSchema: RecommendedWorkflowReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.globalWorkflows.recommendedRead }),
      define({ name: 'recommended_workflow_select', path: '/api/workflows/recommended/select', description: '按用户明确选择，将团队固定版本配套原图和映射登记到全局库。setDefault 明确是否设为默认；原图从发行资源读取，客户端不上传或伪造推荐来源。不创建或开机计费。', inputSchema: RecommendedWorkflowSelectInputSchema, outputSchema: GlobalWorkflowWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.globalWorkflows.recommendedSelect }),
      define({ name: 'recommended_workflow_file_read', path: '/api/workflows/recommended/file/read', description: '显式读取指定推荐资源版本的原始API JSON或配套映射原文及SHA256，用于下载和独立核对；不改图或登记工作流。普通目录读取不附带原图。', inputSchema: RecommendedWorkflowFileInputSchema, outputSchema: RecommendedWorkflowFileOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.globalWorkflows.recommendedFile }),
      define({ name: 'global_workflow_register', path: '/api/workflows/global/register', description: '把用户提供的原始ComfyUI API文件及真实输入映射保存到全局库；不改图。expectedLibraryRevision来自global_workflow_read。setDefault仅在用户要求统一默认时设为true。重新映射保留所有历史版本，不覆盖已提交任务。项目受限连接不能修改全局库。', inputSchema: GlobalWorkflowRegisterInputSchema, outputSchema: GlobalWorkflowWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.globalWorkflows.register }),
      define({ name: 'global_workflow_publish', path: '/api/workflows/global/publish', description: '将作品已有的准确版本工作流共享到全局库，完整保留原图、文件来源与映射；不删除作品原项。库版本来自global_workflow_read，作品引用和版本来自production_read。setDefault可按用户委托设为true；不提交生成。', inputSchema: GlobalWorkflowPublishInputSchema, outputSchema: GlobalWorkflowWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.globalWorkflows.publish }),
      define({ name: 'global_workflow_default_set', path: '/api/workflows/global/default', description: '设置全局默认视频工作流；workflowRef=null清除默认。只影响未明确选图的新方案，作品显式选图及旧任务保留原版本。修改需要全局写入权限及准确库版本。', inputSchema: GlobalWorkflowDefaultInputSchema, outputSchema: GlobalWorkflowWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.globalWorkflows.setDefault }),
      define({ name: 'global_workflow_check', path: '/api/workflows/global/check', description: '检查全局工作流与所选真实服务器的节点和模型兼容性；不开机、不提交任务、不修改原图。兼容不代表声画质量通过。', inputSchema: GlobalWorkflowCheckInputSchema, outputSchema: WorkflowCheckOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: true, run: production.globalWorkflows.check }),
      define({ name: 'production_read', path: '/api/production/read', description: '读取镜头、视频提示词、导入工作流、参考图执行方案和后台视频任务。pacingSummaries 仅统计已保存的可选内容秒点，不评价节奏或质量、不限制生成；未标注区间不代表没有内容。节奏由外部创作 Agent 结合剧情、试读与实片决定。任务状态持续保存在服务中，提交后无需让 AI 等待；网页也会定时刷新。',
        inputSchema: ProductionReadInputSchema, outputSchema: ProductionReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.productionRead }),
      define({ name: 'workflow_check', path: '/api/production/workflow/check', description: '只读检查已导入工作流对应服务器的节点、固定模型选项、必需输入和节点连线。不安装节点、不下载模型、不修改图、不提交生成。清单检查通过不能证明运行性能或视频质量。',
        inputSchema: WorkflowCheckInputSchema, outputSchema: WorkflowCheckOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: true, run: production.workflowCheck }),
      define({ name: 'shot_save', path: '/api/production/shot/save', description: '基于已保存场次段落设计一个镜头，记录动作、运镜、时长、出场人物以及道具／场景／分镜图的视觉设计引用。修订复用 shotRef；不自动撰写剧本。',
        inputSchema: ShotSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.shotSave }),
      define({ name: 'spatial_layout_save', path: '/api/production/layout/save', description: '为已保存地点记录镜头间必须保持的空间事实，例如床头、枕头、门与人物起始朝向。修订复用 layoutRef；shot_save 用 spatialLayoutRef 绑定当前版本，地点或布局变更会标记镜头及视频方案待复核。',
        inputSchema: SpatialLayoutSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.spatialLayoutSave }),
      define({ name: 'sequence_save', path: '/api/production/sequence/save', description: '保存有序剪辑方案：每段时长、真实视频素材入点、待制作镜头、黑场与声音线索。postProduction 可明确保存定时字幕、文字卡、正式图片叠加、真实音频入点/时长/增益和原声增益；仅绑定本作品有效素材，不生成音轨。后期未提供时保留已有内容，空列表显式清除。保存不会提交生成或导出任务。',
        inputSchema: SequenceSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.sequenceSave }),
      define({ name: 'video_prompt_save', path: '/api/production/prompt/save', description: '保存外部 AI 为具体镜头写的视频执行提示词，绑定镜头版本。动作、站位、机位与对白用文字表达；图片参考仅用独立人物、道具和无人场景，禁止人物构图、分镜或抽帧条件。改镜头后先复核提示词。',
        inputSchema: VideoPromptSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoPromptSave }),
      define({ name: 'video_prompt_delete', path: '/api/production/prompt/delete', description: '删除本作品的一条视频提示词及其全部编辑版本。当前列表不再显示，关联旧方案不能再次生成；历史执行记录与已有视频保留追溯。未完成任务仍在使用时拒绝删除，不自动取消任务。',
        inputSchema: VideoPromptDeleteInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, destructive: true, external: false, run: production.videoPromptDelete }),
      define({ name: 'reference_media_import', path: '/api/production/reference/import', description: '导入真实 WAV/MP3 音频或 MP4 视频，保存文件哈希、来源与版本。可作为工作流参考，音频也可由用户在剪辑后期显式选择；不会自动替换原声。最多 16 MB，文件通过同名 HTTP API 上传以避免 Base64 进入聊天上下文；HTTP 也执行同一上限。',
        inputSchema: ReferenceMediaImportInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.referenceMediaImport }),
      define({ name: 'workflow_register', path: '/api/production/workflow/register', description: '导入用户手动提供的 ComfyUI API JSON 文件：fileName 为文件名，apiJson 为未改写的文件原文，source.kind=user。没有合适文件时先与用户确认，不自行寻找、转换、搭建或修改工作流。软件冻结原图，仅绑定已存在的提示词、参考文件及可选时长输入；模型、采样器、节点和连线不变。同一 workflowRef 只允许重映射同一原图，新图须作为另一份用户导入文件。秒数控制使用 durationControl；帧数控制还须 frameRatePort；固定时长用只读 frameRatePort/totalFramesPort 核对，单次生成上限15秒。导演台按实际槽位登记 shotPromptSlots，必要时绑定 shotPromptJoin 和镜像字段，不增删槽位。',
        inputSchema: WorkflowRegisterInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.workflowRegister }),
      define({ name: 'video_plan_save', path: '/api/production/plan/save', description: '选择用户导入的作品或全局API工作流、提示词与真实参考。图片仅用独立人物三视图、道具和无人场景，禁止人物场景合成、分镜构图、首尾／中间帧或视频抽帧输入，包括一般参考槽；不得重复、裁剪或占位凑数，不适配则报告。generationMode须在生成前明确为independent或latent_continuation；同场切镜不等于独立生成，选择续接必须有真实入口与准确continuation来源，不会静默降级。草稿允许方式或来源尚缺。workflowRef省略时使用已设置的全局默认项；expectedWorkflowVersion可核对读取版本。单次生成按动作和对白选择片长，最长15秒，不固定15秒，不用慢动作或空等补满，也不把每个剪辑镜头机械地单独生成。可将相邻节拍组织成一次原生多镜头任务：nativeTimeline 按秒绑定已有镜头和切点，连续覆盖 generationDuration，完整提示绑定首镜头；导演台则按实际 shotPromptSlots 绑定 shotPrompts，不混用或改图。pacing.beats 用片段内 startSeconds/durationSeconds 安排 dialogue、action、pause：前两类引用本方案镜头关联的同类 blockRef，对白原文来自剧本；action 写 description 起点与完成结果，pause 写 reason 剧情用途。节奏与片长由外部创作 Agent 根据剧情、动作与对白决定，不按固定秒数或覆盖率判定。秒点可省略、局部标注、重叠或重复引用；只检查记录的引用类型和时间范围是否合法，不因漏标对白、未标注区间或长停顿阻止生成。production_read.pacingSummaries 仅提供时间统计，不替代 Agent 的创作判断与实际声画验收。没有可核对时长或合适工作流时先与用户确认。',
        inputSchema: VideoPlanSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoPlanSave }),
      define({ name: 'video_job_submit', path: '/api/production/job/submit', description: '把已明确generationMode并复核实际输入的视频执行方案持久化为后台任务并立即返回 jobRef；缺方式或续接入口/来源时不提交、不自动独立生成。从 production_read 取得 planRef 和 expectedPlanVersion，版本变化时必须重新确认，不能凭旧方案引用误提交新版。无需在聊天中轮询等待；云端多图上传、提交、进度和视频回收由服务进程执行。',
        inputSchema: VideoJobSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoJobSubmit }),
      define({ name: 'video_job_cancel', path: '/api/production/job/cancel', description: '取消尚未提交云端的任务；已提交时只针对该任务请求云端定向取消，未确认停止前继续核对结果，不误停其他任务。返回后从 production_read 查看真实状态。',
        inputSchema: VideoJobCancelInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoJobCancel }),
      define({ name: 'video_job_retry', path: '/api/production/job/retry', description: '对已失败或已取消的任务创建新尝试，保留原任务记录；如果镜头、提示词、工作流或参考已变化则先复核方案。提交后立即返回新 jobRef。',
        inputSchema: VideoJobRetryInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoJobRetry }),
      define({ name: 'video_feedback_save', path: '/api/production/video/feedback', description: '对已保存的视频候选按时间点记录节奏、动作、人物质感、空间、声音或意外文字等具体问题。保留原片与提示词版本供局部返修；反馈不等于采用。',
        inputSchema: VideoFeedbackSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoFeedbackSave }),
      define({ name: 'video_adopt', path: '/api/production/video/adopt', description: '用户明确认可当前方案的一段已保存视频时记录采用及理由。先 production_read 定位 jobRef 并核对原片和反馈；旧版方案或仅有生成成功状态不能自动采用。',
        inputSchema: VideoAdoptInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoAdopt }),
    ] : []),
    ...(studio ? [
      define({ name: 'studio_read', path: '/api/studio/read', description: '读取场景、道具、分镜资产及写入基线。默认最新设计和采用；subjectRef/candidateRef 定位，includePrompts=true 读提示词，detail=full 展开历史。省略提示词不代表不存在，参见 promptCount。',
        inputSchema: StudioReadInputSchema, outputSchema: StudioReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: studio.studioRead }),
      define({ name: 'visual_subject_save', path: '/api/studio/subject/save', description: '保存道具、场景或分镜图设计。场景基准默认同一地点的无人静态2×2空间四宫格，展示不同视点而非连续动作帧；用户明确构图优先。道具关联场次，场景关联地点，分镜关联场次和段落，仅供讨论预演，不作视频图片输入；修订复用 subjectRef，AI 提案须标来源。',
        inputSchema: VisualSubjectSaveInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualSubjectSave }),
      define({ name: 'visual_prompt_save', path: '/api/studio/prompt/save', description: '为视觉设计保存客户端撰写的图片提示词和用途，绑定设计版本。场景基准正文默认写清同一地点、无人静态2×2四宫格、各格空间视点及一致布置，不写成连续帧或帧动画；用户明确构图优先。服务不改写提示词。',
        inputSchema: VisualPromptSaveInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualPromptSave }),
      define({ name: 'visual_import', path: '/api/studio/import', description: '导入真实 PNG/JPEG/WebP 图片为道具、场景或分镜图候选；客户端生成时绑定所用 promptRef。可通过同名 HTTP API 上传本机文件的 Base64，避免图片进入聊天上下文。导入不等于采用。',
        inputSchema: VisualImportInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: studio.visualImport }),
      define({ name: 'visual_adopt', path: '/api/studio/adopt', description: '用户明确认可某张道具、场景或分镜图时采用该候选。须先读取并定位候选；过期图需复核。',
        inputSchema: VisualAdoptInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualAdopt }),
      define({ name: 'visual_review', path: '/api/studio/review', description: '在剧本、设计或提示词变化后记录对旧候选的人工复核及理由。仅代表当前版本组合的核对，不自动采用。',
        inputSchema: VisualReviewInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualReview }),
    ] : []),
    ...(media ? [
      define({ name: 'asset_context_read', path: '/api/assets/context', description: '读取人物资产及写入基线。默认最新造型、需求、采用及候选；可按 lookRef/requirementRef/candidateRef 定位，includePrompts=true 读取提示词，detail=full 展开历史。省略提示词不代表没有提示词，参见 promptCount。',
        inputSchema: MediaReadInputSchema, outputSchema: MediaReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: media.mediaRead }),
      define({ name: 'image_prepare', path: '/api/assets/prepare', description: '一次原子保存人物造型、用途和提示词。人物基准默认独立一张设定板：左侧脸部特写，右侧正侧背完整全身三视图；四视图同一身份造型，不自动拆图，使用full_body/head_to_toe并把完整布局写进prompt.text；用户指定单图等用途优先。look.mode=reuse复用造型，save新建或修订；prepared返回导入引用，revision用于下一次写入。不生成、不采用。',
        inputSchema: ImagePrepareInputSchema, outputSchema: ImagePrepareOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.imagePrepare }),
      define({ name: 'character_look_save', path: '/api/assets/look/save', description: '为当前人物保存或修订一套具体造型。首次不传 lookRef；修订复用 lookRef 并形成新版本。内容须来自用户或明确标为 AI 提案，不自动采用旧图。',
        inputSchema: LookSaveInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.lookSave }),
      define({ name: 'asset_requirement_save', path: '/api/assets/requirement/save', description: '为某造型按当前制作需要保存具体图片用途：脸部、全身、侧脸、表情、服装或动作姿态；不要求凑齐固定套数。修订复用 requirementRef，关联的旧提示词和候选会显示待复核。',
        inputSchema: RequirementSaveInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.requirementSave }),
      define({ name: 'image_prompt_save', path: '/api/assets/prompt/save', description: '保存客户端或用户撰写的人物提示词，绑定人物、造型和需求版本。人物基准默认明确同张图左侧脸部特写、右侧正侧背头脚完整三视图，四视图身份造型一致，不混入剧情场景；单独脸图、表情或细节沿用真实用途和用户构图。不同用途不能共用相同正文，生成前读当前版本。',
        inputSchema: ImagePromptSaveInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.imagePromptSave }),
      define({ name: 'asset_import', path: '/api/assets/import', description: '导入真实 PNG/JPEG/WebP 图片字节并生成候选。客户端内置生成结果须关联实际使用的 promptRef；未知模型参数保持空。可通过同名 HTTP API 从本机文件编码上传，避免把整张图放进聊天上下文。导入不等于采用。',
        inputSchema: AssetImportInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: media.assetImport }),
      define({ name: 'asset_adopt', path: '/api/assets/adopt', description: '用户明确选中某张候选图时，按 requirementRef 和 candidateRef 采用这一用途的具体文件版本。复用已知候选和最新写入回执；缺少引用或基线时按候选读取。上游变化的旧候选须先复核。',
        inputSchema: AssetAdoptInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.assetAdopt }),
      define({ name: 'asset_review', path: '/api/assets/review', description: '用户核对旧候选仍符合当前人物、造型和图片用途后，记录候选在当前版本组合下的人工复核及理由。仅复核，不自动采用；设定再次变化仍需重看。',
        inputSchema: AssetReviewInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.assetReview }),
    ] : []),
    ...(media && studio ? [
      define({ name: 'image_preview', path: '/api/images/preview', description: '查看已保存的人物或道具、场景、分镜图候选原图。复用已知 assetRef，缺少时从 asset_context_read 或 studio_read 定位；kind 选 character 或 studio。返回原图及尺寸，不采用候选。',
        inputSchema: ImagePreviewInputSchema, outputSchema: ImagePreviewOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false,
        run: async (input, ctx) => {
          const { asset } = input.kind === 'character'
            ? await media.mediaFileRead(input.scopeRef, input.assetRef, ctx)
            : await studio.studioFileRead(input.scopeRef, input.assetRef, ctx);
          return { kind: input.kind, assetRef: asset.assetRef, mimeType: asset.mimeType,
            width: asset.width, height: asset.height, sizeBytes: asset.sizeBytes };
        },
        readBinary: async (input, ctx) => {
          const { asset, bytes } = input.kind === 'character'
            ? await media.mediaFileRead(input.scopeRef, input.assetRef, ctx)
            : await studio.studioFileRead(input.scopeRef, input.assetRef, ctx);
          return { bytes, mimeType: asset.mimeType };
        } }),
    ] : []),
    define({ name: 'versions_list', path: '/api/versions/list', description: '读取本分支保存历史及摘要，返回稳定 revision。翻页固定返回的 revision，并以 nextCursor 作为 before；不根据聊天记忆猜旧版本。',
      inputSchema: VersionsListInputSchema, outputSchema: VersionsListOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.versionsList }),
    define({ name: 'versions_compare', path: '/api/versions/compare', description: '比较同一分支两个保存版本的对象、断言和检查记录，分页返回前后内容及新增/移除/修改。版本引用来自 versions_list；比较不写入、不自动合并。这是已保存快照间的差异，不是恢复执行预览；历史 reviewRefs/检查结果不能预测恢复后的状态。实际恢复生成新修订、重建引用版本并重新检查，以提交结果为准。',
      inputSchema: VersionsCompareInputSchema, outputSchema: VersionsCompareOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.versionsCompare }),
    define({ name: 'graph_query', path: '/api/graph/query', description: '分页读取图谱断言，或按 entityRef 读取其关系与来源引用。context_read 的 claimsTruncated=true 时使用本工具继续读取。翻页沿用 revision 和 nextCursor；reviewRefs 中的断言来源已变化，需重新核对。',
      inputSchema: GraphReadInputSchema, outputSchema: GraphReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.graphRead }),
    define({ name: 'changes_commit', path: '/api/changes/commit', description: '原子保存客户端 LLM 编写的故事、决定、未知项和显式图谱关系。客户端结合用户原话与上下文决定内容和采用状态；软件不做语义分类或创作质量放行。保留稳定引用、对象类型、来源版本、事务、幂等与权限校验。用户决定必须引用真实用户原话来源；AI 创作来源可以用于虚构设定，不冒充用户原话。草稿可不完整；版本冲突先重新读取。恢复旧稿是新修订，保留历史并重绑关联版本。',
      inputSchema: ChangesCommitInputSchema, outputSchema: ChangesCommitOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: application.changesCommit }),
    define({ name: 'context_read', path: '/api/context/read', description: '读取指定正文及版本。默认附最多10条关联断言和本体标识；只读正文可设 claimsLimit=0，完整本体用 detail=full。claimsTotal/claimsTruncated 明确覆盖，更多关系用 graph_query 按同一 revision 分页。复用已读引用与写入回执，limit 为1–20。',
      inputSchema: ContentReadInputSchema, outputSchema: ContentReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.contentRead }),
    define({ name: 'impact_assess', path: '/api/impact/assess', description: '查询修改影响：affected 仅沿本体明确声明的依赖关系传播，包含草稿依赖；evidenceAffected 另列直接引用该对象为依据、需要复核的非拒绝断言。证据引用不自动让主语或后续对象失效，两类结果都不改变事实。truncated 表示依赖遍历有截断；evidenceTruncated 表示直接引用超过200条，可用 graph_query 按相同 entityRef 和返回 revision 分页读取，再按 evidenceRefs 核对。不能因 affected 为空就忽略证据引用。',
      inputSchema: ImpactInputSchema, outputSchema: ImpactOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.impactAssess }),
    define({ name: 'project_create', path: '/api/projects/create', description: '创建一个暂定名也可以的项目。一次逻辑创建使用同一 idempotencyKey 重试。不会自动写故事或推进创作阶段。',
      inputSchema: ProjectCreateInputSchema, outputSchema: ProjectCreateOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.projectCreate }),
    define({ name: 'project_cover_read', path: '/api/projects/cover/read', description: '读取作品封面和独立封面版本。封面由作品所有分支共用，不修改正文、图谱或素材采用状态。没有设置时 cover=null，网页使用代表素材预览。',
      inputSchema: ProjectCoverReadInputSchema, outputSchema: ProjectCoverStateSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectCoverRead }),
    define({ name: 'project_cover_import', path: '/api/projects/cover/import', description: '上传 PNG、JPEG 或 WebP 原图并设为作品封面，最大16 MB。expectedCoverRevision 来自 project_cover_read；未知结果用同一完整请求和幂等键核对。不会生成图片或采用制作候选。',
      inputSchema: ProjectCoverImportInputSchema, outputSchema: ProjectCoverWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.projectCoverImport }),
    define({ name: 'project_cover_set', path: '/api/projects/cover/set', description: '选择本作品已有图片作封面，或 cover=null 清除封面并恢复自动预览。图片引用、collection 和 expectedSourceRevision 来自 asset_library_read；封面版本来自 project_cover_read。保存准确原图和来源版本，不修改素材采用状态。',
      inputSchema: ProjectCoverSetInputSchema, outputSchema: ProjectCoverWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.projectCoverSet }),
    define({ name: 'project_list', path: '/api/projects/list', description: '列出当前连接可访问的项目。使用返回的 projectRef 打开项目；limit 可省略使用默认分页，填写时必须为 1 至 50。nextCursor 用作下一页 after。',
      inputSchema: ProjectListInputSchema, outputSchema: ProjectListOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectList }),
    define({ name: 'project_open', path: '/api/projects/open', description: '用 project_list 或创建结果中的 projectRef 打开项目，得到后续操作的 scopeRef 和 revision。不改变其他客户端的当前项目。',
      inputSchema: ProjectOpenInputSchema, outputSchema: ProjectOpenSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectOpen }),
    define({ name: 'decision_read', path: '/api/decisions/read', description: '只读访问同一作品范围的历史判断记录，输出 historical=true。记录仅供追溯，不代表对当前内容的批准；软件不再生成或复用语义判断。',
      inputSchema: DecisionReadInputSchema, outputSchema: DecisionOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.decisionRead }),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
export function visibleCapabilities(capabilities: readonly Capability[], context: ExecutionContext) {
  return capabilities.filter(item => context.permissions.includes(item.permission) && (item.name !== 'project_create' || context.allowedProjectRefs === null));
}
