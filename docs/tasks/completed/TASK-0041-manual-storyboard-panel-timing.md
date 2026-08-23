# TASK-0041 手工分镜工作台与 Panel/Timing

状态：Completed

## 1. Goal

交付可在打包态桌面应用中基于 current ShotSequence 创建可恢复的手工分镜草稿，经 revision/checkpoint 持久化编辑并显式提交为不可变 StoryboardPanelVersion 与 StoryboardTimingPlanVersion，为 TASK-0042 的连续性、Animatic 和 StoryboardRelease 提供稳定输入。

## 2. Source requirements

- RPD 章节或需求 ID：手工分镜、镜头关键帧、分镜节奏、规划图片导入与恢复；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0012、ADR-0013、ADR-0017；
- 架构文档：`storyboard-shot-continuity-and-workflows.md`、`media-production-and-delivery.md`、`data-and-truth-model.md`、`process-model.md`；
- 关联任务：TASK-0020、TASK-0034～TASK-0040；后续由 TASK-0042～TASK-0046、TASK-0048 和 TASK-0051 消费。

## 3. Context

TASK-0040 已提供稳定 Shot、不可变 ShotPlanVersion、ShotSequenceVersion 与 occurrence identity，并锁定 rational frame rate 和整数帧目标。当前仍没有 Shot 内关键视觉时刻的稳定身份、规划图片绑定、按 occurrence 组织的实际分镜节奏，也没有能从崩溃或并发编辑中恢复的持久化草稿。

本任务建立 Production Storyboard 的第三个纵向切片。`StoryboardPanel` 是 Shot 内关键时刻的稳定身份；`StoryboardPanelVersion` 锁定确切 ShotPlanVersion、相对帧、构图/动作/摄影状态、对白/声音锚点和可选规划 Artifact；`StoryboardTimingPlanVersion` 锁定确切 ShotSequenceVersion，并为每个 occurrence 保存 record 时间域、实际时长和所用 PanelVersion 顺序。工作台编辑只形成 `StoryboardDraftSession` 和不可变 `DraftCheckpoint`；只有显式提交命令才能推进正式 Panel/Timing current。

### 3.1 Gap analysis

- ShotPlan 已有镜头级相机、动作、对白、声音和 min/target/max frame 合同，但没有 Shot 内 start/key-action/camera-key/transition/end Panel；
- ShotSequenceItem 已有稳定 occurrence 与目标时长，但没有 record 时间域、Panel 时刻清单或独立 TimingPlan history；
- Artifact Store 已能通过公开服务解析 active ArtifactRef；Storyboard 尚未接入只读端口，也未限制 Panel 绑定为受支持的图像 Artifact；
- 当前最高项目迁移为 `0018_project_shot_contracts`，需追加 `0019_project_storyboard_panels_timing` 并纳入项目包外迁移备份；
- `@narrativeos/contracts` 当前 Protocol v15，尚无 DraftSession/Checkpoint、Panel/Version、TimingPlan/Version、提交结果或分镜工作区 Query；
- Main/Preload/Renderer 只有镜头合同工作台；需增加具名 Draft 创建/保存/提交能力以及 Panel/Timing 编辑视图，不暴露项目路径、SQL 或任意 IPC。

### 3.2 上游设计就绪检查

- [x] Shot、SequenceItem、Panel、规划 Artifact、Take、Asset 与 Clip 是正交身份；Panel 不复用 Shot/Asset ID，Timing 按 occurrence 表达使用；
- [x] Production Storyboard 是 Draft、Panel 与 Timing 的唯一正式所有者；Narrative、Visual、Artifact 与 Delivery 只提供确切只读输入；
- [x] Panel 使用稳定 identity 和不可变 Version/current；TimingPlan 使用稳定 identity、不可变 Version/current；Draft 使用稳定 Session、整数 revision 和不可变 Checkpoint；
- [x] source/target/current 不在 Panel 内复制：Panel 只锁定目标 Script 实现链上的确切 ShotPlanVersion；上游或 current ShotPlan/Sequence 变化显示 stale/blocked，不覆盖历史；
- [x] 研究阶段不保留旧公共协议兼容；数据库只追加迁移、迁移前备份、历史保留，业务回退通过新草稿/版本而非改写旧版本；
- [x] Panel/Timing 可被 Prompt、生成、连续性、Animatic、Audio 与 Post 消费，但本任务不执行 AI/Provider、不创建 Candidate/Adoption、不把规划图当最终媒体；
- [x] ADR-0017 已固定 Panel、DraftCheckpoint、Timing 与 Artifact 边界，无需新增 ADR。

## 4. In scope

- `StoryboardDraftSession` 与 `DraftCheckpoint`：从 current ShotSequence 建立单场草稿；每次保存使用 expected revision 乐观并发，形成规范化 checkpoint 和内容哈希，可关闭页面后恢复；
- `StoryboardPanel`/`StoryboardPanelVersion`：表达 Panel kind、确切 Shot/ShotPlan、相对整数 frame、构图与动作状态、Camera framing、Caption、Script Beat/Action/Dialogue 和镜头声音意图锚点、可选规划 Artifact binding、parent/current 和内容哈希；
- `StoryboardTimingPlan`/`StoryboardTimingPlanVersion`：锁定确切 ShotSequenceVersion/rational frame rate；按 SequenceItem occurrence 保存 record start/end-exclusive、实际 duration、transition frame 和有序 PanelVersion 使用；
- Create Draft、Save Draft、Submit Draft 和组合 `getStoryboardWorkspace` 具名 Command/Query；提交事务原子创建/复用 PanelVersion、推进 TimingVersion、记录 ChangeSet/Impact、Audit/Outbox 并关闭该 draft revision；
- Panel/Timing 可信边界校验：current Shot/Sequence、Panel offset、ShotPlan min/max、完整 occurrence、无时间重叠/缺口、Panel 所属关系、锚点闭包、电影术语和 active image Artifact/hash/media type；
- `0019_project_storyboard_panels_timing` migration、Protocol v16、Kernel/Main/Preload/Renderer 最小多视图工作台、契约/领域/SQLite/UI/packaged smoke 测试和模块文档。

## 5. Out of scope

- Continuity State/Transition/Obligation/Ledger/Report、IntentionalDeviation、Animatic Artifact 和 StoryboardRelease（TASK-0042）；
- Workflow Catalog、CompiledPrompt、Operation、ComfyUI/Provider、StoryboardFrameCandidate、QA、Adoption、Take 或 ShotAsset（TASK-0043～TASK-0046）；
- 正式 Voice/Music/SFX、Post EditTimeline、字幕、OTIO/AAF/XML 或 Conform；
- 多用户实时协作、CRDT、自由画布文件格式、内置绘图引擎、3D/Camera Previs、自动 Panel 生成或自动采用；
- 让 Artifact、UI undo stack、预览缓存或 DraftCheckpoint 充当正式 Panel/Timing 真源。

## 6. Architecture constraints

- `Shot != ShotSequenceItem != StoryboardPanel != Artifact != Take != Asset != Clip`；公共 Ref 和数据库外键不可互换；
- PanelVersion 必须引用同项目且 current/ready 的确切 ShotPlanVersion；Panel 相对 frame 在该 ShotPlan 合同范围内，锚点只能取自该 ShotPlan；
- TimingVersion 必须覆盖锁定 SequenceVersion 的每个 occurrence 恰好一次，record 时间域连续且使用整数 frame；实际 duration 必须落在对应 ShotPlan min/max，Panel offset 必须落在该 occurrence 内；
- 同一 ShotPlan 被多个 SequenceItem 使用时 occurrence 时间域各自独立，Panel identity/version 不复制为 Clip 或 Shot identity；
- Artifact 绑定必须经 Artifact Store 公共解析，锁定 artifactId/hash/mediaType/用途；只接受 active PNG/JPEG/WebP/GIF 规划图，不保存绝对路径；
- Draft save 与正式 submit 是不同命令；UI autosave 只推进 draftRevision/checkpoint，正式版本只在显式提交后创建；并发冲突不得覆盖新 revision；
- 正式写入只经 Kernel Command Bus；Main/Preload 严格具名路由；Renderer 不访问数据库、文件系统或通用 IPC。

## 7. Acceptance criteria

- [x] Given current ready ShotSequence，When 创建 Draft，Then 锁定 base Sequence/ShotPlan/frame rate、生成 revision 0 checkpoint，并可幂等重放；
- [x] Given Draft revision，When 保存多个 Shot 的 start/key/end Panel 与 occurrence Timing，Then revision 原子递增、checkpoint 可查询恢复，且不创建正式 Panel/Timing Version；
- [x] Given 过期 revision、非 current Sequence/ShotPlan、跨 Shot Panel、伪造 Anchor/Concept、越界/重复 Panel frame、Timing 缺项/重叠/缺口/越界，When 保存或提交，Then稳定拒绝且无部分写入；
- [x] Given active image Artifact，When 绑定到 Panel，Then保存受控 ArtifactRef/hash/mediaType/source role；非图像、trashed、跨项目或篡改摘要被拒绝且不泄露路径；
- [x] Given 完整 Draft，When 显式提交，Then原子创建或复用稳定 Panel identity 的不可变 PanelVersion、创建 TimingPlanVersion、关闭 exact revision，并记录 ChangeSet/Impact、Audit/Outbox；
- [x] Given Panel 内容更新或重新计时，When 从 current 正式版本创建新 Draft 并提交，Then parent/current 正确推进，旧 Panel/Timing/Checkpoint 仍可读且未被改写；
- [x] Given Renderer 手工编辑，When 经具名 Preload/IPC 自动保存并提交，Then可查看 Scene/Shot/Panel 缩略结构、record/relative frame、Artifact 绑定、草稿 revision、正式历史和校验问题；
- [x] Given packaged Electron smoke，When 通过公开协议创建 Draft、保存含 Artifact Panel 与 Timing、重启恢复并提交，Then正式 Panel/Timing 可查询、旧 checkpoint 存在且数据库未被测试直接写入。

## 8. Allowed changes

- 允许修改：`packages/contracts/`、`apps/kernel/`、`apps/desktop/`、相关 `docs/`；
- 允许新增：Production Storyboard Panel/Timing domain/application/repository、追加迁移、契约/集成/UI/packaged smoke 测试和最小工作台文件。

## 9. Forbidden changes

- 不允许修改：任何已提交 migration、TASK-0001～TASK-0040 历史内容、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、自由 JSON 领域入口、通用 IPC、绝对 Artifact 路径、自动生成/采用、跨上下文数据库读取、ComfyUI/Workflow 临时字段或用浮点秒作为真源。

## 10. Validation

- 单元测试：Draft/Panel/Timing Schema、身份隔离、规范化 hash、整数帧/record 时间域、Artifact binding、锚点与 current/parent；
- 契约/集成测试：严格 Zod、真实 SQLite 幂等/并发/恢复/历史/原子提交/Audit/Outbox、跨 Shot/越界/Artifact 篡改、0019 迁移与备份；
- 类型与静态检查：定向 Prettier、全仓 lint、全仓 typecheck；
- 构建或冒烟测试：全仓测试、Electron package、packaged smoke；
- 人工验收：检查 Draft 不是真源、Panel/Artifact/Shot/Item 身份分离、整数帧、旧版本可读、最终 diff 和工作区状态。

## 11. Data, security and migration

- 数据变更：追加 `0019_project_storyboard_panels_timing`；规范化保存 Draft Session/revision/checkpoint、Panel identity/version/current、Timing identity/version/current、Panel/occurrence/Artifact Ref、ChangeSet/Impact、Command receipt、Audit/Outbox；应用前生成项目包外完整性备份；
- 权限/隐私影响：只保存用户确认的结构化规划和 Artifact 安全摘要，不保存绝对路径、原始二进制、Prompt、Provider 凭证或私密内容；Artifact 读取仍经过受控预览/授权边界；
- 回退方案：代码按单一目的 Commit 回退；旧代码不得猜测写入 0019；历史 Version/Checkpoint 不变，业务回退通过从旧正式版本创建新 Draft 后提交。

## 12. Open questions

None。首期一个 Scene 对应一个 current TimingPlan；Panel 可为空白占位或绑定已导入规划图。正式连续性、Scratch Audio/Animatic 和发布门禁在 TASK-0042 落实。

## 13. Completion evidence

- 修改摘要：新增 Protocol v16 的 Draft/Checkpoint、Panel/PanelVersion、TimingPlan/Version 和四个具名 Command/Query；Production Storyboard 通过 `0019_project_storyboard_panels_timing` 保存稳定 identity、不可变 version/current、ArtifactRef、ChangeSet/Impact、幂等回执、Audit/Outbox；Renderer 提供按场景恢复、Panel/Timing 编辑、规划图导入、700ms 自动 checkpoint、显式提交和历史/问题视图；
- 验收映射：严格契约与领域测试覆盖身份隔离、内容哈希、整数帧和 record 时间域；真实 SQLite 集成测试覆盖创建/重放、revision 冲突、Anchor/Concept/Artifact/跨 Shot/越界拒绝、正式提交、v2 parent/current、历史、0019 迁移备份、Audit/Outbox 和 foreign key；Main/Preload/UI 测试覆盖具名能力、非法自由字段、图片绑定自动保存和显式提交；
- 执行的验证及结果：`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（52 files / 199 tests）；`pnpm --filter @narrativeos/desktop smoke` 通过（Electron arm64 package、Protocol 16、真实 PNG、Kernel 重启恢复 2 个 checkpoint、6 个 PanelVersion、Timing v1）；`git diff --check` 通过；
- 未执行验证和原因：无；
- 已知限制：Continuity Ledger/Report、IntentionalDeviation、Animatic Artifact 与 StoryboardRelease 由 TASK-0042 实现；Workflow/Operation/Candidate/Adoption 仍由 TASK-0043～TASK-0046 实现；
- Commit：`be505f8`、`3d73f5d`、`eb4859d`、`f7bf70d`。
