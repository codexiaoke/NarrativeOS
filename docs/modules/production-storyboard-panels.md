# Production Storyboard Panels and Timing

状态：Accepted

本模块记录 TASK-0041 实现的可恢复手工分镜草稿、稳定 Panel identity、不可变 PanelVersion 和 occurrence TimingPlanVersion。它把 current ShotSequence 转换为可人工编辑、显式提交且能被连续性、Animatic、生成、音频与剪辑稳定引用的整数帧分镜真源。

## 1. 身份、草稿与正式版本

Production Storyboard 是以下对象的唯一所有者：

```text
StoryboardDraftSession
  -> immutable DraftCheckpoint per integer revision
  -> explicit submit
     -> StoryboardPanel (stable identity)
        -> StoryboardPanelVersion (immutable)
     -> StoryboardTimingPlan (stable identity per Script Scene)
        -> StoryboardTimingPlanVersion (immutable occurrence manifest)
```

`Shot`、`ShotSequenceItem`、`StoryboardPanel`、规划 `Artifact`、后续 `Take`、`Asset` 与 `Clip` 始终是不同身份。Draft/Checkpoint 只承载未提交工作，不是真源；只有 `submitStoryboardDraft` 才能原子推进正式 Panel/Timing current。新草稿继承 current Panel/Timing identity 和 expected-current，内容变化形成 parent/current 新版本，旧版本与旧 checkpoint 不改写。

## 2. Panel 与 Timing 合同

PanelVersion 锁定确切 ShotPlanVersion、Shot identity、相对整数 frame、Panel kind、Script Beat/Action/Dialogue 与声音意图锚点、动作状态、摄影 framing、Caption，以及可选规划图片的 artifactId、SHA-256、media type 和来源角色。规划图只接受 active PNG/JPEG/WebP/GIF Artifact，不保存绝对路径，也不被视为最终生成媒体。

TimingPlanVersion 锁定确切 ShotSequenceVersion 和 rational frame rate。每个 SequenceItem occurrence 恰好出现一次，保存实际 duration、入/出转场帧、有序 PanelVersion 使用，以及连续的 record `[start, end)` 整数帧范围。同一 ShotPlan 的多次 occurrence 共享 Panel identity 时，仍拥有各自独立 record 时间域。

保存或提交必须证明：Sequence/ShotPlan 仍为 current ready；每个 occurrence 完整且顺序一致；duration 位于 ShotPlan min/max；Panel frame 位于 occurrence 内且严格递增；Panel、Plan 与 occurrence 所属一致；Script/声音锚点和电影术语均属于锁定合同；Artifact 同项目、active、图像类型且摘要匹配。失败时不产生部分正式版本。

## 3. 持久化、影响与协议

Project migration `0019_project_storyboard_panels_timing` 追加 Draft Session、Checkpoint、Panel/Timing identity/version/current、occurrence/Artifact Ref、ChangeSet、ImpactAssessment、Command receipt、Audit 和 Outbox，并纳入项目包外迁移前完整性备份。公共 Protocol v16 提供四个具名能力：

- `production.createStoryboardDraft`；
- `production.saveStoryboardDraft`；
- `production.submitStoryboardDraft`；
- `production.getStoryboardWorkspace`。

Create/Save/Submit 均使用幂等键；Save/Submit 使用 expected revision 防止覆盖并发 checkpoint。正式内容变化记录类型化 ChangeSet，并对 continuity、animatic、audio、candidate、prompt 与 timeline 形成 ImpactAssessment；不会自动创建或修改这些下游事实。

## 4. 桌面工作台与恢复

Main/Preload 对请求和响应做严格双向校验，仅暴露四个具名能力。Renderer“手工分镜与整数帧 Timing”工作台按场景恢复开放草稿，编辑 Panel 类型、相对帧、Caption、动作/摄影状态、occurrence 时长和转场帧，可经 FileGrant/Artifact Store 导入规划图片。编辑 700ms 后自动保存为新 revision/checkpoint，正式版本仍需用户显式提交；工作台同时显示校验问题、checkpoint、PanelVersion 与 TimingVersion 历史。

## 5. 验证与后续边界

严格契约和真实 SQLite 集成测试覆盖 revision/幂等冲突、current/parent、锚点/术语/整数帧/occurrence 闭包、Artifact 状态/类型/摘要、原子提交、历史、Audit/Outbox、foreign key 与 0019 迁移备份。桌面测试覆盖具名桥接、非法自由字段、自动保存、真实图片引用和显式提交。Packaged smoke 经公开 Kernel 协议导入真实 PNG、创建并保存含 6 个 Panel 的草稿、停止并重启 Kernel、恢复 2 个 checkpoint、提交 Timing v1 并查询正式历史。

Continuity State/Transition/Obligation/Ledger/Report、IntentionalDeviation、Animatic 和 StoryboardRelease 已由 TASK-0042 实现，详见 `production-storyboard-release.md`；Workflow Catalog/Capability/安全注册已由 TASK-0043 实现，Operation、Candidate、QA 与 Adoption 仍属于 TASK-0044～TASK-0046。本模块不拥有生成执行、最终媒体、音频或 Timeline 事实。

## 6. 面向创作者的只读入口

TASK-0112 在不改变 Production 真源和写路径的前提下增加两种读取入口：项目绑定的 DSH 工具 `storyboard.get_status`、`storyboard.get_scene`，以及右侧项目空间的“分镜”模块。DSH 工具按普通“第几场”解析正式 Script Scene，参数不接受项目、场景、镜头、序列、面板或发布 UUID；响应有界且只包含创作者可理解的镜头、面板、连续性与发布摘要。

项目空间从正式 Structured Script 建立场景选择，用户可直接切换“分镜板 / 镜头 / 连续性”，同一 `scriptSceneId` 只通过 Preload 白名单传给 Shot、Storyboard 与 Storyboard Release 三个 Kernel Query。Renderer 不保存第二份分镜事实，不把手动切换交给 AI，也不展示 UUID、原始 rationale 或 Kernel 英文问题。空、blocked、stale 与不完整状态统一投影为明确的创作下一步。
