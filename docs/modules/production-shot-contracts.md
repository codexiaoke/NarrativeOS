# Production Shot Contracts

状态：Accepted

本模块记录 TASK-0040 实现的 Shot、ShotPlan、ShotSequence 与 occurrence 生产合同。它把导演覆盖计划转换为可版本化、可排序、可拆分/合并且与 Workflow/Provider 解耦的镜头真源，为 Panel/Timing、连续性、生成、音频和剪辑提供稳定输入。

## 1. 身份、版本与事实所有权

Production Storyboard 是以下对象的唯一所有者：

```text
Shot (stable identity)
  -> ShotPlanVersion (immutable production contract)

ShotSequence (stable identity per Script Scene)
  -> ShotSequenceVersion (immutable ordered manifest)
     -> ShotSequenceItem (stable occurrence identity)
        -> exact ShotPlanVersion
```

Shot、ShotPlanVersion、ShotSequence、ShotSequenceItem 与后续 StoryboardPanel、Take、Asset、Clip 均是不同身份。数组位置和 `SH001` 等 production code 只是版本内派生显示值，不充当 ID；同一 ShotPlan 重复出现时必须拥有不同 occurrence ID。

ShotPlan 锁定 current DeliveryBriefRelease、ScriptRelease、VisualBibleRelease、DirectingKnowledgeBinding、CinematicVocabulary/RulePack、DirectingProfile、SceneDramaticAnalysis、StagingPlan 和 CoveragePlan。它保存戏剧目的、注意目标、表演动作、摄影概念、空间/轴线/视线、Look Binding、整数帧、剪辑/声音/连续性意图、CapabilityRequirement、Variation/Lock/Fallback 与 review/readiness，不保存 Prompt、Workflow JSON、Provider、ComfyUI node ID、路径或媒体。

## 2. 可信边界与完整性门禁

应用服务只通过 Directing Workspace、Delivery Brief、Visual Bible 和 Directing Knowledge 的公开读服务解析上游，不跨模块读取私有表。创建 ShotPlan 时必须证明：

- Scene Version 及 Profile/Analysis/Staging/Coverage/Release/Binding 均为 current exact upstream；
- Coverage Unit、Beat、Action、Dialogue、Proposition 和 Spatial Anchor 属于当前 Scene；每个被引用 Coverage Unit 声明的 Beat/Action/Dialogue 均由 Shot anchors 完整保护；
- Subject、Attention、Focus 与 Eyeline 属于当前 Staging，Look/LookBinding 来自 released Visual Bible 且匹配 Scene 与 Story Entity；
- Cinematic Concept 存在于当前 Vocabulary；frame rate 与 Delivery 完全一致，尺寸和隐私不越过 Delivery；
- `min <= target <= max` 且全部为整数帧；锁定维度同时进入 Variation forbidden 与 Fallback never-change，锁定引用只能指向合同内 released Look；Unknown continuity 不得作为 ready 合同通过。

Sequence 只能引用同项目、同 Scene、current、approved、ready 且上游一致的 ShotPlanVersion。每个 occurrence 的使用时长必须位于 Plan 的帧范围内；所有 required Coverage Unit 必须由 Sequence 中的 Plans 覆盖。总帧由 occurrence 整数帧求和，frame rate 使用有理数，不经过浮点秒换算。

## 3. 结构编辑与历史

Create/Reorder 总是创建新的 ShotSequenceVersion，不修改旧 Manifest。Split 和 Merge 是独立 Command：

- Split 用一个 current occurrence 生成两个全新的 Shot identity、各自的 ShotPlan v1 和 `split` lineage，并在同一事务中生成 Sequence 新版本；
- Merge 只接受有序相邻 occurrence，生成一个全新的 Shot identity、`merge` lineage 和 Sequence 新版本；
- 原 Shot、Plan、occurrence 与 SequenceVersion 均不删除、不复用 ID，历史仍可查询。

所有正式写入具有 expected-current、规范化意图 fingerprint、幂等回执、ChangeSet、ImpactAssessment、Audit 和 Outbox。相同幂等意图重放原结果；冲突意图、过期 parent、非 current Plan、跨场/跨项目引用或无实际变化均稳定拒绝。上游变化只使工作区显示 stale/blocked/unknown，不静默迁移历史。

## 4. 存储、协议与桌面工作台

Project migration `0018_project_shot_contracts` 追加 Shot/Sequence identity、Plan/Sequence Version、occurrence Item、Dependency、Anchor/Subject/Concept Ref、lineage、ChangeSet/Impact、Command receipt、Audit 与 Outbox，并进入项目包外迁移前完整性备份。公共 Protocol v15 提供：

- `production.createShotPlanVersion`；
- `production.createShotSequenceVersion`；
- `production.reorderShotSequenceVersion`；
- `production.splitShot`；
- `production.mergeShots`；
- `production.getShotWorkspace`。

Main/Preload 只暴露以上具名、双向严格校验能力。Renderer“镜头合同与顺序”工作台可查看 exact upstream、校验状态、Plan/Sequence 历史、occurrence、派生镜号、总帧与 rational frame rate，并可建立 Plan、组装/同步 Sequence、上下重排、拆分和合并；不暴露通用 IPC、SQL、自由 JSON、Prompt 或 Workflow。

## 5. 验证与后续边界

契约和真实 SQLite 集成测试覆盖严格字段、幂等冲突、current/expected-current、Coverage anchor closure、Attention/Eyeline/Look/Concept/帧/策略校验、Sequence 完整覆盖、重排历史、Split/Merge 原子 lineage、迁移备份、Audit/Outbox 与 foreign-key integrity。桌面测试覆盖具名桥接和 occurrence 表单；packaged smoke 经公开协议从 current Coverage 创建两个 ShotPlan、Sequence v1、reorder v2 并查询完整历史。

StoryboardPanel/PanelVersion、草图 Artifact、DraftCheckpoint、连续性账本、Animatic 和 StoryboardRelease 已由 TASK-0041～TASK-0042 实现；Workflow Catalog/Capability/安全注册已由 TASK-0043 实现，Operation、Candidate 和 Adoption 仍属于 TASK-0044～TASK-0046。本模块不会拥有这些 Execution 或 Media 事实。
