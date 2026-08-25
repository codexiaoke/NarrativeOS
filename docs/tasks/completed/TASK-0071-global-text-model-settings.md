# TASK-0071 Global Text Model Settings

状态：Completed

## 1. Goal

在全局设置中提供唯一的默认文本大模型配置，并让故事创作相关 Agent 统一读取该配置，不再在各工作台硬编码或重复填写 Provider、Model ID 与本地 Endpoint。

## 2. Source requirements

- RPD 章节或需求 ID：全局设置、Agent 工作流与 Provider 配置；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0008、ADR-0009；
- 模块文档：`docs/modules/workspace-project.md`、`docs/modules/narrative-foundation.md`；
- 关联 Task：TASK-0070 Creative Brief Conversation。

## 3. Context

当前设置页只管理 DeepSeek API Key；故事工作台的多个 Agent 组件仍分别维护或硬编码 Provider、Model ID 和本地 OpenAI-compatible Endpoint。Creative Brief 在 DeepSeek 不可用或项目禁止云端时静默切到固定本地地址，导致用户配置与实际执行不一致，也无法解释失败原因。

### 3.1 上游设计就绪检查

- [x] Provider、Model ID、Endpoint 与 Credential 已拆成正交概念，不构造混合枚举；
- [x] Workspace & Project 拥有默认文本模型配置，Kernel 是唯一写入者；Electron Credential Broker 单独拥有密钥；
- [x] 全局设置是可更新的 Workspace 当前偏好，不是不可变业务 Release；每个 Agent Run 继续保存实际 Provider 执行快照；
- [x] 本配置不涉及 source / target / current 正典隔离，也不会写入 Story Bible；
- [x] 新增 Workspace migration，不修改已提交迁移；研究阶段无需兼容旧硬编码 UI；默认值显式迁移为本地 Provider；
- [x] Prompt、本体、记忆与媒体资产不读取该配置；Agent Run 启动时只把解析后的执行配置交给既有运行时；
- [x] 适用 ADR 已确认，无需新增难以逆转的架构决策。

## 4. In scope

- Workspace 级默认文本模型配置、运行时校验、审计和持久化；
- `aiProvider.getTextModelSettings` / `aiProvider.setTextModelSettings` 固定 Query/Command、Main/Preload 桥接与协议版本升级；
- 全局设置页配置 DeepSeek 或本地 OpenAI-compatible Provider、Model ID 与本地 Endpoint；
- Creative Brief、Story Architect、World/Storyline 与 Plot/Scene Agent 统一解析全局设置；
- 项目 `local-only` 隐私策略拒绝云端配置，不再静默切换 Provider；
- 迁移、契约、Kernel、Main、Preload、Renderer 回归测试与桌面验收。

## 5. Out of scope

- Provider 插件市场、多个命名 Profile、项目级模型覆盖、自动模型路由；
- 云 Provider 自定义 Base URL/Header、读取或回显 API Key；
- 图像、视频、音频、Embedding 或重排模型设置；
- 自动修改项目隐私策略或自动批准数据出站。

## 6. Architecture constraints

- Renderer 不接触 SQLite、Node、Keychain 或明文密钥；
- 非敏感默认设置经 Production Kernel Command Bus 写入 Workspace 数据库；
- DeepSeek 只允许固定 Provider ID、官方 Base URL 与固定 CredentialRef；
- 本地 Provider Endpoint 必须是 HTTP(S) loopback 地址；
- 每次 Agent Run 仍携带确定的 Provider 执行快照，不能在运行中重新解析当前设置；
- 全局默认不能绕过项目隐私和数据出站门禁。

## 7. Acceptance criteria

- [x] 设置页可选择 DeepSeek 或本地 OpenAI-compatible，编辑并保存合法 Model ID；选择本地时可编辑合法 loopback Endpoint；
- [x] 刷新或重启后配置从 Workspace 数据库恢复，非法 Provider/Model/Endpoint 在 Preload 与 Kernel 双边拒绝；
- [x] DeepSeek Key 仍只保存在系统加密存储，页面只能读取脱敏状态；
- [x] 所有已实现故事 Agent 默认读取同一全局设置，不再展示或持有独立 Provider 表单状态；
- [x] `local-only` 项目选择 DeepSeek 时在发送前给出明确错误，且不会调用云端或静默回退本地；
- [x] 本地 Provider 未启动或 DeepSeek 未配置时，UI 显示与当前全局配置一致的可操作错误；
- [x] 现有 Agent Candidate、Adoption、Prompt、本体与 Story Graph 边界不变；
- [x] 自动测试与真实 Electron 验收通过。

## 8. Allowed changes

- `packages/contracts` 的 AI Provider 与 Kernel 协议；
- `apps/kernel` 的 workspace-project 服务、Repository、migration 与测试；
- `apps/desktop` 的 Main/Preload/Renderer 设置与故事 Agent 组件；
- 适用模块文档、Task 与测试。

## 9. Forbidden changes

- 不修改既有 migration SQL 或历史 checksum；
- 不把密钥写入 Workspace/Project 数据库、Agent 输入、日志或 Renderer 状态快照；
- 不允许任意云 Provider URL/Header；
- 不改变 Story Bible、Narrative Canon、Candidate/Adoption 的事实所有权。

## 10. Validation

- 单元测试：设置规范化、Provider 解析、隐私拒绝；
- 契约/集成测试：Contracts、Workspace migration/repository、Kernel、Main、Preload、Renderer；
- 类型与静态检查：tracked Prettier、lint、typecheck；
- 构建或冒烟测试：Electron package 与 packaged smoke；
- 人工验收：设置保存/恢复、Creative Brief 使用 DeepSeek、本地隐私拒绝与路由刷新。

## 11. Data, security and migration

- 数据变更：新增 `0005_workspace_text_model_settings`，保存 Workspace 当前非敏感 Provider、Model ID、本地 Endpoint、revision 与更新时间，并记录 Audit/Outbox；
- 权限/隐私影响：云端设置不等于出站批准；Kernel 继续按项目 Delivery privacy 拒绝不允许的云端运行；
- 回退方案：代码回退后旧版本忽略新增表；数据库备份由现有 Workspace migration 机制生成，不删除配置或历史。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增 Workspace 文本模型设置聚合、migration/backup、Kernel Query/Command、Protocol v24 Main/Preload 桥接和全局 AI 模型设置页；所有已实现故事 Agent 改为统一解析全局默认值，移除工作台独立 Provider 表单和静默回退；
- 验收映射：Contracts/Repository/Main/Preload/Renderer 测试覆盖恢复、双边校验、幂等、隐私拒绝与 UI；真实 Electron 确认 DeepSeek `deepseek-chat` 全局配置、脱敏凭据状态和官方 `/models` 连通；
- 执行的验证及结果：tracked Prettier、`pnpm lint`、`pnpm typecheck`、`pnpm test`（84 files / 334 tests）通过；`pnpm package` 与 `pnpm smoke` 通过；Electron Protocol v24 启动及 DeepSeek 真实连接测试通过；
- 未执行验证和原因：未在当前 `local-only` 项目发送真实故事 Prompt，设计上必须在请求前拒绝云端出站；该门禁由 Renderer 回归测试验证；
- 已知限制：当前只支持单一 Workspace 默认值；DeepSeek 固定官方 Base URL，本地 Provider 只接受 loopback；项目级覆盖、多 Profile 和自动路由不在本任务范围；
- Commit：`4c3b6d6`、`b409df4`、`0458695`、`f1d1461`、`e347821`，完成文档 Commit 见任务提交历史。
