# TASK-0040 ShotPlan、ShotSequence 与镜头生产合同

状态：Completed

## 1. Goal

交付可在打包态桌面应用中从 current CoveragePlan 建立、版本化、排序并校验的 ShotPlan 与 ShotSequence，把“为什么拍、拍什么、如何拍、何时切、哪些不可变”固化为与任何 Workflow/Provider 解耦的镜头生产合同，为 TASK-0041 的 Panel/Timing 和 TASK-0042 的 StoryboardRelease 提供稳定真源。

## 2. Source requirements

- RPD 章节或需求 ID：导演方案、手工分镜、镜头生产合同、镜头结构编辑；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0012、ADR-0013、ADR-0016、ADR-0017；
- 架构文档：`storyboard-shot-continuity-and-workflows.md`、`media-production-and-delivery.md`、`directing-knowledge-and-learning.md`、`data-and-truth-model.md`；
- 关联任务：TASK-0034～TASK-0039；后续由 TASK-0041～TASK-0046、TASK-0048 和 TASK-0051 消费。

## 3. Context

TASK-0039 已提供锁定六项上游 Release/Binding 的 DirectingProfile、逐场 Analysis、Staging 和 Coverage，并可证明每个 Scene 的 Beat、Action 与 Dialogue 均被显式保护。当前仍没有稳定 Shot、ShotPlan、Sequence 或 occurrence identity；若 TASK-0041 直接把 Panel、数组位置或镜号当镜头，将无法安全插入、重排、拆分、合并、重生和复用，也无法给生成、音频和剪辑提供不可变合同。

本任务建立 Production Storyboard 的第二个纵向切片。`Shot` 是稳定镜头身份；`ShotPlanVersion` 是该 Shot 的不可变生产合同；`ShotSequence` 是一段镜头组织的稳定身份；`ShotSequenceVersion` 是完整有序 Manifest；`ShotSequenceItem` 是 ShotPlan 在某个 Sequence 中的一次使用。镜号、数组位置和 UI Selection 都不是 ID。Panel、媒体 Candidate、连续性账本和发布仍属于后续任务。

### 3.1 Gap analysis

- Coverage 已表达必须保护的 Beat/Action/Dialogue，但尚无逐镜头分配与整个 Sequence 的覆盖完整性门禁；
- Directing Workspace 已可公开读取 Profile/Analysis/Staging/Coverage 和确切上游，Shot 模块应只消费该公开服务，不跨模块读表；
- Visual Bible 可公开解析 LookBinding/Look Version，Delivery Brief 可提供 rational frame rate、画幅、隐私、预算和 Policy；ShotPlan 需锁定而不复制其事实；
- 当前最高项目迁移为 `0017_project_directing_plans`，需追加 `0018_project_shot_contracts` 并纳入项目包外迁移备份；
- `@narrativeos/contracts` 当前 Protocol v14，尚无 Shot/Sequence/Item、镜头合同校验报告、结构编辑或工作区 Query；
- Main/Preload/Renderer 只有导演计划工作台；需增加具名镜头能力和最小镜头树/合同表单，不暴露 Workflow JSON、Prompt、节点 ID 或任意序号。

### 3.2 上游设计就绪检查

- [x] Script Scene、Shot、Sequence、Sequence Item、Panel、Take、Asset 与 Clip 已拆成正交身份；本任务只拥有 Shot/Plan/Sequence/Item；
- [x] Production Storyboard 是镜头计划和顺序唯一所有者；Narrative、Visual、Workspace/Project 与 Library 只提供确切只读输入；
- [x] Shot/Sequence 使用稳定 identity，Plan/Sequence 使用不可变 Version；Item 使用稳定 occurrence ID；镜号和顺序位置不充当身份；
- [x] source/target/current 不在 Shot 内复制：Shot 只锁定目标 ScriptRelease 中确切 Scene Version 和 current 导演计划链；上游变化产生 stale/blocked/unknown；
- [x] 研究阶段不保留旧公共协议兼容；数据库仍只追加迁移、迁移前备份并保留历史 Version；
- [x] ShotPlan 可被 Prompt、AI Candidate、生成、声音、连续性和 Post 消费，但本任务不编译 Prompt、不选择 Workflow、不执行生成，也不写 Story/Visual 事实；
- [x] ADR-0017 已固定身份、合同、顺序与 Workflow 解耦边界，无需新增 ADR。

## 4. In scope

- `Shot`/`ShotPlanVersion`：锁定 project、Script Scene/Beat/Action/Dialogue、Profile/Analysis/Staging/Coverage、VisualBible/Delivery/Knowledge；表达戏剧目的、观众注意、表演动作、摄影概念、空间/轴线/视线、Look Binding、整数帧时间、剪辑/声音意图、entry/exit 连续性、CapabilityRequirement、Variation/Lock/Fallback 与 review/readiness；
- `ShotSequence`/`ShotSequenceVersion`/`ShotSequenceItem`：按确切 Scene 形成不可变有序 Manifest；Item 使用领域生成 ordinal 与稳定 occurrence ID，引用确切 ShotPlanVersion并表达使用时长/转场；同一 Shot 重复使用必须产生不同 Item；
- Create ShotPlan Version、Create/Reorder ShotSequence Version、Split Shot、Merge Shots 和组合 `getShotWorkspace` 的具名 Command/Query；拆分/合并创建新 Shot identity 与 lineage，不删除或偷换原 Shot；
- 镜头级 Anchor/Concept/Entity/Look/时间/策略校验，以及 Sequence 级 Coverage 完整性、相邻/总时长和 current Plan 门禁；
- expected-current、幂等、ChangeSet/ImpactAssessment、Audit/Outbox、fresh/stale/blocked/unknown 与合同 ValidationReport；
- `0018_project_shot_contracts` migration、Protocol v15、Kernel/Main/Preload/Renderer 最小工作台、契约/领域/SQLite/UI/packaged smoke 测试和模块文档。

## 5. Out of scope

- StoryboardPanel/PanelVersion、图片/草图 Artifact、DraftCheckpoint/Autosave、Animatic、Continuity Ledger/Report、IntentionalDeviation 和 StoryboardRelease；
- Workflow Catalog/Capability Runtime、CompiledPrompt、Operation、ComfyUI/Provider、Candidate、QA、Adoption 或媒体资产；
- VoiceTake、正式 Music/SFX、Post Timeline、OTIO/AAF/XML 和 Conform；
- 自动从 Scene/Prompt 生成正式镜头、自动决定镜头数量、用模型分数替代用户确认或用节点参数表达摄影语义。

## 6. Architecture constraints

- `ScriptSceneVersion != Shot != ShotSequenceItem != Panel != Take != Asset != Clip`；所有公共 Ref 类型分离；
- ShotPlan 必须引用 current 且匹配的 Profile/Analysis/Staging/Coverage；Sequence 只能引用同项目、同 Scene、current 且 contract-ready 的 ShotPlan Version；
- Sequence 顺序由 Command 生成整数 ordinal；Renderer 不提交浮点 order token、镜号或数据库主键；重排只创建新 SequenceVersion，不改 Shot/Plan；
- Split/Merge 是独立 Command，在一个事务中创建新 identity/Plan/SequenceVersion 和 lineage；旧 Shot/Plan/SequenceVersion 保持不可变可读；
- Sequence 的 required Items 合计必须保护 Coverage 要求的全部 Beat/Action/Dialogue；Unknown 不当作通过；硬缺失不可由软摄影建议抵消；
- ShotPlan 只保存稳定业务语义、Concept ID、版本 Ref、枚举和整数帧，不保存 Prompt、Workflow/Model、ComfyUI node ID、路径、SQL 或 Provider 参数；
- 正式写入只经 Kernel Command Bus；Main/Preload 只做严格具名路由；Renderer 不直接访问数据库或项目路径。

## 7. Acceptance criteria

- [x] Given fresh Profile/Analysis/Staging/Coverage 和匹配 Visual/Delivery/Knowledge，When 创建 ShotPlan v1，Then 保存完整不可变合同、确切依赖、typed Anchor/Concept/Look、整数帧、策略、ChangeSet/Impact、Audit/Outbox 和 current；
- [x] Given forged/跨场 Beat、Action、Dialogue、Entity、Look、Concept、Coverage Unit，或不合法 min/target/max frame、Variation/Lock/Fallback，When 保存 ShotPlan，Then 在可信边界稳定拒绝且无部分写入；
- [x] Given 多个 contract-ready current ShotPlan，When 创建 Sequence，Then领域生成 occurrence/ordinal，完整覆盖 required Coverage，并返回稳定派生镜号、总帧数和 ValidationReport；
- [x] Given 插入或重排 Item，When 保存新 SequenceVersion，Then Shot/ShotPlan ID 不变，旧 SequenceVersion 仍可按旧 Manifest 读取，同一 Shot 的重复使用具有不同 occurrence ID；
- [x] Given 拆分或合并相邻镜头，When 执行独立 Command，Then 新 Shot identity、Plan lineage 和 SequenceVersion 原子创建，旧 Shot/Plan 不删除、不复用 ID；
- [x] Given 相同/冲突幂等意图、过期 expected current、非 current Plan、跨项目引用、上游变化或无实际变化，When 写入/查询，Then分别重放、稳定拒绝或显示准确 freshness/影响，不静默迁移；
- [x] Given Renderer 编辑 Scene 镜头树和合同，When 经具名 Preload/IPC 保存/重排/拆并，Then可查看依赖、Anchor、合同报告、历史和总帧，不提交自由 JSON/Workflow；
- [x] Given packaged Electron smoke，When 通过公开协议从 Coverage 创建至少两个 ShotPlan、Sequence v1 和 reorder v2，Then顺序变化但 Shot identity/历史/覆盖保持正确，数据库不由测试直接写入。

## 8. Allowed changes

- 允许修改：`packages/contracts/`、`apps/kernel/`、`apps/desktop/`、相关 `docs/`；
- 允许新增：Production Storyboard Shot 模块、迁移、契约/领域/集成/UI 测试和最小工作台文件。

## 9. Forbidden changes

- 不允许修改：已提交 migration、TASK-0001～TASK-0039 历史内容、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、自由 JSON 领域入口、Workflow/Prompt 临时字段、任意脚本执行、自动生成/采用或跨上下文数据库访问。

## 10. Validation

- 单元测试：Shot/Sequence Schema、身份隔离、规范化 hash、frame range、Anchor/策略、序列覆盖、重排、split/merge lineage、ChangeSet 和 freshness；
- 契约/集成测试：严格 Zod、真实 SQLite 幂等/并发/历史/跨场篡改/Audit/Outbox、current Plan、迁移/备份和完整 Coverage；
- 类型与静态检查：定向 Prettier、全仓 lint、全仓 typecheck；
- 构建或冒烟测试：全仓测试、Electron package、packaged smoke；
- 人工验收：检查 Shot/Item/Panel/Asset 身份、无节点 ID/Prompt、整数帧、旧版本可读、最终 diff 和工作区状态。

## 11. Data, security and migration

- 数据变更：追加 `0018_project_shot_contracts`；规范化保存 Shot/Sequence identity、Plan/Sequence Version、Item、Dependency、Anchor/Concept/Look Ref、lineage、ChangeSet/Impact、Command receipt、Audit/Outbox；应用前生成项目包外完整性备份；
- 权限/隐私影响：只保存用户确认的结构化镜头合同和稳定 ID，不复制原作全文、Prompt、媒体、路径或 Provider 凭证；日志只记录项目/版本 ID 和安全摘要；
- 回退方案：代码按单一目的 Commit 回退；旧代码不得猜测写入 0018；历史 Shot/Plan/SequenceVersion 始终不可变，业务结构回退通过新 SequenceVersion 引用旧 Plan。

## 12. Open questions

None。首期镜头合同字段依据 ADR-0017 固定；Panel/Timing、连续性和 Workflow Capability 的正式版本分别由 TASK-0041～TASK-0043 实现。本任务中的 CapabilityRequirement 只表达业务需求，不解析或选择执行 Profile。

## 13. Completion evidence

- 修改摘要：新增严格 Shot/Sequence/occurrence/结构编辑契约并升级 Protocol v15；Production Storyboard 通过 `0018_project_shot_contracts` 保存 identity/version/current、确切依赖、typed refs、lineage、ChangeSet/Impact、幂等回执、Audit/Outbox；Kernel 只消费公开导演/视觉/交付/知识读服务；Main/Preload 提供六个具名能力；Renderer 提供镜头合同、顺序、整数帧、重排、拆分/合并和历史工作台；
- 验收映射：契约测试覆盖自由 Workflow 字段、帧范围、Variation 和 occurrence 身份；真实 SQLite 集成测试覆盖创建/幂等冲突、Coverage anchor closure、unknown/stale 阻断、Sequence/reorder、Split/Merge 原子 lineage、旧版本历史、0018 迁移备份、9 条 Audit/Outbox 与 foreign-key integrity；Main/Preload/UI 测试覆盖具名能力和 typed Sequence 表单；
- 执行的验证及结果：`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（50 files / 190 tests）；`pnpm package` 通过；`pnpm smoke` 通过（Protocol 15，2 个 ShotPlan，ShotSequence v2，历史完整）；`git diff --check` 通过；
- 未执行验证和原因：无；
- 已知限制：Panel/Timing、草图 Artifact、DraftCheckpoint、连续性账本、Animatic 与 StoryboardRelease 由 TASK-0041～TASK-0042 实现；本任务的 CapabilityRequirement 不解析或选择 Workflow；
- Commit：`590daef`、`bcf1179`、`f9d5232`、`51994b0`、`91e2bd7`。
