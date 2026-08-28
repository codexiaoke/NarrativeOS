# ADR-0019 Kernel 持有的引导式故事开发工作流

- 状态：Accepted
- 日期：2026-08-25
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0065、TASK-0066、TASK-0067、TASK-0068
- 替代：None
- 被替代：None

> 运行时说明：ADR-0023 已替代本文关于 Pi Agent Core 和独立 Agent Host 的实现选择；Kernel Workflow、Stage、Candidate、Adoption 与事实边界继续有效。

## Context

NarrativeOS 已实现 StoryDesign/StoryBaseline、本体、时态 Story Graph、角色认知、PlotPlan、StructuredScript，以及首个 Story Architect + Pi Agent Core 候选闭环。但是当前故事工作台顶部阶段只是 Renderer 本地视图状态，右侧 Agent 只生成标题、Logline、主题和理由。系统没有保存用户处于哪个创作阶段、每一步需要什么输入、完成了什么输出、上游变化后哪些步骤需要复核，也没有把 AgentPreset、ContextPolicy、ProposalTool 和采用命令绑定到阶段。

这种界面在工程上证明了模型调用与显式采用边界，却不能表达“项目 → 故事 → 剧情 → 剧本 → 导演分镜”的创作过程。继续往右侧面板增加生成按钮会把工作流、聊天、候选评审和正式事实混在一起，并诱导 Agent 建立第二套业务写路径。

ADR-0008 曾决定 Kernel 独占确定性 Workflow、运行时只执行当前节点的模型/工具循环；ADR-0013 已决定所有生成先形成 Candidate，再由拥有模块显式采用。ADR-0023 后由 DSH 承担该受控运行时职责。现在需要把这些架构结论落实为可见、可恢复、可回退的故事开发流程。

## Decision drivers

- 用户体验：用户随时知道当前阶段、缺失输入、AI 正在做什么、候选会改变什么以及下一步；
- 单一真源：Workflow 只协调并引用 Narrative 正式版本，不复制人物、事件、剧情或剧本文本；
- 可回退：阶段可重访、分支和复核，不退化为一次性线性向导；
- AI 安全：不同阶段只获得最小 Context 和类型化 ProposalTool，不能使用万能 CRUD、SQL、文件或 Shell；
- 影响追踪：已完成阶段引用的上游版本变化后显式变为 stale，不静默保持“完成”；
- 可扩展：新增阶段、AgentPreset、ToolPolicy 或 UI 视图不修改 Pi 核心循环；
- 可测试：阶段门禁、状态、采用、恢复和页面导航可确定性验证。

## Options considered

### Option A：右侧通用 AI 助手

实现简单，但阶段、输入、输出、版本、门禁和采用都依赖聊天上下文，无法恢复或审计，不采用。

### Option B：严格线性 Wizard

步骤清楚，但故事创作需要反复修改人物、事件、剧情和场景；锁死回退会迫使用户绕过工作流，不采用。

### Option C：Kernel 引导式 Workflow + 阶段工作区 + 受控 Agent

Kernel 保存工作流选择和完成记录，动态评估正式产物门禁；用户可以重访阶段，AI 只提出当前阶段候选。采用后由 Narrative 正式 Command 写入既有 Aggregate，工作流再根据引用与指纹刷新。采用此方案。

## Decision

### 1. 工作流身份与事实边界

发布内置不可变 `StoryDevelopmentWorkflowDefinitionRelease`：

- Release ID：`nos.workflow.story-development:v1`；
- Stage ID 使用稳定命名空间语义，不使用显示名称作为身份；
- Definition 声明顺序、前置、Gate Policy、AgentPreset/Skill/ContextPolicy/ToolPolicy、候选类型和拥有模块；
- Definition Release 属于 Library/平台种子；项目中的 `StoryDevelopmentWorkflowRun` 属于 Narrative 的创作协调层；
- WorkflowRun 只保存当前阶段、显式完成记录、版本和审计，不保存人物、事件、关系、PlotPlan 或 Script 副本；
- Stage 输出引用 Narrative 的 StoryDesignVersion、StoryBaseline、Story Graph、PlotPlanVersion、诊断快照或交接快照。

工作流不是第二个 Story Bible、PlotPlan 或 Conversation Script。阶段状态也不能反向决定事实是否存在；正式版本仍由各自 Aggregate 和 Command 拥有。

### 2. 首个 Workflow Definition

| 顺序 | Stage ID | 显示名称 | 主要正式输入/输出 | Agent/工具方向 |
|---:|---|---|---|---|
| 1 | `creative_brief` | 创作设定 | Project Delivery、原创/改编模式、Source/Target Canon、Narrative Classification | Brief Analyst；只读分类/来源查询与 Brief Proposal |
| 2 | `story_core` | 故事核心 | StoryDesignVersion、StoryBaseline | Story Architect；Story Core Candidate |
| 3 | `world_building` | 人物与世界 | StoryEntityVersion、StoryAssertion、StoryBaseline | World/Character Designer；Entity/Relation/Fact ChangeSet Proposal |
| 4 | `storyline` | 故事线 | StoryEventVersion、StateDelta、Causal Relation、StoryBaseline | Story Architect；Event/State/Causal ChangeSet Proposal |
| 5 | `plot_structure` | 剧情结构 | PlotThread、Arc、Obligation、Climax、PlotPlanVersion | Plot Planner；PlotPlan Candidate |
| 6 | `scene_planning` | 场景规划 | SceneContract、BeatContract、DisclosureContract、PlotPlanVersion | Scene Planner；Scene/Beat Candidate |
| 7 | `validation` | 验证与锁定 | Story Graph conflicts、Plot diagnostics、认知/披露与连续性 Finding | Continuity Auditor / Drama Critic；Finding 与 Repair Proposal，不直接改写 |
| 8 | `script_handoff` | 剧本交接 | 锁定 StoryBaseline、PlotPlanVersion、Ontology 与 Target Canon | Handoff Compiler；创建受控 Script Generation Intent 或进入剧本工作台 |

`creative_brief` 不把 Delivery、Narrative 和 Visual 分类重新混成一个 ProjectType；它只组合只读快照和用户确认的创作约束。原创工作流只操作 Target Canon；改编项目的 Source Canon 抽取与采用保持独立，不能被目标阶段覆盖。

### 3. 状态、门禁与回退

阶段的可用性与用户当前选择是正交状态：

- `readiness`：`blocked | ready | complete | stale`；
- `isActive`：当前画布正在编辑的阶段；
- `GateRequirement`：稳定 requirement ID、状态、消息、证据/版本引用和是否硬阻塞；
- `StageCompletion`：完成时锁定输出引用、输出指纹、用户理由、时间和 Workflow 版本。

阶段只有在前置完成且当前硬门禁满足时才能显式完成。软诊断允许用户带理由完成；硬冲突必须先修复。完成不是永久布尔值：若当前正式输出引用或指纹与 Completion 不一致，阶段变为 `stale`，其下游显示需要复核。系统不能因用户点击阶段导航就自动完成，也不能因 Agent Run 成功自动推进。

用户可随时重访已解锁阶段、比较旧候选或手工编辑。重新完成 stale 阶段会创建新的 Completion 记录，不覆写历史。WorkflowRun 完成只表示故事已形成可交接输入，不代表剧本、分镜或媒体已经发布。

### 4. Agent 与 ProposalTool

DSH 主/子 Agent 只负责当前 ExecutionSpec 内的模型/工具循环。Kernel 根据 Stage Definition 编译 P0–P6、锁定 ContextSnapshot、签发最小 ToolPolicy，并在两侧复验 Schema。

阶段工具按领域拆分，不提供万能 `create/update/delete`：

- QueryTool：本体、当前实体/事件/事实、认知、披露、剧情和诊断的有界查询；
- ProposalTool：`propose_story_core_revision`、`propose_entity_changeset`、`propose_fact_changeset`、`propose_event_changeset`、`propose_plot_plan`、`propose_scene_plan`、`propose_script_handoff`；
- CommandTool：首期不直接授予模型。用户在候选评审中触发拥有模块的显式 Adopt Command；
- JobTool：长时间生成后续通过 DurableOperation 接入，不由 DSH Session 代替。

Proposal 的 create/update/end/delete 语义引用稳定业务 ID 和 expected base Version；“删除”正式事实必须表达为 end/retract/deprecate 或领域专用 Command，不物理删除历史。模型请求扩大范围时返回 Scope Expansion Proposal，不能自行进入其他阶段。

### 5. 候选、采用与影响

每个 Candidate 绑定 WorkflowRun、Stage ID、base StoryBaseline/PlotPlan、Prompt、Context、模型、Attempt、ChangeSet 和验证报告。候选必须在中间主画布展示结构化内容、Diff、硬/软 Finding、影响和 Provenance；右侧只显示 Agent 对话、建议、上下文和运行状态。

采用按拥有模块执行：

- 故事核心创建新的 StoryDesignVersion/StoryBaseline；
- 人物世界和故事线通过类型化 Narrative ChangeSet 创建实体/事件/断言新版本及 StoryBaseline；
- 剧情/场景通过 PlotPlan Adopt/Publish Command 创建 PlotPlanVersion；
- 验证阶段只采用 Repair Directive 或带理由确认，不让 Critic 自动修改事实；
- 剧本交接锁定明确 StoryBaseline/PlotPlan/Ontology，不读取模糊的“当前最新”。

采用完成后重新计算阶段门禁和下游 stale 状态。Candidate 拒绝、Agent 取消、失败、Token 流或 Tool success 都不能改变正式版本或阶段完成状态。

### 6. UI 结构

故事工作台使用三栏布局：

- 顶部：作品身份、当前基线、总体进度、Kernel 计算的当前建议与待确认数量；Workflow Stage 是紧凑状态，不作为要求用户理解的主导航；
- 左侧：跨阶段稳定的故事内容目录，包括作品设定、故事核心、人物、世界、关系与规则、故事线、剧情结构、场景，以及集中待确认、诊断与版本入口；
- 中间：当前内容的正式投影、图谱/时间线/剧情板，以及对应 AI Candidate、Diff、验证和采用；
- 右侧：位置稳定的自然语言对话流；系统根据当前内容映射到受控专业 Agent、ContextPolicy 和 Proposal Tool；
- 底部：当前 Baseline/PlotPlan、冲突、下游影响和保存状态。

AI 是阶段执行者和协作者，不是右侧孤立的“生成按钮”。手工 UI 与 Agent 使用相同 Narrative Commands；DSH 不拥有另一套 CRUD。
内容目录只是可刷新、可分享的 Renderer 导航投影，不拥有业务状态。浏览目录不得隐式 Activate、Complete 或 Adopt Workflow；只有用户明确继续创作、采用候选或确认阶段时才能调用相应 Command。

### 7. 迁移与恢复

- 新增递增 Project migration，绝不修改旧 migration；
- 旧项目没有 WorkflowRun 时，Query 返回由当前正式产物计算的默认未持久化快照；首次激活/完成阶段时幂等创建 Run；
- 已有 StoryCoreCandidate 映射到 `story_core`，保留 Run/Candidate/Adoption 血缘；
- Workflow 定义升级使用新 Release ID 和显式迁移/重基线，不原地改写 v1；
- Kernel/DSH 重启后从正式 Run、Stage Completion、Candidate 和锁定 Snapshot 恢复；无法恢复的 Agent Attempt 标记 interrupted，不猜测完成。

## Consequences

### Positive

- 用户可以按明确创作步骤与 AI 协作，同时自由回退和分支；
- 当前 UI 阶段、正式版本、候选和 Agent Run 有一致可恢复语义；
- 本体、知识图谱和 PlotPlan 成为 Agent 的真实输入和输出边界，不只是旁边的可视化；
- 新增角色或工具只需发布 Stage/Agent/Tool Policy 版本，不修改 Pi 核心循环；
- 上游变化会使下游显式 stale，避免错误地继续生成剧本和分镜。

### Negative

- 需要维护 Workflow Projection、阶段 Gate、阶段专用 ChangeSet 和更复杂的候选评审 UI；
- 部分阶段的“完成”含创作判断，不能全部自动化；
- 多阶段 Candidate 和上下文会增加项目数据库体积。

### Risks and mitigations

- Workflow 成为第二事实真源 → 只保存引用/指纹/完成记录，门禁从正式 Aggregate 计算；
- 严格顺序妨碍创作 → 可重访、可 stale、软诊断可带理由完成；
- Agent 工具爆炸 → 按模块/阶段发布小型 ToolPolicy，不提供万能 CRUD；
- 批量采用部分成功 → Stage Candidate 使用领域事务或明确 Saga，不允许静默部分采用；
- 大上下文泄漏 → Stage ContextPolicy、NarrativeCursor、Token/隐私预算和逐次云出站审批；
- 旧项目无法进入流程 → 默认投影 + 首次写入幂等创建，不要求重建故事数据。

## Validation

- 旧项目打开时能从正式 Story/Graph/Plot 产物得到确定性 Workflow 快照；
- 阶段完成后重启仍恢复，正式输出变化后对应阶段和下游变 stale；
- 用户能回退、重新完成和保留历史 Completion；
- 每个阶段 Agent 只能看到声明的 Context，只能提交当前阶段 Proposal；
- 候选生成/拒绝/失败不推进阶段，采用后也必须显式完成；
- 人物、事件、关系、剧情和场景采用进入既有 Narrative 真源，不产生第二文档；
- UI 刷新/路由切换保持 Project/Workflow 状态，右侧关闭不取消正式 Run；
- DeepSeek/local-only、Key、数据出站、Prompt Injection 和越权 Tool 均在可信边界拒绝；
- 从故事创作设定到 Script Handoff 的集成/E2E、迁移、打包和 packaged smoke 通过。

## Revisit conditions

- 真实用户研究证明固定阶段顺序不适用于主要创作类型，需要发布不同 Workflow Definition；
- 多用户实时协作要求 Draft CRDT，但正式 Completion/Adoption 仍必须串行；
- Kernel Workflow 无法经济表达必要的条件/并行节点，并有证据支持引入其他运行时且不会形成第二真源；
- Source Canon 抽取、互动叙事或非线性游戏需要独立工作流家族。
