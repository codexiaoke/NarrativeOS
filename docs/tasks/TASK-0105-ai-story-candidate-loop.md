# TASK-0105 AI story candidate loop

状态：Done

## 1. Goal

让绑定项目的 DSH 主对话能够启动“创作设定”或“故事核心”受限子 Agent，在右侧项目空间恢复并评审结构化候选，并且只有用户显式采用后才写入 Narrative 正式版本。

## 2. Source requirements

- RPD 章节或需求 ID：用户要求以 AI 对话作为主要创作入口，并由 AI 引导普通用户逐步完善故事；当前切片先覆盖创作设定和故事核心。
- Accepted ADR：ADR-0003、ADR-0008、ADR-0013、ADR-0019。
- 模块文档：`docs/modules/narrative-foundation.md`、`docs/modules/creative-classification-foundation.md`。
- 关联 Issue/Task：TASK-0104。

## 3. Context

Kernel 已拥有 Creative Brief 与 Story Core 的 Agent Run、锁定上下文、严格输出工具、Candidate、Review Readiness、Adopt/Reject Command 和正式版本写入；Main/Preload 也已经暴露对应具名能力。当前 DSH 项目工具仅可查询，Electron Main 没有消费 Kernel `agent-runtime.*` 请求，新的右侧项目空间也没有候选确认视图，因此真实桌面端无法完成“聊天请求生成 → 候选 → 用户确认 → 正式写入”。

### 3.1 上游设计就绪检查

- [x] 不新增混合枚举；复用 `creative_brief`、`story_core`、Candidate 和 Review Readiness。
- [x] Narrative 继续拥有正式故事事实，Kernel Command Bus 是唯一写入路径；DSH 只是受控入口与执行 Adapter。
- [x] 复用现有稳定 Run/Candidate/Version 身份和输出 Schema，不新增数据库 Schema 或 Vocabulary Release。
- [x] 首版只处理原创项目的 Target Canon；不推断、不覆盖 Source Canon。
- [x] 无数据库迁移；现有项目与会话保持兼容，DSH 子 Agent 运行态不是真源。
- [x] Prompt、AI Proposal/Adoption、项目隐私与下游影响沿用 ADR-0008、ADR-0013、ADR-0019 的现有边界。
- [x] 不改变事实所有权或版本语义，不需要新增 ADR。

## 4. In scope

- 为 Kernel `agent-runtime.execute/cancel` 增加 Electron Main 到本地 DSH 的受控桥接。
- 每个 Kernel Agent Run 使用独立 DSH 会话、锁定 System/User Prompt、指定模型和唯一结构化输出工具；不授予项目查询、文件、Shell 或任意网络代理工具。
- 在项目范围 MCP 中增加一个窄的 `workflow.start_current_stage` Proposal Tool；Main 只转发项目、模型与用户指令，由 Kernel 单一命令必要时以项目名和用户原始输入确定性初始化原创 Narrative，并复用现有 Creative Brief 或 Story Core Start Command。
- 工具只启动候选生成，不采用、不完成工作流、不发布正式版本。
- 右侧项目空间“待确认”读取 Creative Brief 与 Story Core Workspace，展示运行、错误、候选、新鲜度与关键结构内容，并提供显式采用/拒绝。
- 运行中视图有界轮询；采用/拒绝后失效当前项目缓存并刷新正式投影。
- DSH 主对话能够定位到右侧待确认视图，并明确提示“候选尚未写入正式项目”。

## 5. Out of scope

- 人物与世界、故事线、剧情结构、场景、验证、剧本交接和媒体生产阶段的生成入口。
- 自动采用、自动完成或自动推进 Story Workflow Stage。
- 改编项目来源导入、Source Canon 解析或正文附件读取。
- 新的 Candidate Aggregate、数据库迁移、统一 Outbox 推送或后台任务中心。
- 把 DSH Session、聊天文本或右侧 React 状态作为项目事实真源。

## 6. Architecture constraints

- Renderer 只调用 Preload 已有具名 API；不得访问 Node、SQLite、DSH 进程或项目路径。
- Electron Main 不判断故事阶段、不初始化 Narrative、不选择领域 Agent；这些规则由 Kernel 应用服务统一编排。
- 正式写入只使用现有 Creative Brief / Story Core Adopt Command；DSH 工具不得直接访问 Repository。
- Kernel Agent Runtime 请求和响应必须使用 `@narrativeos/contracts/internal` 运行时校验。
- 子 Agent 的 MCP 能力仅包含 Kernel 本轮声明的一个 output tool；参数在 Kernel 内再次按领域 Schema 校验。
- Capability 固定项目或单次 Agent Run 范围，环回地址、短期令牌、释放和取消必须可验证。
- DeepSeek 凭据只在 Main 的 DSH Provider 进程启动时解析，不进入 Kernel 请求响应、Tool 参数、Renderer、日志或持久化会话正文。

## 7. Acceptance criteria

- [x] Given 一个绑定云端允许项目的 DSH 会话，When 用户明确要求开始或修改当前创作阶段，Then 主 Agent 调用 `workflow.start_current_stage` 并返回已启动的受限子 Agent Run。
- [x] Given 尚未初始化的原创项目，When 首次启动，Then 系统以项目名和未经改写的用户输入确定性初始化 Narrative，且不会伪造 Source Canon。
- [x] Given 当前阶段为 `creative_brief` 或 `story_core`，When 子 Agent 完成唯一 output tool，Then Kernel 保存可恢复的 pending Candidate，正式分类/StoryDesign/StoryBaseline 在采用前保持不变。
- [x] Given pending 且 actionable 的候选，When 用户在右侧点击采用，Then 只调用既有 Adopt Command，并刷新正式项目投影；拒绝则不改变正式内容。
- [x] Given stale、closed、failed 或 running 状态，Then UI 不允许错误采用，并给出可理解的中文状态或下一步。
- [x] Given Agent 请求取消、Runtime 关闭、未知 Provider、无凭据、输出工具未调用或非法输出，Then 返回稳定失败并且不创建正式版本。
- [x] Given 无项目绑定、`local-only` 项目或当前阶段不在首版范围，Then Proposal Tool 明确拒绝且不启动云端子 Agent。
- [x] 主对话、项目查询工具、子 Agent output tool 都没有文件、Shell、任意 SQL、任意网络或通用 IPC 能力。
- [x] 既有项目查询、会话持久化、右栏 follow/manual/pinned 与项目切换行为保持兼容。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/contracts`、`packages/runtime-dsh`、`apps/kernel/src/modules/narrative`、`apps/kernel/src/kernel-service.ts`、`apps/desktop/src/main`、`apps/desktop/src/renderer/features/project-space`、必要的 Renderer 组合与测试。
- 允许新增的文件类型：TypeScript/TSX、CSS Module、测试和本 Task Spec。

## 9. Forbidden changes

- 不允许修改现有 Narrative 数据库 Schema、旧 migration、正式 Candidate/Adoption 语义或 Provider Credential 存储。
- 不允许引入新运行时依赖、Pi Agent、通用写工具、自动 Adopt 或绕过 Command Bus。
- 不允许修改其他六个故事阶段、分镜/生成业务或无关 UI。

## 10. Validation

- 单元测试：DSH Agent Runtime Adapter、动态 output tool capability、项目阶段启动路由、候选卡状态与动作。
- 契约/集成测试：MCP catalog/鉴权/项目隐私/初始化/Start Command；Kernel `agent-runtime.*` Main 桥接；已有 Candidate Adopt 集成测试。
- 类型与静态检查：`pnpm check`。
- 构建或冒烟测试：受影响包测试、`pnpm package`、`pnpm smoke`。
- 人工验收：真实启动 Electron，在测试项目中从主对话启动候选、确认采用前正式内容不变、右侧采用后正式投影更新，并验证重启恢复。

## 11. Data, security and migration

- 数据变更：None；复用已有 Run、Candidate、Adoption、Audit 和 Outbox 表。
- 权限/隐私影响：新增云端 DSH 子 Agent 调用，但只允许已绑定、非 `local-only` 项目；凭据和项目作用域仍由 Main/Kernel 注入。
- 回退方案：回退本次 Commit 后，已有 Candidate 与正式版本仍可由旧具名 Kernel API 读取；删除新入口不会损坏项目数据。

## 12. Open questions

None。其他故事阶段和统一实时项目事件由后续 Task Spec 处理。

## 13. Completion evidence

- 修改摘要：新增 Kernel 拥有的当前故事阶段编排命令、Electron Main 到隔离 DSH 子 Agent 的运行时桥接、项目范围 `workflow.start_current_stage` 工具，以及右侧“待确认”候选评审界面；子 Agent 只拥有本轮唯一 MCP 输出能力，候选必须由用户明确采用或放弃，内部 `rationale` 不进入 C 端界面。
- 验收映射：空白原创项目由 Kernel 确定性初始化；`creative_brief`/`story_core` 使用既有 Start/Adopt/Reject Command；正式版本在采用前保持不变；running/failed/stale/closed 状态与跨项目切换均禁止错误动作；取消、超时、缺少凭据、未知 Provider、缺少/非法/迟到输出均有回归测试；DSH 事件参数不再作为结构化输出回退，只接受 MCP capability 捕获的规范输出。
- 执行的验证及结果：`pnpm check` 通过（107 个测试文件、449 个测试，格式、Lint、全工作区 TypeScript 检查全部通过）；`pnpm package` 通过；`pnpm smoke` 通过并出现 `smoke.ready`；独立架构复核无 P0/P1；真实 Electron 在“普通用户入口验收”项目完成“主对话启动 → 右侧 pending → 采用前正式故事 v3 不变 → 明确采纳 → 正式故事 v4 → 重启”，重启后会话与 v4 均恢复；未绑定项目的旧会话返回 `PROJECT_REQUIRED`，验证了跨项目误写保护。
- 未执行验证和原因：None。
- 已知限制：首版只覆盖 `creative_brief` 与 `story_core`；运行中状态目前使用有界轮询而非统一实时事件流；该入口当前只使用已配置的 DeepSeek 云端 Provider。
- Commit：`1218de9`（`feat(ai): add reviewed story candidate workflow`）。
