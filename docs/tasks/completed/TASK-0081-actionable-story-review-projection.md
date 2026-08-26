# TASK-0081 Actionable story review projection

状态：Completed

## 1. Goal

让故事工作台的“待确认”只包含仍匹配当前正式输入、可以成功评审的最新 Candidate 及其当前未决问题，同时完整保留旧候选和决策历史。

## 2. Source requirements

- RPD：ST-002、ST-007、SC-006；
- Accepted ADR：ADR-0013、ADR-0019；
- 架构：`generative-iteration-and-review.md`；
- 关联任务：TASK-0069～TASK-0080。

## 3. Context

Creative Brief、Story Core、World/Storyline 和 Plot/Scene Agent 都保存不可变 Candidate 历史。当前工作台把历史投影中的所有 unresolved decision 相加，并把最新非拒绝 Candidate 当作当前草稿；当正式 Classification、StoryBaseline 或 PlotPlan 已变化时，这些 Pending Candidate 在 Kernel Adopt 时会被拒绝，但仍显示为“待确认”。《雾灯》完成故事线后因此仍显示 13 项待确认。

### 3.1 上游设计就绪检查

- [x] Candidate 持久化状态与当前可执行评审投影正交；本任务不把 derived review state 写回历史；
- [x] Candidate 仍由各阶段 Agent Aggregate 拥有，当前正式版本由 Classification/Narrative/Plot Aggregate 拥有；
- [x] Candidate、Run 和 base Version 已有稳定身份；新增投影不建立第二 current；
- [x] Source/Target/Current 隔离不变，只比较 Candidate 已锁定的 Target 输入；
- [x] 无数据库迁移；旧 Candidate 原样保留，旧客户端兼容策略由 Protocol 递增处理；
- [x] Prompt、模型、记忆、媒体和下游资产不改变，只有 UI 可执行性与计数改变；
- [x] ADR-0013、ADR-0019 已定义 base-version conflict 和集中待确认语义，无需新 ADR。

## 4. In scope

- 为 Creative Brief、Story Core、World/Storyline、Plot/Scene Candidate 提供统一的 `reviewReadiness` 投影；
- `actionable` 必须同时满足 Pending、当前阶段/作用域和锁定 base Version 仍为当前；
- stale Candidate 保留在历史并显示原因，但不进入顶部、左侧和集中待确认数量；
- 决策只在所属最新 actionable Candidate 仍明确提出时计入待确认；
- Adopt/Reject 按钮只对 actionable Candidate 启用，Kernel 继续执行最终并发复验；
- 更新公共 Contract、Protocol、Kernel Query、Renderer 计数/待确认页、测试和文档。

## 5. Out of scope

- 修改历史 Candidate 的持久化 `pending/adopted/rejected` 状态；
- 物理删除、自动拒绝或批量迁移旧候选；
- 剧情结构/场景规划 UI 重做；
- 自动采用或自动完成 Workflow Stage。

## 6. Architecture constraints

- `reviewReadiness` 是从 Candidate 锁定引用和当前正式版本重建的只读投影，不是新事实真源；
- Renderer 不自行猜测 StoryBaseline/PlotPlan 是否匹配，只消费 Kernel 返回的投影；
- 历史、审计和 Provenance 不得因“过期”丢失；
- 采用时仍由拥有模块在事务内复验 base Version，不能依赖按钮禁用保证安全。

## 7. Acceptance criteria

- [x] Given 新正式版本已使 Pending Candidate 过期，When 读取工作区，Then Candidate 为 stale、仍存在于历史且不计入待确认；
- [x] Given 最新 Candidate 为 adopted/rejected，Then 旧 unresolved decision 不计入当前待确认；
- [x] Given 最新 Pending Candidate 仍匹配当前输入，Then Candidate 与其仍存在的决策计入待确认且可以评审；
- [x] Creative Brief、Story Core、World、Storyline、Plot 与 Scene 使用一致语义；
- [x] UI 显示 stale 原因并禁用 Adopt/Reject，不把 stale 候选称作当前草稿；
- [x] 并发变化后 Kernel Adopt 仍返回冲突，不能因旧 Renderer 绕过；
- [x] Contract、Protocol、Kernel、Renderer、typecheck、lint 和受影响测试通过。

## 8. Allowed changes

- `packages/contracts` Agent Workspace/Protocol；
- Kernel Narrative Agent workspace projection/repository/service；
- Desktop Renderer 故事工作台和相关测试；
- Narrative 模块与本 Task 文档。

## 9. Forbidden changes

- 不修改旧 migration 或历史 Candidate 内容；
- 不让 Renderer 读取 SQLite 或正式版本内部表；
- 不新增万能 Candidate CRUD 或自动状态迁移；
- 不提交项目数据库、密钥、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- Contract：所有 Candidate Workspace 的 review readiness 解析和旧响应拒绝；
- Kernel：current/actionable、StoryBaseline stale、PlotPlan stale、作用域变化和并发 Adopt；
- Renderer：顶部计数、待确认页、历史 stale 标签与按钮门禁；
- 质量：定向 Prettier、`pnpm lint`、`pnpm typecheck`、受影响测试；
- 桌面：《雾灯》从 13 项待确认收口为真实可执行数量，历史版本仍可查看。

## 11. Data, security and migration

- 数据变更：None；只增加运行时 Query 投影和 Protocol 字段；
- 权限/隐私影响：None；不增加出站数据和 Provider 权限；
- 回退方案：恢复旧 Protocol/Projection 后历史数据仍原样可读。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：Protocol v32 为六类 Agent Workspace 增加统一 `reviewReadiness`；Kernel 比对 Target Canon、分类、StoryBaseline 与 PlotPlanVersion；Renderer 只展示和计数最新 actionable Candidate 仍提出的决策，并对 stale Candidate 显示原因和关闭评审入口。
- 验收映射：单元测试覆盖 actionable/stale/closed/none 与 Renderer 计数；四组 Agent 集成测试覆盖生成后的 actionable 和采用后的 closed；既有事务 Adopt 冲突测试继续作为最终并发门禁。
- 执行的验证及结果：本次文件 Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 为 101 files / 396 tests 全部通过；真实 Electron 重启后《雾灯》从错误的 13 项收口为 8 项，集中页仅保留作品设定最新候选与其 7 个现行决策。
- 未执行验证和原因：全仓 `pnpm check` 的 format:check 被既有未格式化 `apps/agent-host/src/runtime/pi-agent-runner.ts` 与用户保留的 `NarrativeOS_功能需求明细.md` 阻断；未修改这两个无关文件，其余 check 分项均已独立通过。
- 已知限制：本任务不自动拒绝或改写历史 pending 状态；《雾灯》仍有一份基于当前 Target 分类的最新作品设定候选，属于真实可执行待确认，不应静默清除。
- Commit：待本次提交记录。
