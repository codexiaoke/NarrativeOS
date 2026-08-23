# TASK-0023 实现格式中立 Narrative 基础闭环

状态：Completed

## 1. Goal

实现原创与改编共用的 NarrativeProject、Source/Target Canon、不可变设计/基线/来源/实现版本，使已接纳文档 Artifact 能在不混淆来源正典与目标正典的前提下形成可持久化 Narrative 最小闭环。

## 2. Source requirements

- RPD 章节或需求 ID：PJ-001、DOC-001、DOC-002、DOC-008、ST-002、ST-007、SC-006；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0006、ADR-0010、ADR-0011；
- 模块文档：`docs/architecture/domain-map.md`、`docs/architecture/data-and-truth-model.md`、`docs/architecture/narrative-design-and-memory.md`、`docs/modules/artifact-platform.md`；
- 关联 Issue/Task：TASK-0016、TASK-0017、TASK-0020、TASK-0021。

## 3. Context

项目已经能够安全接纳并列出文档 Artifact，但 Artifact 只表达文件完整性和技术生命周期，尚未形成 Narrative 上下文拥有的正典范围、来源身份、不可变版本或格式中立实现。ADR-0010 要求原创和改编共享同一叙事核心，导入来源只能进入 Source Canon，不能自动成为 Target Canon；剧本和小说都是 NarrativeRealization，而不是两套角色与世界事实系统。

## 4. In scope

- 新增 Narrative Kernel 模块，拥有 `NarrativeProject`、`CanonScope`、`StoryDesignVersion`、`StoryBaseline`、`SourceWork`、`SourceDocumentVersion`、`NarrativeRealization` 和 `NarrativeRealizationVersion`；
- 显式 `narrative.initialize` Command 创建 `original` 或 `adaptation` NarrativeProject、Target Canon、设计版本 1、Story Baseline 版本 1、默认主分支和锁定核心本体版本；原创路径不要求 SourceWork；
- 通过 Artifact 模块公开 Application API 获取无路径 ArtifactRef，Narrative 不读取 Artifact 表或 Store 内部路径；
- 显式 `narrative.registerSourceDocument` Command 仅在改编项目中将活动 TXT、Markdown 或 PDF Artifact 登记为 SourceWork、独立 Source Canon 和不可变 SourceDocumentVersion；
- 来源类型为 `novel`、`screenplay` 或 `reference`；来源 Artifact 不自动写入 Target Canon，也不自动成为目标 Story Baseline；
- 显式 `narrative.registerTargetRealization` Command 仅在原创项目中将活动文档 Artifact 登记为 Target Canon 下的 `screenplay` 或 `prose` NarrativeRealizationVersion，并锁定当前 Story Baseline；
- 所有版本保存 ArtifactRef 技术快照、版本号、正典范围、父版本（首版为空）、创建来源和时间；不保存绝对路径或正文；
- 提供有界 `narrative.getOverview` Query，返回 Narrative 模式、Target/Source Canon、设计与 Story Baseline、来源版本和实现版本；
- Project DB 新增不可变 `0005_project_format_neutral_narrative` 迁移，以及 Narrative Audit/Outbox 和命令幂等记录；
- Desktop Main/Preload 暴露具名 Narrative 能力；Renderer 的“故事与剧本”页面支持初始化原创/改编项目、从活动文档 Artifact 登记来源或原创目标实现，并查看版本与正典归属；
- 同步契约、Kernel、迁移、IPC、Preload、Renderer、打包冒烟和 Narrative 模块文档。

## 5. Out of scope

- 读取或通过 IPC 返回原文、章节/段落解析、DOCX/EPUB/字幕格式接纳、OCR、FTS、向量索引和增量文档解析；
- AI 实体/事实提取、FactChangeSet、StoryAssertion、时态/认知/观众披露查询、实体消歧、图投影和本体编辑；
- `AdaptationPlanVersion`、来源到目标的改编决策与映射；因此改编项目本切片不能登记 Target Realization；
- 剧本正文编辑、Scene/Beat/Dialogue、差异合并、审批、多版本修订和 `NarrativeBaseline` 生成锁定；
- Production Asset、Shot、Prompt、Execution、Agent、Rights、Library 或 Distribution；
- 修改或提交其他会话尚未提交的架构成果和用户未跟踪的功能需求明细原文。

## 6. Architecture constraints

- ArtifactRecord/ArtifactRef 仍由 Artifact 平台拥有；Narrative 只保存跨上下文 ID 与必要不可变技术快照，不访问 Artifact Repository、表或内部路径；
- Source、Target、Realization 和 Baseline 使用稳定身份与不可变版本；内容变化必须创建新版本，不能原地覆盖；
- Source Canon 与 Target Canon 必须使用不同 `canonScopeId`；来源导入、模型输出和检索结果不能自动进入目标 Story Baseline；
- Story Baseline 版本 1只建立锁定范围与空事实基线，不伪造 StoryAssertion、章节或模型抽取结果；
- 所有写入经过 Kernel Command Bus，并与 Audit/Outbox 在同一短事务提交；幂等键重放同一意图，冲突意图必须拒绝；
- 注册来源或实现必须要求 Artifact 当前为活动状态和允许的文档媒体类型；已移除 Artifact 仍可被既有版本引用，但不能用于新登记；
- Artifact 字节相同不等于 SourceWork 或 NarrativeRealization 业务身份相同；内容哈希不能替代业务 ID；
- Renderer 不接收正文、路径、数据库行或通用 IPC，只消费无路径 DTO；
- 本切片只保存核心本体锁定标识与默认主分支，不引入 EAV、图数据库、Embedding Runtime 或记忆第二真源。

## 7. Acceptance criteria

- [x] Given 尚未初始化 Narrative 的项目，When 用户选择原创或改编并提交标题/一句话设计，Then 创建唯一 NarrativeProject、Target Canon、设计版本 1、Story Baseline 版本 1、主分支和核心本体锁定；
- [x] Given 同一初始化幂等键重试，When 意图相同，Then 返回同一 Overview 且不重复 Audit/Outbox；When 意图不同或项目已用不同模式初始化，Then 返回稳定冲突错误；
- [x] Given 改编项目存在活动 TXT/Markdown/PDF Artifact，When 用户登记来源，Then 创建 SourceWork、独立 Source Canon 与不可变 SourceDocumentVersion，公开 DTO 不含路径或正文，Target Canon 保持不变；
- [x] Given 原创项目存在活动文档 Artifact，When 用户登记目标实现，Then 创建 `screenplay`/`prose` NarrativeRealizationVersion 并锁定当前 Target Story Baseline；改编项目在没有 AdaptationPlan 时必须拒绝该命令；
- [x] Given Artifact 已移除、不存在、媒体类型不支持或来自其他项目，When 登记来源/实现，Then 返回稳定安全错误且不创建 Narrative 正式记录；
- [x] Given 同一来源/实现命令幂等键重试，When 意图相同，Then返回同一版本且不重复事件；冲突意图必须拒绝；
- [x] Given Narrative 已持久化，When 刷新、切换项目或重启 Kernel，Then Overview 稳定列出模式、正典范围、基线、来源和实现版本；列表有上限和稳定排序；
- [x] UI 覆盖 loading、uninitialized、initializing、empty、registering、ready、error、无可用 Artifact 和正典边界提示；
- [x] 契约、领域、真实 SQLite、迁移、Main/Preload、Renderer 测试通过；全仓格式、lint、typecheck、test 与打包 smoke 通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/contracts/`、`packages/kernel-client/`、`apps/kernel/`、`apps/desktop/`、`docs/modules/`、`docs/INDEX.md`、相关测试、根 lockfile 和本 Task；
- 允许新增的文件类型：TypeScript、TSX、CSS、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：产品需求原文、已提交迁移、其他未进入切片的业务上下文、其他会话的未提交文件、用户未跟踪文件；
- 不允许引入的依赖或行为：跨模块 SQL/Repository、Renderer Node/File API、通用 IPC、正文跨进程传输、AI/网络调用、Schema 自动同步、物理删除 Artifact、用 Artifact 代替 SourceWork、Story Baseline 或 NarrativeRealizationVersion。

## 10. Validation

- 单元测试：Narrative 模式、正典范围、标题/设计、媒体规则、不可变版本、幂等意图和原创/改编守卫；
- 契约/集成测试：公开 DTO 无路径/正文、真实 SQLite 初始化/重放/冲突、Source/Target 隔离、Artifact 跨上下文校验、迁移备份、重启持久化和 Audit/Outbox；
- 类型与静态检查：目标文件 Prettier、`pnpm lint`、`pnpm typecheck`；
- 构建或冒烟测试：`pnpm test`、`pnpm package`、`pnpm smoke`；
- 人工验收：真实 Electron 初始化原创 Narrative，从活动文档 Artifact 登记目标剧本实现，重启后核对 Target Canon、Story Baseline 与版本血缘；另以改编模式核对来源只进入 Source Canon。

## 11. Data, security and migration

- 数据变更：Project DB 新增 `0005_project_format_neutral_narrative`；现有项目迁移前使用项目外一致性备份并携带 Artifact 清单，旧项目获得空 Narrative 表；
- 权限/隐私影响：Narrative 只接收 ArtifactRef 技术快照、用户输入标题/一句话设计、来源/实现类型和版本关系；绝对路径和文档正文不进入公开契约、Narrative 表、日志或 Renderer；
- 回退方案：实现 Commit 可回退；已执行 0005 的项目由新版本继续读取，旧版本按既有未知 Schema 规则拒绝写入；所有新记录可由迁移备份恢复，Artifact 对象不受回退影响。

## 12. Open questions

None。首切片仅支持当前 Artifact 平台已接纳的 TXT、Markdown 和 PDF；AdaptationPlan、来源映射、事实/认知图、混合检索、正文编辑和 NarrativeBaseline 分别由后续 Narrative Task 扩展。

## 13. Completion evidence

- 修改摘要：新增严格 Narrative 公开契约、Kernel Narrative 模块、Artifact 无路径引用解析 API、Project DB `0005_project_format_neutral_narrative`、迁移备份、Main/Preload 具名能力、故事与剧本工作台、打包冒烟和模块文档。
- 验收映射：原创/改编初始化、幂等重放与冲突、Source/Target Canon 隔离、活动/跨项目 Artifact 守卫、不可变来源/实现版本、Story Baseline 锁定、Audit/Outbox、重启恢复和 UI 状态均由 Contract、真实 SQLite、Main/Preload、Renderer 与真实 Electron 验收覆盖。
- 执行的验证及结果：变更文件 Prettier 通过；`pnpm lint`、`pnpm typecheck`、`pnpm test`（14 files / 68 tests）、`pnpm package`、`pnpm smoke`、`git diff --check` 全部通过；真实 Electron 原创流程登记目标剧本并在重启后恢复，改编流程登记来源后显示独立 Source Canon 且 Target Story Baseline 保持隔离。
- 未执行验证和原因：全仓 `pnpm format:check` 会检查用户未跟踪且不在本任务授权范围内的 `NarrativeOS_功能需求明细.md`，该文件已有格式差异；已对全部提交文件执行 Prettier check 并通过。
- 已知限制：本切片不解析正文、不生成 StoryAssertion/知识图谱/向量索引，不包含 AdaptationPlan，因此改编项目尚不能登记 Target Realization；版本编辑和后续版本创建由后续 Narrative Task 扩展。
- Commit：`0aead56 docs(task): define format-neutral narrative foundation`；`a91632b feat(narrative): add format-neutral foundation`。
