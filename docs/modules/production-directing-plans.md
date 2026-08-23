# Production Directing Plans

状态：Accepted

本模块记录 TASK-0039 实现的 Production Storyboard 前置计划链。它把项目导演原则、逐场戏剧解释、空间调度和可剪辑覆盖拆成四类独立版本对象，为后续 ShotPlan 提供确切、可追踪且不依赖 Prompt 猜测的输入。

## 1. 事实所有权与版本链

Production Storyboard 是 `DirectingProfileVersion`、`SceneDramaticAnalysisVersion`、`StagingPlanVersion` 与 `CoveragePlanVersion` 的唯一所有者。依赖方向固定为：

```text
DirectingProfileVersion
  -> SceneDramaticAnalysisVersion
  -> StagingPlanVersion
  -> CoveragePlanVersion
  -> TASK-0040 ShotPlan
```

Profile 锁定确切 DeliveryBriefRelease、ScriptRelease、VisualBibleRelease、CinematicVocabularyRelease、DirectingRulePackRelease 和项目 DirectingKnowledgeBindingVersion。Analysis 锚定确切 Script Scene Version、全部 Beat、必需 Dialogue 与观众信息；Staging 锚定 Analysis、Visual Bible、Story Entity、空间 Anchor、Beat 和 Action；Coverage 锚定 Analysis 与 Staging，并显式保护必需 Beat、Dialogue、Action 和表演动作。

四类对象分别拥有稳定 identity、不可变 Version、parent/current binding、expected-current 和内容哈希。每次正式变更生成 ChangeSet 与 ImpactAssessment；更新上游只使投影变成 `fresh / stale / blocked / unknown`，不修改历史，也不自动重算。

## 2. 边界校验

Production 不读取 Narrative、Visual Development、Workspace & Project 或 Library 的私有表。应用服务通过公开只读服务解析当前 Release 与 Binding，再校验：

- Profile 中的电影语言 Concept 必须存在于当前锁定 Vocabulary；POV Character 必须存在于 ScriptRelease 对应 Story Baseline；
- Analysis 必须逐一覆盖 released Scene 的全部 Beat，且 Dialogue、Proposition 和 Entity 引用不得越过 Scene/Story 边界；
- Staging 只接受 current Analysis，参与者必须是已知 Story Entity 且在 released Visual Bible 中存在 Look，Movement 的 Beat/Action 必须属于当前 Scene；
- Coverage 只接受 current 且匹配的 Analysis/Staging，required Coverage 必须保护全部分析 Beat、必需 Dialogue 和已调度 Action；缺失时拒绝整个事务，不产生部分写入。

相同幂等键与相同意图重放原结果；不同意图、过期 expected-current、非 current 父版本、跨项目/跨场引用和无实际变化均以稳定错误拒绝。Renderer、Main 与 Preload 不暴露 SQL、路径、通用 IPC 或自由 JSON 计划入口。

## 3. 存储与公共能力

Project migration `0017_project_directing_plans` 追加规范化 identity/version/current、Dependency、Anchor Ref、ChangeSet/Field、ImpactAssessment/Item、Command receipt、Audit 与 Outbox 表，并纳入项目包外的迁移前完整性备份。版本快照经严格 Schema 序列化，关系索引用于追踪依赖和锚点；历史版本不可修改。

Protocol v14 提供：

- `production.createDirectingProfileVersion`；
- `production.createSceneDramaticAnalysisVersion`；
- `production.createStagingPlanVersion`；
- `production.createCoveragePlanVersion`；
- `production.getDirectingWorkspace`。

组合 Query 返回确切上游、current Profile、逐场 current 链、各层历史、锚点摘要和新鲜度原因。它是只读投影，不成为新的事实真源。

## 4. 工作台与验证

桌面“导演方案与覆盖”工作台展示六项上游依赖、电影语言 Concept、Scene/Beat/Action/Dialogue/Entity 数量、四层 current Version、历史计数与新鲜度。用户必须依次显式保存四层版本；Coverage 按钮只形成覆盖合同，不产生 Shot 或媒体。

契约、SQLite、IPC、Preload 与 Renderer 测试覆盖严格输入、版本链、锚点门禁、幂等/并发、迁移备份、历史与 stale 投影。打包态 smoke 通过公开协议完成项目、Story/Script、Delivery、Visual Bible、Knowledge Binding、Profile、Analysis、Staging、Coverage 与 Workspace Query，确认 Protocol v14 和四层 v1。
