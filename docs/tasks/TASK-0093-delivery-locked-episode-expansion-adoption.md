# TASK-0093 交付时长锁定的分集扩展采用修复

状态：Completed

## 1. Goal

修复已有分集扩展候选无法采用的问题：分集工作流必须以正式 Delivery Classification 的单集目标时长校验新追加分集，保留既有分集的历史合同不变，并在采用失败时向 C 端用户展示可操作的真实原因。完成后以当前真实项目中的第 2–5 集候选执行一次 Electron 端到端采用，证明正式 PlotPlan 和剧本工作台都变为 5 集。

## 2. Source requirements

- 用户反馈：点击“采用本批并更新交接”后显示“启动失败”，但当前操作不是启动 Provider。
- 现场诊断：正式 Delivery Classification 的 `targetEpisodeDurationSeconds` 为 90；历史第 1 集为 60；待采用第 2–5 集候选均为 90。
- Kernel 当前错误地使用已有最后一集的时长作为新增分集锁，导致合法候选被 `Episode expansion must preserve the locked episode duration.` 拒绝。
- 用户明确要求修复后由开发代理在真实 Electron 中自行测试通过再交付。
- Accepted ADR：ADR-0013、ADR-0015、ADR-0022。

## 3. Architecture decision

- Delivery Classification 继续是项目交付结构和目标单集时长的唯一事实真源。
- Episode Expansion 只追加新 EpisodeContract；不得删除、覆盖或静默改写已有 EpisodeContract，因此历史第 1 集的 60 秒保持不变。
- 每个新增 EpisodeContract 必须匹配当前 Delivery Classification 的 90 秒目标，不再与已有最后一集的历史时长比较。
- 已生成且仍为 pending、基线未过期的候选，在其新增分集匹配当前 Delivery Classification 时可以直接采用，不需要再次调用 Provider。
- Renderer 将候选采用错误与 Agent 启动错误分开呈现；已知时长冲突使用简体中文说明，未知采用错误说明正式剧情计划未改变并建议重试。
- 分集骨架采用后立即刷新剧本工作台，但不提前运行 Story Validation 或创建 Script Handoff；新增集完成场景规划后，再由场景采用流程更新检查与交接。

## 4. In scope

- 调整 Kernel 分集 ChangeSet 的时长校验输入与采用调用链。
- 增加领域/集成回归测试，覆盖历史分集时长与 Delivery 目标不一致但新增候选正确的场景，以及候选偏离 Delivery 目标的拒绝场景。
- 增加 Renderer 回归测试，证明采用失败不会再错误提示为 Provider 启动失败。
- 执行定向测试、Lint、Typecheck、全量测试、打包和真实 Electron 采用验收。
- 真实验收后只通过 Query/只读 SQLite 检查验证正式 PlotPlan、候选状态和各集目标时长。

## 5. Out of scope

- 自动迁移或重写历史 EpisodeContract 时长。
- 修改 Delivery Classification、重新生成当前候选或调用收费 Provider。
- 删除、重排已有分集，或改变 Scene/Beat/Script 的事实所有权。
- 引入新数据库表、公共 IPC 操作或协议版本。

## 6. Acceptance criteria

- [x] Given Delivery 单集目标为 90 秒、正式第 1 集历史时长为 60 秒、候选第 2–5 集均为 90 秒，When 用户采用候选，Then Kernel 成功发布包含 5 集的新 PlotPlan。
- [x] 发布后第 1 集仍为 60 秒，第 2–5 集均为 90 秒，已有 Plot/Scene/Beat/Treatment 和稳定 ID 不被改写。
- [x] Given 任一新增候选集不等于当前 Delivery 单集目标，Then Kernel 返回 Validation 错误且正式 PlotPlan 不变。
- [x] 采用现有 pending 候选不触发 Provider 调用。
- [x] 采用失败时页面不再显示“启动失败”；时长冲突明确提示项目单集时长不一致，其他失败说明本批未采用且正式剧情计划未改变。
- [x] 当前真实 Electron 项目完成第 2–5 集候选采用后，剧本工作台目录可见 5 集，其中新增集显示待规划场景。
- [x] 定向测试、Lint、Typecheck、全量测试和 Desktop package 通过。

## 7. Allowed changes

- `apps/kernel/src/modules/narrative/plot-stage-agent/**`
- `apps/kernel/src/modules/narrative/story-plot-stage-agent.integration.test.ts`
- `apps/desktop/src/renderer/features/narrative/**`
- 本 Task Spec 和相关完成证据文档。

## 8. Forbidden changes

- 不修改已提交 migration、公共协议或数据库文件。
- 不从 Renderer、Agent Host 或候选内容建立第二套 Delivery 时长真源。
- 不提交真实项目数据库、凭据、Provider 原始内容、`.codegraph/` 或用户需求明细。
- 不跳过 Git Hook、测试或领域校验。

## 9. Validation plan

1. 纯函数回归：历史第 1 集 60 秒 + Delivery 90 秒 + 新集 90 秒成功；新集 60 秒失败。
2. Kernel 集成：采用候选发布新 PlotPlan，保留历史集并追加 4 集。
3. Renderer 组件：采用 Validation 错误显示候选采用文案，不显示 Provider 启动文案。
4. 全仓：Tracked-file Prettier、Lint、Typecheck、串行全量测试、Desktop package。
5. 真实 Electron：采用现有候选；用工作台和只读 SQLite 双重验证 5 集结果与候选 adopted 状态。

## 10. Rollback and data safety

- 代码回退不需要数据库迁移。
- 采用动作会正常创建一个不可变 PlotPlan 版本；旧版本仍保留，可由版本历史追溯。
- 真实验收只采用用户当前明确要求验证的 pending 候选，不调用 Provider，不改写旧版本。

## 11. Completion evidence

- 实现提交：`514f023 fix(screenplay): adopt delivery-aligned episodes`。
  - ChangeSet 以当前 Delivery 的 `targetEpisodeDurationSeconds` 校验新增分集。
  - Kernel SQLite 集成测试证明历史第 1 集 60 秒保持不变、追加第 2–5 集 90 秒成功，并覆盖偏离 90 秒时拒绝采用。
  - Renderer 将候选采用失败与 Provider 启动失败分开呈现。
- 真实采用时发现并修复后置流程缺陷：Kernel 已成功发布 PlotPlan，但旧 Renderer 随后运行尚不适用于空场景新集的 Story Validation，把成功采用伪装成失败。
  - `f4ffdd3 fix(screenplay): preserve adopted plan on refresh failure` 保证正式规划先刷新，后置检查失败不会回滚或隐藏已采用结果。
  - `777ce19 fix(screenplay): defer handoff until scene planning` 将分集按钮改为“采用本批”，分集骨架采用后不提前运行 Story Validation/Script Handoff；场景规划采用仍保留检查与交接流程。
- 真实 Electron 端到端验收：
  - 在项目“DeepSeek 推理验收”中实际点击候选 `redacted-reference-2` 的采用动作；未调用 Provider。
  - 只读 SQLite 复核候选状态为 `adopted`，当前 PlotPlan 为版本 8（`redacted-reference-1`）。
  - 正式分集结果为 `[60, 90, 90, 90, 90]` 秒；第 1 集保留 5 个原场景，第 2–5 集均为 0 场景。
  - Electron 强制刷新后目录仍显示 5 集，第 2–5 集均显示“待规划场景”；实际进入第 5 集可见“第 5 集还没有场景计划”和“AI 规划第一场”。
- 最终自动化验证：
  - Tracked-file Prettier：通过。
  - 全仓 ESLint：通过。
  - 8 个 workspace TypeScript typecheck：通过。
  - Vitest 串行全量测试：115 个测试文件、461 个测试全部通过。
  - `NARRATIVEOS_ELECTRON_ZIP_DIR=<本机 Electron 43.4.1 官方缓存> pnpm package`：macOS arm64 生产构建和打包通过。普通在线打包曾因连接 GitHub `20.205.243.166:443` 超时失败，改用仓库已支持的本机官方缓存后通过。
