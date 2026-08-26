# TASK-0082 AI-first 剧情结构工作台

状态：Completed

## 1. Goal

把剧情结构阶段从一次性生成表单升级为可持续对话、可比较完整 PlotPlan 候选、可处理方向决策并显式发布正式 PlotPlanVersion 的 AI-first 工作台。

## 2. Source requirements

- RPD：ST-002、ST-005、ST-007；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019；
- 架构：`generative-iteration-and-review.md`、`narrative-design-and-memory.md`、`process-model.md`；
- 模块：`narrative-foundation.md`；
- 关联任务：TASK-0033、TASK-0067、TASK-0079～TASK-0081。

## 3. Context

当前 Plot Agent 能锁定 StoryBaseline、现有 PlotPlan、Ontology 和 Story Graph，生成完整 PlotPlanDraft，并通过用户采用发布 PlotPlanVersion；但 Workspace 只返回最近一次 Candidate，右侧仍是“填写指令后生成”的表单，中间画布只显示正式版本。用户无法延续自然语言创作、比较候选与正式结构、回答会改变剧情方向的选项或查看历史 Revision。

### 3.1 上游设计就绪检查

- [x] 对话消息、创作决策、候选快照与正式 PlotPlan 是正交概念，不合并为一个状态枚举；
- [x] Plot Agent Aggregate 拥有 Run、Message、Candidate 和 Review 历史；Plot Aggregate 仍是正式 PlotPlanVersion 的唯一事实所有者与写入路径；
- [x] Message、Run、Candidate、Decision、PlotPlanVersion 使用稳定身份；候选完整快照不可变，输出契约与 Protocol 独立递增；
- [x] 当前正式 PlotPlan、最新可执行 Candidate 和历史 Candidate 明确隔离；本任务只操作 Target Canon 下的剧情结构，不覆盖 Source Canon；
- [x] 使用新的递增 migration 保存原始用户消息；旧 Run/Candidate 保留，无法恢复的旧原始消息不伪造；回退不删除历史；
- [x] Prompt 将获得有界对话、最近 Candidate 和当前正式 PlotPlan；不改变知识图谱、记忆、剧本、分镜或媒体资产，只使后续 PlotPlan 发布触发现有新鲜度机制；
- [x] ADR-0013 与 ADR-0019 已明确 Candidate/Adoption、三栏工作台和阶段 Agent 边界，不需要新增 ADR。

## 4. In scope

- 为 `plot_structure` Proposal 增加高影响创作决策和信息缺口；
- Workspace 返回有界连续 Q/A 消息、候选历史和当前可执行决策；
- 用户每次自然语言消息创建新的锁定 Run，Agent 基于正式 PlotPlan、最近候选和对话上下文返回完整候选；
- 右侧仅保留连续消息流、固定输入、发送和停止；候选采用/拒绝与决策选择在中间画布完成；
- 中间剧情结构画布完整显示主题、主副线、戏剧义务、人物弧、高潮、Scene/Beat 骨架、正式/候选 Diff、决策和版本历史；
- 显式 Adopt 继续通过既有 Plot Aggregate 发布不可变 PlotPlanVersion；
- 公共 Contract、Protocol、migration、Kernel、Renderer、测试和模块文档同步更新。

## 5. Out of scope

- 场景规划阶段的 Scene/Beat/Disclosure 专用画布与局部 Revision（TASK-0083）；
- Validation Finding 修复（TASK-0084）；
- 自动采用候选、自动选择决策或自动完成 Workflow Stage；
- 剧本正文生成、导演分镜和媒体生产；
- 通用聊天、万能 CRUD 或 Agent 直接写正式 Narrative/Plot 数据。

## 6. Architecture constraints

- 右侧对话是 Run/Message 的可追溯交互投影，不是第二个 PlotPlan；
- 每次 Assistant 消息必须对应一个通过 Schema 校验的完整 Candidate，流式文本或执行成功不能成为正式事实；
- Decision 必须提供互斥可执行选项、推荐项和影响；选择只形成下一次 Revision 指令，不直接改正式 PlotPlan；
- 中间画布消费 Kernel Workspace 和正式 Plot Query，不在 Renderer 推断候选新鲜度；
- 采用时 Kernel 必须复验 StoryBaseline/PlotPlan base Version 和完整 PlotPlan 领域约束。

## 7. Acceptance criteria

- [x] Given 用户连续发送剧情方向，When 第二次及后续生成，Then Agent 获得有界对话、上一候选和当前正式 PlotPlan，并返回新的完整候选；
- [x] Given Candidate 提出高影响分支，Then 中间画布默认显示 2–4 个互斥选项、推荐理由与下游影响，用户选择后自动作为下一次自然语言 Revision 发送；
- [x] Given 正式 PlotPlan 与 actionable Candidate 同时存在，Then 中间画布可清楚区分并显示结构级增删改摘要；
- [x] Given Candidate stale/adopted/rejected，Then 不作为当前可操作草稿或决策，但仍能在历史中查看；
- [x] Given 用户 Adopt 当前 actionable Candidate，Then 创建新的 PlotPlanVersion，候选关闭，正式画布与 Workflow Gate 刷新；
- [x] Given Agent 正在运行，Then 可以停止；失败、重启和路由切换后消息、候选与状态可恢复；
- [x] Scene Planning 的现有契约与行为保持可用，Protocol、迁移、类型、Lint、测试与桌面真实 DeepSeek 验证通过。

## 8. Allowed changes

- `packages/contracts` 的 Plot Stage Agent 公共契约与 Protocol；
- Kernel Narrative Plot Stage Agent、项目递增 migration 和相关测试；
- Desktop Main/Preload 既有具名能力的类型同步、Renderer 故事工作台和样式；
- Narrative 模块文档、本 Task Spec 与 P0 Roadmap。

## 9. Forbidden changes

- 不修改旧 migration、正式 PlotPlan 表或历史 Candidate 内容；
- 不向 Renderer 暴露数据库、密钥、通用 IPC、Shell 或文件系统；
- 不让 Agent 自动 Adopt、Complete Stage 或修改 Story Bible；
- 不提交项目数据库、凭据、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：决策投影、候选历史、消息编译、Diff ViewModel；
- 契约/集成测试：迁移、连续 Run、恢复、stale、决策 Revision、Adopt/Reject/Cancel；
- 类型与静态检查：受影响文件 Prettier、`pnpm lint`、`pnpm typecheck`；
- 构建或冒烟测试：受影响测试、Desktop build/package gate 按路线最终收口；
- 人工验收：在《雾灯》使用真实 DeepSeek 完成剧情结构 Candidate、Revision、决策和 Adopt。

## 11. Data, security and migration

- 数据变更：新增 `0037_project_plot_stage_conversation`，保存 Plot Stage 用户消息并引用已有 Run；不重写旧数据；
- 权限/隐私影响：消息继续遵守项目隐私与全局 Provider 设置；不记录 API Key，不把锁定上下文回传 Renderer；
- 回退方案：回退应用代码后旧 `0028` 路径仍可读取 Run/Candidate；新增消息表保留但不会被旧代码使用。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：Protocol v33 为 Plot/Scene Agent 增加 Message、Candidate History 与 Decision 投影；migration 0037 持久化连续 Q/A；Plot Context 编译正式版本、最新候选与有界历史；Renderer 提供 AI-first 剧情结构主画布、右侧连续对话、中央决策/评审与版本历史；DeepSeek 工具调用显式关闭默认 thinking，并以阶段化 JSON Schema 限制 Plot 单次输出边界。
- 验收映射：连续 Revision、决策选择、actionable/stale、正式/候选 Diff、Adopt/Reject/Cancel、重启恢复均有契约/单元/集成或 Renderer 测试；《雾灯》真实生成 v1 后发现并拒绝虚构 Proposition 引用，经自然语言 Revision 修复后成功发布 Plot Plan v1，并确认 Workflow 进入 5/8 场景规划。
- 执行的验证及结果：`pnpm lint`、`pnpm typecheck`、Plot Contract/Projection/Context/Integration/Renderer 定向测试通过；真实 DeepSeek 多轮生成、采用、阶段确认和重启持久化通过。完整 `pnpm test` 与 Desktop package 在 P0 最终 TASK-0085 统一执行。
- 未执行验证和原因：本 Task 不单独执行最终全仓 package 与重启后 8/8 验收，按目标留到 TASK-0085；
- 已知限制：场景规划专用工作台由 TASK-0083 完成；
- Commit：由本任务提交记录填写。
