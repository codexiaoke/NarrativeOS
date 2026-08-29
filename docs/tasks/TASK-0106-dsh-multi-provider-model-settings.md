# TASK-0106 DSH 多 Provider 模型配置与统一运行链

状态：Complete

## 1. Goal

把 DSH 原版的多 Provider 模型配置能力安全地适配到 NarrativeOS，使用户能够配置、测试和选择多个 Provider/模型，并让设置页、输入框、DSH 主会话和 Kernel 结构化子 Agent 真正使用同一选择。

## 2. Source requirements

- 用户要求：模型配置不能只支持 DeepSeek，需要迁移 DSH 的 Provider、模型与高级配置能力并完成真实测试。
- 上游参考：`/Users/example/code/project/opc-desktop/third_party/deepseek-harness` 固定基线及 DSH `ui-settings-models`、`llm-pi-ai`、`agent-default-model`。
- Accepted ADR：ADR-0003、ADR-0005、ADR-0008、ADR-0013、ADR-0023。
- 模块文档：`docs/modules/workspace-project.md`、`docs/modules/narrative-foundation.md`。

## 3. In scope

- 生成并打包锁定 DSH 版本的 Provider/模型目录；设置页可按 Provider 创建和编辑 Profile。
- 支持 DSH catalog Profile 与 `openai-completions`、`openai-responses`、`anthropic-messages` 自定义 Profile。
- 支持 Base URL、API Key、手工模型、目录模型、OpenAI-compatible 模型发现、上下文容量、最大输出、输入模态和逐模型推理强度。
- API Key 按 Profile 写入 OS-backed 安全存储，只返回配置状态。
- Workspace Kernel 持久化非敏感 Profile、默认模型和 revision；从旧 DeepSeek/loopback 设置迁移。
- 输入框模型菜单按 Provider 展示模型，并只显示当前模型支持的推理强度。
- DSH 主会话和当前阶段结构化子 Agent 使用所选 Provider/Profile；已启动 Run 锁定实际配置。
- 补齐契约、Kernel、Main、Preload、Renderer 和 Runtime 自动化测试，并真实启动 Electron 验收。

## 4. Out of scope

- 登录、中央模型代理、组织策略同步或云端托管凭据。
- OAuth、AWS SigV4、Vertex ADC、Azure 多字段身份等复合认证流程。
- 任意 Header 编辑、任意网络代理或让 Renderer 读取密钥。
- 修改 Candidate、Adoption 或故事事实所有权。

## 5. Acceptance criteria

- [x] 设置页不再是 DeepSeek 单卡；可查看多个 Provider Profile，新增/编辑/删除非内置 Profile。
- [x] 可从锁定 DSH catalog 选模型，也可手工增加模型；OpenAI-compatible Endpoint 可发现模型候选。
- [x] 每个 Profile 的凭据独立保存、测试和删除，状态可见但值永不回显。
- [x] 默认选择和 Profile 在应用重启后恢复；旧 DeepSeek/loopback 设置无损迁移。
- [x] 输入框按 Provider 区分同名 Model ID，推理强度来自模型能力。
- [x] 非 DeepSeek Profile 能生成正确 DSH 启动配置；主会话和结构化子 Agent 不回退到 DeepSeek。
- [x] `local-only` 项目不能把内容发送到远端 Profile；loopback 本地 Profile 保持可用。
- [x] 连接/发现错误稳定、脱敏、可重试，不保存原始 Provider 响应。
- [x] `pnpm check`、`pnpm package`、`pnpm smoke` 与真实 Electron 验收通过。

## 6. Architecture constraints

- Renderer 只调用运行时校验的具名 Preload API；不访问 Node、文件、SQLite、DSH 或 Secret Store。
- 非敏感配置只经 Kernel Command Bus 写入 Workspace；Main 只编排 Credential 与运行时投影。
- CredentialRef 进入 Kernel，API Key 不进入 Kernel、Renderer、DSH Session、Tool 或日志。
- DSH/pi-ai 类型不得进入领域层或公共 UI 状态；跨边界使用 NarrativeOS 自有 Contract。
- 不修改既有 migration；只追加递增 migration，并提供升级测试。

## 7. Allowed changes

- `packages/contracts`、`packages/runtime-contracts`、`packages/runtime-dsh`、`packages/dsh-webui`；
- `apps/kernel/src/modules/workspace-project` 与必要的 Agent Provider 快照字段；
- `apps/desktop/src/main`、`preload`、`renderer/features/settings` 和模型选择器；
- `resources/dsh`、`scripts/dsh`、相关测试与文档。

## 8. Forbidden changes

- 不引入 Pi Agent 或中央模型代理；
- 不把密钥存入 Workspace/Project SQLite、localStorage、Session JSONL 或日志；
- 不给 DSH 增加文件、Shell、数据库或任意网络代理工具；
- 不绕过 Kernel Workflow、Candidate 与显式 Adoption。

## 9. Validation

- 契约与纯函数测试：Profile、模型、URL、推理强度、catalog 解析与运行时配置编译。
- 集成测试：Workspace migration/revision/idempotency/restart、Credential 隔离、IPC/Preload、模型发现和连接测试。
- Runtime 测试：DeepSeek、非 DeepSeek catalog、自定义兼容 Provider、主会话、结构化子 Agent。
- UI 测试：Provider 编辑、模型添加/发现、默认选择、凭据状态、分组模型菜单。
- 完整验证：`pnpm check`、`pnpm package`、`pnpm smoke`、真实 Electron。

## 10. Completion evidence

- 锁定 DSH/pi-ai 目录生成并打包 30 个 API-Key Provider、854 个模型；真实 Electron 下展开目录确认 Anthropic、Google Gemini、OpenAI、OpenRouter、Groq、Mistral、xAI、Moonshot 等选项，OpenAI 显示 38 个模型。
- Workspace migration `0006_workspace_ai_model_profiles` 在真实旧用户数据上恢复 `deepseek-chat` 默认选择；Profile、revision、幂等、重启和旧 DeepSeek/loopback 迁移由 SQLite 集成测试覆盖。
- Main Credential Broker 按 Profile 隔离 OS-backed 密文；IPC/Preload 只暴露写入、删除、测试、发现与脱敏状态。真实升级验收发现并修复 catalog status DTO 的严格校验错误，并加入 Schema 回归测试。
- DSH 主会话和 Kernel 结构化 Agent 使用相同 Workspace 配置；非 DeepSeek 测试验证实际 Provider route、单 Profile secret 注入、推理事件、工具、子 Agent、并行工作流和结构化输出。正式 Run 锁定实际 Endpoint、Model 与 CredentialRef，并以完整快照匹配 Profile，避免同名 Model ID 歧义。
- 最终验证：`pnpm check` 通过（107 个测试文件，461 项测试）；`pnpm package` 通过；`pnpm smoke` 通过并输出 Protocol v39 `smoke.ready`；最终打包 `.app` 真实启动后模型设置页显示“30 个 Provider · 854 个锁定版本模型”且无依赖错误。
