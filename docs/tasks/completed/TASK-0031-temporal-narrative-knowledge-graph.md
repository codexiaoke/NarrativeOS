# TASK-0031 时态 Narrative Knowledge Graph

状态：Completed

## 1. Goal

在 TASK-0030 锁定的 Ontology Release 上建立首个可写、可追溯、可按 Story Baseline 与世界时间查询的 Narrative Knowledge Graph 纵向切片，使用户能够创建核心 Story Entity、记录 Story Event、声明或结束正式 Story Assertion，并得到带证据的世界状态，而不是把 Story Bible 保存在自由文本、React Store 或图投影中。

## 2. Source requirements

- RPD 需求：ST-001～ST-009；
- Accepted ADR：ADR-0003、ADR-0005、ADR-0006、ADR-0010、ADR-0011；
- 架构文档：`narrative-ontology-and-contracts.md` 第 1～6、10～14 节，`narrative-design-and-memory.md`，`data-and-truth-model.md`；
- 模块文档：`docs/modules/narrative-foundation.md`；
- 关联 Task：TASK-0022、TASK-0023、TASK-0030；P0 顺序见 `docs/tasks/P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context

TASK-0030 已发布并项目锁定 `core:narrative:v1`，但当前 StoryBaseline 仍是空事实占位：没有稳定 Story Entity/Event 身份、世界有效时间、系统记录时间、分支/reality frame、正式 Assertion、Evidence 或 FactChangeSet，也无法回答“某个 Story Baseline 的某一世界时刻，角色在哪里、属于谁或持有什么”。如果直接为角色表追加当前地点等字段，会丢失历史、分支、冲突、证据和审核语义；如果只写通用三元组，又会把 Entity/Event 的领域不变量退化成 EAV。

### 3.1 上游设计就绪检查

- [x] Story Entity、Story Event、Story Assertion、Evidence、FactChangeSet、Branch/RealityFrame 和可重建 Graph Projection 已拆成正交概念；Entity/Event 使用明确领域表，Assertion 只承载可扩展时态声明；
- [x] 所有正式事实由 Narrative 拥有并只经 Command Bus 写入；Ontology 只定义 Schema，Renderer/AI/索引/图布局都不是事实所有者；
- [x] Entity/Event 使用稳定身份和不可变 Version，Assertion 与 FactChangeSet 追加写入；每次正式变更创建新 StoryBaseline，查询显式锁定 Baseline；
- [x] Source/Target Canon、Branch 与 RealityFrame 全部进入写入和查询键；本任务不把 Source 声称自动投影为 Target Truth；
- [x] 新增严格递增 `0009` migration，不修改 `0001`～`0008`；研究期没有线上兼容包袱，因此不做旧自由字段或 Content Form 的语义映射；已有空 Baseline 只补齐 main Branch/RealityFrame 元数据，不伪造事实；
- [x] 时态事实将直接约束后续认知/披露、剧情契约、Prompt/ContextSnapshot、连续性、视觉、镜头和时间线；本任务只发布 Narrative 查询 DTO，不提前创建下游资产；
- [x] ADR-0006 已接受规范领域表 + Assertion + 可重建图投影、双时间和版本化本体，无需新增 ADR。

## 4. In scope

- 定义 `StoryEntity/Version`，P0 允许 Character、Location、Organization、Prop、Concept、WorldRule，并按当前项目 Ontology Release 校验稳定 Type ID；
- 定义 `StoryEvent/Version`，覆盖 P0 Event Type、参与者角色、Location、Branch/RealityFrame 和半开世界时间范围；
- 定义 Entity/Event NodeRef、Relation Assertion 与类型化 Scalar Assertion；对象实体与标量互斥，写入前校验 Relation domain/range 或 Field owner/value kind；
- 定义 `StoryEvidence`，首切片支持 author decision 和锁定 SourceDocumentVersion locator；Evidence、assertionKind、reviewStatus、confidence、world/discourse range、ontology release、supersedes/retracts 均持久化；
- 提供具名 `narrative.createStoryEntity`、`narrative.recordStoryEvent`、`narrative.assertStoryFact`、`narrative.endStoryAssertion` Command；每次命令创建 FactChangeSet、新 StoryBaseline 和同事务 Audit/Outbox，支持幂等与 expected baseline 乐观并发；
- 提供 `narrative.getWorldStateAt` Query，显式接受 project/canon/baseline/branch/realityFrame/world ordinal/review scope 和可选实体过滤，返回当时有效 Entity/Event/Assertion、Evidence 与受控 conflict set；
- 在故事工作台提供最小 Story Bible 面板：创建核心实体、选择实体关系/时间范围、查看指定世界序位的事实；不提供任意 JSON、SQL 或通用图编辑器；
- 新增 `0009` migration、外部备份、contracts、领域校验、SQLite、Kernel/Main/Preload、UI、测试、模块文档和打包态 smoke。

## 5. Out of scope

- CharacterEpistemicState、AudienceDisclosureState 和 Proposition 认知/披露状态（TASK-0032）；
- PlotThread、DramaticObligation、Arc/Scene/Beat/Climax Contract（TASK-0033）；
- ScriptScene、DialogueLine、正文解析、AI 抽取、批量 Proposal 评审或实体消歧/合并；
- 高阶信念、复杂互动分支求解、自定义 Ontology、StoryRule Engine、Neo4j/RDF、向量检索和图可视化；
- Source Canon 的手工 Story Graph 编辑与来源文本解析/采用；本切片允许 SourceDocumentVersion 为 Target `adaptation_decision` 提供证据，并拒绝把 `source_explicit` 写入 Target；
- 从 Creative Classification、Delivery、文档文本或模型置信度自动生成或采用正式事实。

## 6. Architecture constraints

- Story Entity/Event 的稳定身份和版本不能只存在于 Assertion；当前位置、成员、持有等时态状态不能覆盖 Entity 基础版本；
- StoryBaseline 是不可变事实集合；每个变更锁定父 Baseline、Ontology Release、Branch 和新成员集合，当前指针只在同一事务成功后推进；
- 世界有效时间采用半开 ordinal 区间 `[start, end)`；系统记录时间使用不可变 createdAt/supersession；discourse range 与 world range 不混用；
- Source/Target Canon、Branch 和 RealityFrame 必须严格匹配，不允许查询或写入时静默回退到“当前/最新”；
- Relation/Field 在写入时用项目绑定的 Ontology Release 校验；inverse 只作为受控查询视图，不双写第二份正式事实；
- `model_proposal`、`source_inferred` 不能通过本任务的用户确认 Command 伪装为 accepted `source_explicit`；候选留给后续 Proposal 工作流；
- 图邻接、当前状态缓存和 UI 布局若实现只能从规范表重建，不能成为第二真源。

## 7. Acceptance criteria

- [x] 初始化 Narrative 后存在 main Branch 与 main RealityFrame；未初始化项目不生成 Story Graph 业务行；
- [x] 创建 Entity/Event/Assertion 均生成稳定身份、不可变版本、FactChangeSet、新 StoryBaseline、Audit/Outbox，幂等重放不重复，expected baseline 不匹配返回冲突；
- [x] Relation domain/range、Field owner/value kind、对象/标量互斥、Canon/Branch/RealityFrame、半开时间范围和 SourceDocument Evidence 归属均在运行时与数据库边界校验；
- [x] `located_at/member_of/possesses` 等冲突策略在重叠时间产生受控 conflict set 或明确拒绝，不能按“最新行”静默获胜；结束 Assertion 后旧 Baseline 仍可查询、当前 Baseline 在结束序位后不再返回；
- [x] `getWorldStateAt` 锁定明确 Baseline，不接受不存在或跨项目引用；返回确定排序、Evidence、ReviewStatus、版本和冲突，不暴露路径、正文或数据库实现；
- [x] Source Evidence 不会把 `source_explicit` 写入 Target；main/替代 Branch 与 main/dream RealityFrame 互不污染；闪回通过 discourse range 表达，不改写 world time；
- [x] Renderer 可创建实体和关系事实并按世界序位读取状态，所有写入走 Preload/Main/Kernel 具名能力；
- [x] 查询从规范事实和基线成员关系重建，未持久化邻接投影；分类或 AI 输出不会进入 Story Bible；
- [x] `0008` 研究库升级前生成 `before-0009_project_temporal_narrative_graph` 外部备份，既有空 Baseline 保持空事实；打包态 smoke 完成 Entity→Assertion→WorldState Query。

## 8. Allowed changes

- 允许修改：`packages/contracts`、`apps/kernel` Narrative/迁移/备份、`apps/desktop` 固定 IPC/Preload/故事工作台、相关测试和文档；
- 允许新增：Temporal Narrative Graph 领域文件、`0009` migration、严格 Fixture 和最小 Story Bible UI。

## 9. Forbidden changes

- 不允许修改：已有 migration、已完成 Task、其他上下文内部表、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新生产依赖、通用 EAV/CRUD、任意 JSON Patch、任意脚本规则、跨上下文 SQL、自动采用、图数据库或提前创建 TASK-0032+ 空表。

## 10. Validation

- 单元测试：time range、Ontology domain/range/value kind、inverse、冲突、版本/基线与 Source/Target/Branch/Frame 不变量；
- 契约/集成测试：严格 Zod、幂等/乐观并发、真实 SQLite 初始化与 `0008` 升级备份、历史 Baseline、结束/冲突、重启恢复、无路径 DTO；
- 类型与静态检查：全仓 typecheck、lint、Git 跟踪文件 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态 Entity→Assertion→WorldState Query；
- 人工验收：故事工作台只暴露受控 Type/Relation/时间/Evidence，不允许自由三元组或内部存储字段。

## 11. Data, security and migration

- 数据变更：新增 Project `0009` migration，保存 Branch/RealityFrame、Entity/Event Version、Assertion/Evidence、FactChangeSet、StoryBaseline membership、Command receipt、Audit/Outbox；不修改 `0008`；
- 权限/隐私影响：Source Evidence 只返回锁定业务 ID 与受控 locator/label，不返回正文或路径；查询有界并限制路径深度为零（世界状态，不做任意图遍历）；
- 回退方案：代码按单一 Commit 回退；研究库从项目外 `before-0009_*` 备份恢复副本，不承诺旧应用写入新 Schema。

## 12. Open questions

None。批量 AI FactChangeSet、实体合并、自定义分支编辑器和图可视化明确留给后续任务，不阻塞 P0 手工事实闭环。

## 13. Completion evidence

- 修改摘要：发布 Protocol v6 时态图谱契约与 `0009` migration；实现 Entity/Event/Assertion/Termination、Evidence、FactChangeSet、不可变基线成员关系、具名 Kernel/Main/Preload 能力、Story Bible UI 和打包态 smoke；
- 验收映射：真实 SQLite 测试覆盖初始化空图、Entity/Event/Relation/Scalar、Ontology 校验、幂等/并发、重叠冲突、历史基线、终止、逆关系视图、分支/现实帧隔离、Source Evidence 和迁移恢复；桌面测试覆盖固定能力与完整 UI 交互；
- 执行的验证及结果：Git 跟踪文件 Prettier 通过；ESLint 通过；全仓 typecheck 通过；21 个测试文件共 98 项通过；Electron 打包态 smoke 通过并报告 2 Entity、1 Assertion、13 Type、16 Field、14 Relation；
- 未执行验证和原因：根级 `pnpm format:check` 会扫描用户保留且不纳入任务的未跟踪 `NarrativeOS_功能需求明细.md`，因此使用 `git ls-files ... prettier --check --ignore-unknown` 对全部版本控制文件执行等价检查；
- 已知限制：Source Canon 手工图谱编辑、来源解析/Proposal 采用、Branch/RealityFrame 创建 UI 和图可视化留给后续切片；本切片只开放 Target Story Bible 编辑，并允许锁定 SourceDocument 作为改编决定证据；
- Commit：`0057593 feat(narrative): implement temporal story graph`。
