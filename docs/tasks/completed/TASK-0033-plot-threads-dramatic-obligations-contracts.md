# TASK-0033 PlotThread、DramaticObligation 与剧情契约

状态：Completed

## 1. Goal

在已锁定 StoryBaseline、角色认知与观众披露之上建立不可变、可发布的 PlotPlanVersion，使 NarrativeOS 能用明确 PlotThread、DramaticObligation、Arc/Scene/Beat/Climax Contract 描述“故事必须如何推进与兑现”，并用确定性校验阻止结构引用、认知边界和披露约束错误。

## 2. Source requirements

- RPD 需求：ST-001～ST-009；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0006、ADR-0010、ADR-0011、ADR-0012；
- 架构文档：`narrative-ontology-and-contracts.md` 第 6～9、11～14 节，`narrative-design-and-memory.md` 第 4～6 节，`data-and-truth-model.md`；
- 模块文档：`docs/modules/narrative-foundation.md`；
- 关联 Task：TASK-0022、TASK-0030～0032；P0 顺序见 `docs/tasks/P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context

TASK-0030～0032 已提供受控 Ontology、时态 World Truth、Proposition、角色认知和观众披露，但系统仍只能回答“现在是什么”，不能表达主支线目标、伏笔何时应兑现、角色弧光和高潮必须满足的选择与代价。若直接在下一任务编写 Scene/Beat 文本，剧情义务会退化为散落备注，生成也无法区分硬前置、允许披露和软戏剧诊断。本任务先发布格式中立 PlotPlanVersion；TASK-0034 的结构化剧本只能实现或引用这些稳定 Contract，不反向成为剧情计划真源。

### 3.1 上游设计就绪检查

- [x] World Truth、角色认知、观众披露、PlotThread、DramaticObligation 和结构 Contract 已拆成正交对象；PlotPlan 描述作者计划和验证边界，不伪装为已发生事实；
- [x] Narrative 是 PlotPlan 与剧情契约事实所有者；正式发布经 Production Kernel Command Bus，Renderer 只维护未发布表单草稿，AI 只能在后续产生 PlotChangeProposal；
- [x] 项目拥有稳定 PlotPlan identity；每次发布形成不可变 PlotPlanVersion、稳定 Thread/Obligation/Contract ID、内容哈希、PlotChangeSet、Audit/Outbox，并锁定 StoryBaseline 与 Ontology Release；
- [x] P0 只允许 Target Canon 手工发布；所有 Contract 显式锁定 Canon、Branch/RealityFrame，Source/Target 不回退到 current；PlotPlanVersion 引用明确 StoryBaseline，不推进或覆盖 StoryBaseline；
- [x] 新增严格递增 `0011` migration，不修改 `0001`～`0010`；`0010` 研究库升级只创建空 PlotPlan 集合并生成项目外备份；
- [x] Script/Prompt/Context Compiler 后续消费已发布 Contract；本任务不生成正文、不创建检索索引、不把 Creative Classification 自动转成 PlotThread，也不执行 StateDelta；
- [x] ADR-0006/0010/0011/0012 已确定领域身份、版本和 Release 边界；本切片无需新增 ADR。

## 4. In scope

- 定义项目唯一 `PlotPlan` 与不可变 `PlotPlanVersion`，锁定 Target Canon、StoryBaseline、Branch/RealityFrame、Ontology Release、createdBy/At、reason、review status、content hash；
- 定义 `PlotThread/Version`：`primary/secondary`、目标、冲突、参与 Character、阶段、起止 SceneContract、ArcContract、结局要求；Scene 列表通过推进/关闭引用形成，不在 Thread 内复制；
- 定义 `DramaticObligation/Version`：`foreshadow/promise/question/goal/debt/threat/setup`、生命周期、重要度、setup SceneContract、允许兑现 discourse 窗口、expected payoff、actual payoff SceneContract、Thread 与作者理由；
- 定义格式中立 `ArcContract/Version`、`SceneContract/Version`、`BeatContract/Version`、`DisclosureContract` 与 `ClimaxContract/Version`；保存目标、障碍、选择、代价、状态描述、事件/命题/认知/义务引用和受控 typed StateDelta requirement；
- 使用单一 `narrative.publishPlotPlanVersion` Command 发布完整类型化快照；首版创建稳定 PlotPlan，后续版使用 expected current version 乐观并发并保留稳定子对象 ID；
- 提供 `narrative.getPlotPlan` Query 和 `narrative.analyzePlotPlanAt` Query；后者按 discourse ordinal 区分未到期、到期、已逾期义务，并返回硬/软、稳定 code、受控 owner refs 的诊断；
- 发布时确定性校验内部引用、唯一 primary thread、义务生命周期、范围、required/forbidden 互斥、Climax 主线/选择/代价、Scene/Beat 顺序、StoryBaseline Node/Event/Proposition 与 Character/Audience 状态边界；
- 新增 Protocol v8、`0011` migration、`0010 -> 0011` 外部备份、contracts、Kernel/Main/Preload、最小 Plot Planner UI、测试、模块文档和打包态 smoke。

## 5. Out of scope

- ScriptScene、ScriptBeat、DialogueLine、剧本文本、富文本/分页编辑、实际 Scene 实现状态和 ScriptRelease（TASK-0034/0035）；
- AI Plot Proposal、自动故事结构生成、自动采用、向量检索、ContextSnapshot 和 Prompt 编译；
- 执行 StateDelta、自动推进义务、从正文/事件自动推断兑现、生成后披露抽取与回检；
- 复杂互动分支可达性求解、高阶信念、Audience 分群、自定义 Contract DSL、任意 JSON Patch；
- 以评分阻止创作；节奏、高潮力度等软诊断只报告 Finding，不自动改写正式计划。

## 6. Architecture constraints

- PlotPlanVersion 是作者计划 Release，不是 StoryBaseline；发布剧情计划不得新增/结束 StoryAssertion、EpistemicState 或 AudienceDisclosureState；
- 版本 payload 必须是受控类型化 Aggregate，不提供通用 CRUD、JSON/EAV/patch 接口；所有 ID、列表、文本和引用有界并经严格运行时校验；
- 首版后 `plotPlanId` 不变；下一版必须携带 expected current version；稳定子对象 ID 可保留、增加或在新版本中移除，旧版本不可修改；
- Contract 引用必须属于锁定 StoryBaseline、Target Canon、Branch/RealityFrame；Character、Location、Event、Proposition、Epistemic/Disclosure 不能跨坐标；
- `required` 与 `forbidden` 引用互斥；`mustNotReveal` 不得同时出现在该 Scene 的允许披露；Beat 顺序唯一连续，父 Scene 必须存在；
- Obligation 合法生命周期为 `opened -> advanced -> fulfilled/intentionally_abandoned/invalidated`；fulfilled 必须有 actual payoff，intentionally abandoned 必须有作者理由；发布新版本不能倒退或从终态复活；
- ClimaxContract 必须引用 primary Thread，包含主角主动选择、真实代价、失败风险、不可逆 Delta、必须解决/允许保留的义务且两集合互斥；
- 软诊断不阻止发布；硬引用、认知越权、提前披露或因果前置错误必须拒绝发布并保证事务无残行。

## 7. Acceptance criteria

- [x] 首次发布生成稳定 PlotPlan/Version、稳定子对象、内容哈希、PlotChangeSet、Audit/Outbox；不改变 StoryBaseline 事实/认知/披露成员；
- [x] 后续发布保留 identity 和完整历史，expected current version stale 时失败；相同幂等意图重放不重复，复用键不同意图冲突；
- [x] PlotThread、Obligation、Arc/Scene/Beat/Disclosure/Climax Contract 的引用、类型、唯一性、顺序、范围和互斥由运行时与数据库共同约束；
- [x] Obligation 生命周期合法推进，fulfilled/abandoned 附加要求强制执行；按 discourse ordinal 确定返回 pending/due/overdue/resolved，历史 PlotPlanVersion 诊断不漂移；
- [x] Scene/Climax 的 Character、Location、Event、Proposition、认知和披露引用锁定同一 StoryBaseline/Canon/Branch/RealityFrame；角色越权、提前披露、required/forbidden 冲突明确失败；
- [x] main/替代 Branch 与 main/dream RealityFrame 的 PlotPlan 引用不静默混用；PlotPlan 发布不从 Classification、World Truth 或文本自动创建结构；
- [x] Renderer 通过具名 Preload/Main 能力完成最小 Thread + Obligation + Scene/Beat + Climax 草稿并发布、读取、诊断，不暴露 SQL、路径、通用 IPC 或自由 JSON；
- [x] `0010` 项目升级前生成 `before-0011_project_plot_contracts` 外部备份，StoryBaseline、Proposition、认知和披露保持不变，PlotPlan 集合为空；
- [x] 打包态 smoke 在 Cognition 查询后发布并读取一个完整最小 PlotPlanVersion，输出稳定诊断摘要。

## 8. Allowed changes

- 允许修改：`packages/contracts`、`apps/kernel` Narrative/迁移/备份、`apps/desktop` 固定 IPC/Preload/剧情工作台、相关测试和文档；
- 允许新增：PlotPlan/Thread/Obligation/Contract 领域文件、`0011` migration、严格 Fixture 和最小 Plot Planner UI。

## 9. Forbidden changes

- 不允许修改：已有 migration、已完成 Task、其他上下文内部表、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新生产依赖、通用 EAV/CRUD/JSON Patch、自由脚本 DSL、自动采用、正文/镜头/媒体空表或第二事实真源。

## 10. Validation

- 单元测试：PlotPlan 内容哈希、ID/引用图、Obligation 状态机与时窗、Scene/Beat 顺序、required/forbidden、Disclosure/Climax 不变量和诊断稳定 code；
- 契约/集成测试：严格 Zod、真实 SQLite、首发/修订/历史、幂等/并发、StoryBaseline/Canon/Branch/Frame/认知/披露校验、事务回滚、重启、`0010 -> 0011` 备份和无路径 DTO；
- 类型与静态检查：全仓 typecheck、lint、任务文件 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态 PlotPlan publish → get → analyze；
- 人工验收：剧情工作台明确区分 World Truth、认知/披露和作者计划，不提供自动生成或执行 Delta 按钮。

## 11. Data, security and migration

- 数据变更：新增 Project `0011` migration，保存 PlotPlan/Version、类型化 Thread/Obligation/Contract snapshot rows、PlotChangeSet、Command receipt、Audit/Outbox；不修改 `0010`；
- 权限/隐私影响：只返回规范化计划文本、稳定业务 ID、受控引用和诊断，不返回正文、路径、数据库或模型内部信息；所有列表/文本有界；
- 回退方案：代码按单一 Commit 回退；研究库从项目外 `before-0011_*` 备份恢复副本，不承诺旧应用写入新 Schema。

## 12. Open questions

None。P0 使用完整类型化 PlotPlanVersion 发布边界；局部草稿、协同编辑、AI Proposal、实际剧本实现和 Release 影响留给后续任务，不阻塞本切片。

## 13. Completion evidence

- 修改摘要：新增 Protocol v8 类型化 Plot Contract、PlotPlan 领域校验/诊断、Kernel Command/Query、`0011` 持久化与备份、具名 Main/Preload、最小 Plot Planner 和打包 smoke；
- 验收映射：契约/领域/真实 SQLite 测试覆盖严格 DTO、内部引用、义务状态机、认知/披露前置、首发/修订/历史/幂等/并发/重启与备份；Renderer 挂载和 IPC 边界已回归；
- 执行的验证及结果：变更文件 Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 26 个文件/111 项通过；`git diff --check` 通过；`pnpm package && pnpm smoke` 通过，日志包含 Protocol 8、`plotPlanVersion: 1`、`plotDiagnosticCount: 0`；
- 未执行验证和原因：根目录 `pnpm check` 的 Prettier 全树扫描仅因用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 既有格式失败；未修改该文件，已对全部本任务文件执行等价 Prettier 校验，其余 check 子项全部通过；
- 已知限制：本任务只发布格式中立作者计划契约，不生成剧本正文、不执行 StateDelta，不自动采用 AI Proposal；由 TASK-0034/0035 实现结构化剧本与 Release；
- Commit：`9b3451b feat(narrative): publish versioned plot contracts`。
