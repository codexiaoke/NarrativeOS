# TASK-0034 结构化剧本 Scene/Beat/DialogueLine 工作台

状态：Completed

## 1. Goal

在已锁定 StoryBaseline 和 PlotPlanVersion 之上建立可修订、不可变的 StructuredScriptVersion，使 NarrativeOS 能通过稳定 ScriptScene、ScriptBeat、ScriptActionBlock 和 DialogueLine 身份编写格式中立剧本，并严格检查其对剧情契约、世界引用和披露边界的实现关系，而不把剧本文本变成第二事实真源。

## 2. Source requirements

- RPD 需求：剧本创作、场景结构、对白编辑与下游可追溯生产；
- Accepted ADR：ADR-0003、0004、0005、0006、0010、0011、0012、0013；
- 架构文档：`narrative-ontology-and-contracts.md`、`narrative-design-and-memory.md`、`modular-content-production-system.md`、`data-and-truth-model.md`、`media-production-and-delivery.md`；
- 模块文档：`docs/modules/narrative-foundation.md`；
- 关联 Task：TASK-0022、0023、0024、0030～0033；P0 顺序见 `docs/tasks/P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context and gap analysis

TASK-0033 已发布格式中立 PlotPlanVersion，但当前实现仍只能把外部 Artifact 登记为 `NarrativeRealizationVersion`，没有项目内可编辑、可定位的剧本结构。当前兼容点：

- `narrative_realizations` 已拥有 Target Canon 下 screenplay/prose 的稳定业务身份；本任务复用 screenplay realization identity，不建立第二个 Script 根身份；
- 既有 `narrative_realization_versions` 表达锁定 Artifact 的实现版本，不适合强塞可结构化编辑内容；`0012` 为同一 realization identity 新增显式 StructuredScriptVersion 子类，不修改已提交 migration；
- PlotPlanVersion 已提供 SceneContract/BeatContract、StoryBaseline、Canon、Branch/RealityFrame 和认知/披露约束；Structured Script 只引用它们，不反向修改 Contract；
- Desktop 已有 Story Bible/Cognition/Plot Planner 具名边界；本任务在同一 Narrative 工作台新增 Script Editor，不暴露通用 IPC；
- ScriptRelease、DeliveryBriefRelease 和下游 VersionDependency/ImpactAssessment 属于 TASK-0035，本任务只产生可被发布门禁锁定的工作对象版本。

### 3.1 上游设计就绪检查

- [x] Story Truth、Plot Contract、Script Realization 文本和下游 Shot 是正交对象；ScriptScene 不是 StoryEvent，ScriptBeat 不是 BeatContract；
- [x] Narrative 拥有 Structured Script；Production/Storyboard/Audio 后续只引用 ScriptSceneVersion/DialogueLineVersion，不反写剧本；
- [x] 复用稳定 NarrativeRealization identity；Script/Scene/Beat/ActionBlock/DialogueLine 拥有稳定 ID 和不可变 Version，整体修订具有内容哈希和 ChangeSet；
- [x] 本切片只写 Target Canon，强制锁定 source PlotPlanVersion 的 StoryBaseline/Canon/Branch/RealityFrame；不默认 latest；
- [x] 新增递增 `0012` migration 和 `0011 -> 0012` 项目外备份；不修改 `0001`～`0011`；
- [x] Script 文本可供后续 Prompt/Context、Storyboard、Voice/Subtitle 消费，但本任务不编译 Prompt、不创建 Shot/媒体、不自动执行 StateDelta；
- [x] ADR-0010/0012/0013 已确定 Realization、Version/Release 和 Candidate/Adoption 边界；本切片不需新增 ADR。

## 4. In scope

- 定义 StructuredScript 为 `screenplay` NarrativeRealization 的类型化实现子类；项目可有多个 realization，每个有唯一当前 StructuredScriptVersion；
- 定义不可变 StructuredScriptVersion：锁定 PlotPlanVersion、StoryBaseline、Canon/Branch/RealityFrame、语言、内容哈希、createdBy/At、review status 和修订原因；
- 定义 `ScriptScene/Version`：稳定 ID、对应 SceneContract ID、顺序、场景标题/摘要、进出场文本与产出备注；
- 定义 `ScriptBeat/Version`：稳定 ID、对应 BeatContract ID、父 ScriptScene、连续顺序、目标实现摘要；
- 定义 `ScriptActionBlock/Version`：稳定 ID、父 ScriptBeat、与 DialogueLine 共用的连续 element order、行动文本与 StoryEvent refs；
- 定义 `DialogueLine/Version`：稳定 ID、父 ScriptBeat、element order、说话 Character、文本、语言、情绪/意图、画外音、目标时长、Proposition/Event refs；
- 使用单一 `narrative.saveStructuredScriptVersion` Command 保存完整类型化快照；首次建立 realization 和稳定子对象，后续版使用 expected current version 乐观并发并保留历史；
- 提供 `narrative.getStructuredScript` 读取当前/历史版本，以及 `narrative.analyzeStructuredScript` 返回未实现 Scene/Beat Contract、未实现允许披露、无表意元素 Beat 等稳定诊断；
- 确定性校验所有 ID/顺序/父子引用、Contract 映射、说话者在场、Event/Proposition 坐标、required/forbidden Event、allowed/must-not-reveal；
- 新增 Protocol v9、`0012` migration、幂等回执、ScriptChangeSet、Audit/Outbox、具名 Main/Preload、最小 Script Workbench UI、测试、模块文档和打包态 smoke。

## 5. Out of scope

- DeliveryBriefRelease、ScriptRelease、Release 状态机、VersionDependency、ImpactAssessment 和下游 stale 计算（TASK-0035）；
- Rich-text/Final Draft/FDX/Fountain 导入导出、分页、格式化布局、多人协同、字符偏移 Anchor 和通用文档 CRDT；
- AI Writer Candidate、自动续写/采用、剧本解析、向量检索、ContextSnapshot 和 Prompt 编译；
- 执行 StoryEvent/StateDelta、自动改写角色认知/观众披露、从文本推断世界事实或剧情义务兑现；
- ShotSequence/ShotPlan/Storyboard、VoiceTake、Subtitle/Timeline 和媒体生成；下游只在后续锁定正式 ScriptRelease。

## 6. Architecture constraints

- ScriptScene 是 Narrative Realization 结构对象，不是 SceneContract、StoryEvent 或 Production ShotSequence；同一概念的 ID 类型不得混用；
- 剧本快照必须是有界且类型化 Aggregate，不提供公共 SQL、通用 CRUD、JSON/EAV/patch 或不稳定字符偏移；
- 首版后 narrativeRealizationId 不变；修订必须携带 expected current version，子对象稳定 ID 可保留/增加/移除，旧版不可修改；
- 保存的 ScriptVersion 必须锁定明确 PlotPlanVersion，其 StoryBaseline/Canon/Branch/RealityFrame 必须与请求坐标完全一致；后续 PlotPlan 变化不静默改写旧 ScriptVersion；
- 同一 ScriptVersion 中 Scene/Beat/element order 唯一连续；SceneContract/BeatContract 映射不重复；Dialogue 说话者必须是锁定 StoryBaseline 中 Character 并出现在对应 SceneContract；
- DialogueLine 通信 Proposition 必须属于锁定 Baseline，且必须是对应 SceneContract 的 allowed reveal；mustNotReveal 或未允许提前披露明确失败；
- Action/Dialogue 引用的 Event 必须属于锁定 Baseline/Branch/RealityFrame，并不得命中该 SceneContract 的 forbidden Event；
- StructuredScriptVersion 保存为 `draft` 工作对象版本，可部分实现 Contract；完整性不足返回诊断，由 TASK-0035 的 ScriptRelease 门禁决定是否可发布；
- 所有正式保存通过 Kernel Command Bus；Renderer 只保有未保存表单草稿，不得成为剧本事实真源。

## 7. Acceptance criteria

- [x] 首次保存生成稳定 screenplay NarrativeRealization、StructuredScriptVersion、稳定子对象、内容哈希、ScriptChangeSet、Audit/Outbox；不新增或修改 StoryBaseline 成员；
- [x] 后续保存保留 realization/子对象 identity 和完整历史，stale expected version 失败；相同幂等意图重放不重复，复用键不同意图冲突；
- [x] Scene/Beat/Action/Dialogue 的类型、引用、唯一性、连续顺序、父子关系和文本上限由严格公共 Schema、领域校验和数据库共同约束；
- [x] ScriptVersion 锁定明确 PlotPlanVersion 及其 StoryBaseline/Canon/Branch/RealityFrame；历史查询和诊断不随 current PlotPlan 漂移；
- [x] 重复 Contract 映射、不在场/跨 Baseline 说话者、错误 Event/Proposition、forbidden Event 和 must-not/unauthorized reveal 在交易写入前明确失败；
- [x] `analyzeStructuredScript` 对部分草稿确定性返回未实现 Scene/Beat/allowed reveal 和空 Beat 等稳定 code/owner ref，不自动改写草稿；
- [x] Renderer 只通过具名 Preload/Main 能力编写并保存最小 Scene + Beat + Action + Dialogue，读取/诊断当前版本，不暴露 SQL、路径、通用 IPC 或自由 JSON；
- [x] `0011` 项目升级前生成 `before-0012_project_structured_script` 外部备份，PlotPlan/StoryBaseline/认知/披露保持不变，Structured Script 集合为空；
- [x] 打包态 smoke 在 PlotPlan get/analyze 后完成 StructuredScript save/get/analyze，日志输出稳定 script version 和诊断摘要。

## 8. Allowed changes

- 允许修改：`packages/contracts`、`apps/kernel` Narrative/迁移/备份、`apps/desktop` 具名 IPC/Preload/剧本工作台、相关测试和文档；
- 允许新增：Structured Script 契约/领域/仓储文件、`0012` migration、严格 Fixture 和最小 Script Workbench UI。

## 9. Forbidden changes

- 不允许修改：已有 migration、已完成 Task、其他上下文内部表、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新生产依赖、通用文档数据库/JSON Patch/CRDT、不稳定字符偏移、AI 自动采用、Shot/媒体/音频/时间线空表或第二 Story Truth。

## 10. Validation

- 单元测试：内容哈希、稳定 ID/顺序/父子图、Contract 映射、允许/禁止披露和诊断 stable code；
- 契约/集成测试：严格 Zod、真实 SQLite、首保存/修订/历史、幂等/并发、Plot/Story 坐标、Character/Event/Proposition/披露校验、事务回滚、重启、`0011 -> 0012` 备份和无路径 DTO；
- 类型与静态检查：全仓 typecheck、lint、任务文件 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态 StructuredScript save → get → analyze；
- 人工验收：剧本工作台显示 Contract 绑定与草稿版本，不提供“同步为世界事实”或“执行 Delta”按钮。

## 11. Data, security and migration

- 数据变更：新增 Project `0012` migration，保存 StructuredScript/Version、类型化 Scene/Beat/Action/Dialogue 快照行、ScriptChangeSet、Command receipt、Audit/Outbox；不修改 `0011`；
- 权限/隐私影响：剧本文本只在项目 SQLite 内作为结构化私有内容保存，不写日志、Audit/Outbox 或路径 DTO；日志只记稳定 ID、版本和数量；
- 回退方案：代码按单一 Commit 回退；研究库从项目外 `before-0012_*` 备份恢复副本，不承诺旧应用写入新 Schema。

## 12. Open questions

None。P0 使用完整类型化快照保存不可变草稿版本；局部 patch/协作编辑、AI Writer Candidate、ScriptRelease 和下游影响属于后续任务，不阻塞本切片。

## 13. Completion evidence

- 修改摘要：新增 Protocol v9 的 Structured Script 严格契约、领域校验/诊断、`0012` 规范化持久化与 `0011 -> 0012` 项目外备份、Command/Query Bus 服务、具名 Main/Preload、最小剧本工作台和打包冒烟链路；首次保存既可创建新 screenplay realization，也可为已登记 realization 附加结构化子类。
- 验收映射：Contract 与领域测试覆盖严格 DTO、内容哈希和稳定诊断；真实 SQLite 集成覆盖首版/修订/历史、幂等、乐观并发、Story Truth 不变、错误说话者、已有 realization 附加、重启和迁移备份；IPC/Preload/Renderer 测试覆盖无路径具名边界和工作台装载；打包冒烟覆盖 PlotPlan → StructuredScript save/get/analyze。
- 执行的验证及结果：`git diff --check` 通过；受影响文件 Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（29 files / 119 tests）；`pnpm package` 通过；`pnpm smoke` 通过，生产包日志为 Protocol 9、PlotPlan v1、StructuredScript v1、1 条 DialogueLine、0 条 Structured Script diagnostic。
- 未执行验证和原因：未运行会扫描用户未跟踪需求文档的全仓 `pnpm format:check`；该文件不属于本任务且按指令不得修改，已对本任务全部变更文件执行 Prettier 并通过。未进行真实用户交互式人工验收；Renderer DOM 测试、边界测试与生产包 smoke 已覆盖本切片可自动验证路径。
- 已知限制：StructuredScriptVersion 仍是 `draft`；ScriptRelease、发布门禁、DeliveryBrief 和下游依赖影响进入 TASK-0035。当前最小 UI 面向单 Scene/Beat 快速编写，不包含富文本、FDX/Fountain、协作编辑或 AI 自动采用。
- Commit：`f609e69 feat(narrative): add structured script workbench`。
