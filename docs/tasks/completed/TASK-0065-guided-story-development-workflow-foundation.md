# TASK-0065 Guided Story Development Workflow Foundation

状态：Completed

## 1. Goal

把故事工作台顶部的本地视图步骤升级为 Kernel 持有、可恢复、可回退并能检测 stale 的八阶段故事开发 Workflow，并把现有 Story Core Agent 接入真实阶段状态和主画布候选评审。

## 2. Source requirements

- RPD 章节或需求 ID：项目 → 故事/剧情 → 剧本 → 导演分镜；
- Accepted ADR：ADR-0006、ADR-0007、ADR-0008、ADR-0010、ADR-0011、ADR-0013、ADR-0019；
- 模块文档：`narrative-foundation.md`、`narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`generative-iteration-and-review.md`、`process-model.md`；
- 关联 Issue/Task：TASK-0058、TASK-0060、TASK-0062、TASK-0064。

## 3. Context

当前 `StoryWorkspace` 的五个阶段只是 Renderer `useState`；点击不产生可恢复状态、门禁或完成记录。Story Agent 固定为 Story Core，放在右侧通用面板中，与当前阶段无关。TASK-0065 先建立工作流真源、门禁投影和正确 UI 职责，再由后续 TASK-0066/0067/0068 补齐人物世界、故事线、剧情、场景、诊断和交接 Agent/ProposalTool。

### 3.1 上游设计就绪检查

- [x] Workflow Stage、正式故事事实、Agent Run、Candidate 与 UI View 是正交概念；
- [x] Narrative 拥有项目 WorkflowRun/Completion，Library Seed 拥有 Definition Release；Story/Graph/Plot/Script 正式事实仍由既有 Aggregate 唯一写入；
- [x] Definition Release、WorkflowRun、Completion 使用稳定身份和不可变完成快照；Stage ID 由 v1 Schema Release 固定；
- [x] v1 只协调 Target Canon；Source Canon 抽取与改编映射不被覆盖；
- [x] 新增 `0026` migration；旧项目通过默认投影和首次 Command 幂等创建，不改写旧 migration/Agent 历史；
- [x] Prompt/Agent/记忆/图谱/Plot/Script/Production 影响已在 ADR-0019 评估；
- [x] ADR-0019 已接受，本 Task 不再决定新的事实所有权。

## 4. In scope

- 新增 Story Development Workflow 公共契约、Query、Activate/Complete Command；
- 新增 `0026` Project migration、Repository、Service、Gate Evaluator、审计/Outbox 和恢复；
- 八阶段 Definition v1、稳定 Requirement ID、输出引用/指纹和 stale 传播；
- 旧项目无 Workflow 行时的确定性默认投影；
- Story Core Agent Run/Candidate 绑定 `story_core`，仅在该阶段可启动；
- 重构 Story Workspace：顶部真实进度、左侧阶段任务、中间正式内容/候选、右侧 Agent/上下文；
- 路由刷新、阶段切换、完成、回退、上游变更 stale 和 Agent 采用测试。

## 5. Out of scope

- 人物/世界和事件批量 ProposalTool/Adoption（TASK-0066）；
- Plot/Scene Agent 与候选采用（TASK-0067）；
- Continuity/Drama Repair 和 Script Handoff Intent（TASK-0068）；
- Source Canon 自动抽取、Prompt Studio、子智能体和长期自主循环。

## 6. Architecture constraints

- Workflow 不复制 StoryEntity/Event/Assertion/PlotPlan/Script 数据；
- Query 不写入数据库；首次 Activate/Complete Command 才创建 WorkflowRun；
- 阶段完成必须显式 Command，Agent success/Adoption 不自动完成；
- Gate 由正式版本和诊断确定性计算，软警告与硬阻塞分离；
- Renderer、Main、Agent Host 不直接访问 SQLite；公共/内部边界运行时校验。

## 7. Acceptance criteria

- [x] 旧项目查询得到八阶段 Workflow，且查询本身不创建数据库行；
- [x] 激活阶段、显式完成、重启恢复和幂等行为正确；
- [x] 前置未完成或硬 Gate 未满足时拒绝完成；软诊断可带理由确认；
- [x] 完成时保存正式输出引用/指纹；StoryBaseline/PlotPlan 变化后对应 Completion 和下游变 stale；
- [x] Story Core Agent 只能在 `story_core` 阶段启动，Candidate 在中间主画布评审，右侧只承担指令/上下文/运行状态；
- [x] 候选拒绝、取消、失败和采用都不会隐式完成阶段；
- [x] 页面刷新与项目切换恢复 Kernel Workflow 当前阶段；
- [x] migration、契约、Kernel、Main/Preload、Renderer、package 与 smoke 验证通过。

## 8. Allowed changes

- `packages/contracts` Story Workflow/Agent 契约；
- `apps/kernel` Narrative workflow、Story Agent 限制和 Project migration；
- `apps/desktop` Main/Preload/Renderer 与测试；
- 相关 ADR、模块文档、本 Task Spec 和后续任务记录。

## 9. Forbidden changes

- 不修改旧 migration SQL/ID/checksum；
- 不把阶段内容保存为第二套自由 JSON Story 文档；
- 不让 Agent Host/Main/Renderer 直接写项目事实；
- 不自动完成、自动采用或静默迁移用户故事；
- 不提交用户项目、备份、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：Definition、Gate、指纹/stale 和领域状态；
- 契约/集成测试：真实 SQLite migration、默认投影、Command、重启、Agent 阶段约束；
- Renderer：阶段进度、主画布候选、右侧职责、刷新与项目切换；
- 类型与静态检查：tracked Prettier、lint、typecheck、全量 tests；
- 构建或冒烟测试：desktop package；最终目标统一 packaged smoke；
- 人工验收：两个现有项目和 DeepSeek Story Core 运行。

## 11. Data, security and migration

- 数据变更：新增 `0026_project_story_development_workflow`，仅扩展 WorkflowRun/Completion/Command/Audit/Outbox；
- 权限/隐私影响：Workflow Query 不出站；DeepSeek 继续逐 Run 数据出站确认并受项目 privacy 拒绝；
- 回退方案：停止 Workflow 写入并回退 UI；Story/Graph/Plot/Script 和已有 Agent/Candidate 历史仍可读取，新增 Completion 历史保留。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：把本地视图步骤升级为 Kernel 持有的八阶段 Workflow，补齐显式完成、稳定输出指纹、stale 传播、Story Core 阶段约束和工作流驱动 UI；TASK-0066/0067/0068 已继续补齐人物世界、故事线、剧情结构、场景规划、验证锁定和剧本交接；
- 验收映射：八阶段 Query/Command、门禁、Candidate Review、刷新/项目切换恢复和最终 ScriptHandoff 均有 Contract、Kernel、Main/Preload 与 Renderer 覆盖；
- 执行的验证及结果：全仓 tracked Prettier、ESLint、8 个 workspace typecheck、80 files/317 tests、Electron package 与 packaged smoke 全部通过；DeepSeek 已保存凭据的官方云连通性检查通过；另在显式 `cloud-allowed` 验收项目中，以单次出站确认调用官方 `deepseek-chat` 完成真实结构化 Tool 推理，Run 进入 `reviewable` 并产生 pending 候选“灯塔守望”，未采用为正式版本；
- 未执行验证和原因：无；真实 Provider 鉴权、推理、结构化候选持久化和人工采用边界均已验证；
- 已知限制：Source Canon 自动抽取、Prompt Studio、多 Agent/子 Run 与长期自主循环仍属于后续演进，不影响本 Task 八阶段工作流完成；
- Commit：`74732fd`、`0c2f4bc`、`7fae037`、`62d2a0d`；后续阶段实现见 TASK-0066、TASK-0067、TASK-0068 的完成记录。
