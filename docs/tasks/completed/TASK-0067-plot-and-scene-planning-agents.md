# TASK-0067 Plot and Scene Planning Agents

状态：Completed

## 1. Goal

为 `plot_structure` 与 `scene_planning` 阶段增加受 StoryBaseline、Ontology、Story Graph 与既有 PlotPlan 约束的专业 Agent；两类 Agent 只生成完整、可审查的 PlotPlan Proposal，用户采用后由 Kernel 发布正式 PlotPlanVersion，并保持剧情结构确认与场景规划确认相互独立。

## 2. Source requirements

- Accepted ADR：ADR-0008、ADR-0011、ADR-0013、ADR-0019；
- 上游任务：TASK-0032、TASK-0065、TASK-0066；
- 用户要求：AI 必须按工作流逐步创作，工具、Prompt 与 Agent 代码按模块组织，不能退化成右侧孤立生成按钮。

## 3. Upstream design readiness

- [x] Plot structure、Scene/Beat planning、Candidate、Adoption 与 Workflow Completion 正交；
- [x] 正式 PlotPlanVersion 仍由 Narrative Plot Aggregate 拥有，Agent 只拥有 Run/Candidate/Adoption；
- [x] Context、Prompt、Preset、OutputContract 和 ToolPolicy 使用稳定版本；
- [x] 只读取 Target Canon 的明确 StoryBaseline，不覆盖 Source Canon；
- [x] 使用新 `0028` migration，不修改 `0011`、`0026`、`0027`；
- [x] 剧情结构阶段可以提交满足现有完整 PlotPlan 契约的场景骨架；场景规划阶段必须保持结构语义不变，仅细化 Scene/Beat；
- [x] 剧情结构与场景规划使用各自内容指纹，场景细化不应让已确认且语义未变的剧情结构过期。

## 4. In scope

- `plot_structure`/`scene_planning` 的版本化 Agent Run、Context、Prompt、Proposal Tool 与 Candidate；
- Proposal 使用现有严格 `PlotPlanDraft`；Runtime 与 Adoption 两侧复验；
- Plot Adoption 使用既有 `NarrativePlotService.publish` 和持久化幂等键；
- scene planning Adoption 硬校验结构内容未变化；
- Workflow 分离 structural/scene fingerprint；
- Main/Preload/UI、迁移、测试和文档。

## 5. Out of scope

- 自动执行 StateDelta、直接生成 StructuredScript；
- Validation Repair 与 Script Handoff（TASK-0068）；
- 通用 JSON Patch、万能 CRUD、Agent 自动完成阶段。

## 6. Acceptance criteria

- [x] 仅当前 plot/scene 阶段可运行对应 Agent；
- [x] Prompt 锁定 StoryBaseline、Ontology、Graph、当前 PlotPlan 与阶段规则；
- [x] Plot Candidate 可发布完整合法 PlotPlanVersion；
- [x] Scene Candidate 只能保留结构语义并细化 Scene/Beat；
- [x] 采用幂等、可恢复且不自动完成 Workflow；
- [x] Scene-only 发布不会错误使已确认 plot_structure stale；
- [x] 桌面节点 UI 支持生成、评审、采用、拒绝和取消；
- [x] Contracts、migration、Kernel、desktop、测试和文档通过。

## 7. Validation

- Contract 与结构指纹单元测试；
- Plot publish/adoption/idempotency/stage gate 集成测试；
- Main/Preload 与 Renderer 测试；
- typecheck、lint、受影响测试；最终 TASK-0068 执行全量 package/smoke。

## 8. Completion evidence

- 修改摘要：新增严格 Plot/Scene Agent contracts、`0028` migration、阶段 Context/Prompt/Run/Candidate/Adoption、结构/场景双指纹、Kernel 发布与桌面评审采用界面；
- 执行验证：Contracts 测试、Kernel 32 files/114 tests、Desktop Main/Preload/Renderer 42 tests、workspace typecheck、ESLint；
- Commit：`91f7d46`、`e246b9f`、`e6dc89f`。
