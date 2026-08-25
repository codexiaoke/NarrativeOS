# TASK-0070 Creative Brief Conversation

状态：Completed

## 1. Goal

把故事创作设定右侧从 Provider/参数表单改成持久化自然语言对话：界面没有标题区，主体只有连续的用户/AI Q&A 消息流，以及底部固定的消息输入、发送和停止按钮。

## 2. Accepted interaction

- 右侧不显示 Agent 标题、身份卡、Provider、Endpoint、Model ID、出站确认或 Run 状态头；
- 中间区域只显示按时间排列的用户与 AI 消息；
- 底部输入栏固定，只有消息输入、发送与运行中的停止；
- Provider、API Key 与项目云端隐私策略继续由设置和可信边界管理；
- AI 对话仍只能提出 Creative Brief Candidate，候选在中间主画布评审，不能在聊天中自动采用。

## 3. Architecture readiness

- 对话消息属于 Creative Brief Agent 运行记录，不是 Story Bible 或 Narrative Classification 真源；
- Message、Run、Candidate 使用稳定 ID，项目数据库持久化并在刷新后恢复；
- 历史消息作为下一轮有界 Context 输入，Source/Target Canon、Vocabulary Release 与 Target-only 采用边界不变；
- 新增递增 migration，不修改 `0030`；公共契约提升协议版本并由 Kernel/Main/Preload 双边校验；
- 用户发送仍创建受控 Agent Run；AI 回复与可选 Candidate 分离，回复成功不自动采用或完成 Workflow Stage。

## 4. Acceptance criteria

- [x] 右侧只包含 Q&A 消息流和底部固定输入栏，没有上方标题或 Provider 表单；
- [x] 用户消息立即可见，AI 回复在运行完成后加入消息流，刷新后历史仍存在；
- [x] 后续轮次获得有界历史对话上下文；
- [x] 发送使用设置中已配置的默认 Provider；本地项目不允许隐式云端出站；
- [x] 运行中显示停止按钮，失败/取消以消息区内的轻量状态呈现；
- [x] AI 回复可以携带结构化候选；候选仍只在主画布采用/拒绝；
- [x] Contracts、migration、Kernel、Renderer 和刷新/取消/候选回归测试通过。

## 5. Out of scope

- 通用跨阶段聊天、自由工具发现、附件、语音输入、消息编辑/删除；
- AI 自动采用候选、自动完成创作设定或写入 Story Graph；
- 在聊天面板配置 Provider、凭据或模型。

## 6. Validation

- tracked Prettier、lint、typecheck、全量 tests；
- Electron package 与 packaged smoke；
- 桌面端发送/停止/刷新以及候选主画布分离检查。

## 7. Completion evidence

- Protocol v23 的 `CreativeBriefMessage` 和 Workspace 消息列表已完成；`0031_project_creative_brief_conversation` 保存稳定 Message/Run/Candidate 关联，不修改 `0030`；
- 用户消息随 Run 准备提交，AI 回复随候选完成提交；刷新恢复最多 100 条，下一轮编译最近 40 条、最多 12,000 字符的有界历史；
- 右侧实际 UI 只有可滚动 Q&A 和底部固定输入/发送/停止，没有标题、身份卡、Provider、Endpoint、Model 或 Run 状态头；
- 已通过实际 Electron 视觉/可访问性检查；`local-only` 项目使用本机 Provider，其他项目在 DeepSeek 已配置时使用固定官方 Provider；
- tracked Prettier、lint、typecheck、82 个 Test Files / 327 个 Tests、Electron package 和 packaged smoke 全部通过，smoke 报告 Protocol v23 `status=ready`；
- Commits：`e11d96b`、`c38f8e5`、`7209089`、`02d9135`、`c917273`、`b369c2d`。
