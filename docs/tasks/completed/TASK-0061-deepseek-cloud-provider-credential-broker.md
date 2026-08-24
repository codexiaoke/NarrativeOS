# TASK-0061 DeepSeek Cloud Provider 与 Credential Broker

状态：Completed

## 1. Goal

在不泄漏 API Key、不让 Renderer/Kernel/Agent Host 直接访问 Keychain、也不改变 Story Agent 候选/采用语义的前提下，为 Story Architect 增加 DeepSeek 官方云 Provider：用户在全局设置中一次性保存凭据，运行时通过 Main Credential Broker 即时解析并仅向受控 DeepSeek Adapter 提供，用户逐次确认数据出境后生成故事候选。

## 2. Source requirements

- 用户明确使用 DeepSeek 官方云 API `https://api.deepseek.com`，并授权实现；
- Accepted ADR：ADR-0007、ADR-0008、ADR-0013；
- 安全与流程：`electron-security.md`、`ipc-contracts.md`、`process-model.md`；
- 现有实现：TASK-0060 Story Architect Agent、Protocol v20、隔离 Agent Host、Pi Agent Core 与显式 Candidate Adoption；
- DeepSeek 官方接口采用 OpenAI-compatible API、Bearer API Key 和官方 Base URL。

## 3. Context and gap analysis

- `StoryAgentPanel` 只接受本机 Endpoint/Model，公共 `loopbackOpenAiProviderSchema` 拒绝所有外部 HTTPS；
- Kernel 已保存 Run/Attempt/Prompt/Context/Candidate，但 Run 仅记录 `provider_base_url/model_id`，没有 Provider kind、CredentialRef 或数据出境确认；
- Main 已监督 Kernel/Agent Host 并路由运行时消息，但没有 Credential Broker；
- Agent Host 的 Pi Adapter 把固定占位值作为本机 `apiKey`，没有受控云 Provider 策略；
- 全局侧栏“设置”按钮尚未连接页面，Preload 没有凭据具名能力。

### 3.1 上游设计就绪检查

- [x] Provider Catalog、Credential Broker、Agent Runtime、故事 Run/Candidate/Adoption 保持正交；
- [x] Main 拥有 OS 安全存储与 Credential Broker，Kernel 只拥有 CredentialRef/审批/运行血缘，Agent Host 只执行受控 Provider 调用；
- [x] Provider ID、CredentialRef、Model ID、Run/Attempt 与 Prompt/Context 均使用稳定身份或不可变快照；
- [x] Source/Target/current 隔离不变：只发送 Kernel 编译的 Target ContextSnapshot，不读取或改写 Source Canon；
- [x] 新增严格递增 Project migration，不修改 `0024_project_story_architect_agent`；旧本机 Run 映射为 `loopback_openai` 且无 CredentialRef/出境确认；
- [x] Prompt、AI、记忆、图谱和下游影响不变：云执行只产生 Candidate，显式 Adoption 才创建正式 StoryDesign/StoryBaseline；
- [x] ADR-0008 已接受 Credential Broker、CredentialRef、受控 Provider Adapter 与密钥边界，无需新增 ADR。

## 4. In scope

- 新增版本化 AI Provider/Credential 公共契约、具名 IPC/Preload 能力和 Provider Catalog；
- Main 实现 OS-backed `safeStorage` Credential Broker，密文只写入固定用户配置位置，拒绝不可用或 Linux `basic_text` 后端；
- 支持保存、替换、删除和只读查询 DeepSeek 配置状态；API Key 只允许单向提交，永不返回；
- 新增 DeepSeek 固定 Provider Policy：官方 HTTPS Base URL、CredentialRef、受控 Model ID、无任意外部 URL；
- Main 在单次已批准 Agent 执行路由中解析 CredentialRef，把 API Key 仅注入 Agent Host Provider Adapter，不传给 Kernel、Prompt、Tool、项目 DB 或日志；
- Agent Host/Pi Adapter 支持 `loopback_openai` 无凭据和 `deepseek` 临时凭据两种模型配置，重复执行边界校验；
- 新增 Project migration 保存 Provider kind、CredentialRef 与逐次数据出境确认；
- 全局设置页面管理 DeepSeek Key；Story Agent 面板选择本机/DeepSeek、Model，并在每次云运行前显式确认发送锁定故事上下文；
- 补齐 Credential Broker、契约、路由、Agent Host、Kernel、Preload 与 React 测试，更新模块/安全文档。

## 5. Out of scope

- 其他云 Provider、OAuth、团队共享密钥、云端同步或多 Credential Profile；
- 余额/价格查询、自动模型发现、费用结算、Token 预算 UI 或后台自动重试；
- Story Graph/Plot CRUD ProposalTool、子智能体、Prompt Studio 或自动采用；
- 把任意 URL、Header、代理或自定义证书暴露为通用 Provider 配置；
- 在开发环境、环境变量、项目文件或数据库中保存明文 Key。

## 6. Architecture and security constraints

- Renderer 只能单向提交用户刚输入的 Key，不能读取、枚举、回显或恢复已存 Key；提交后 UI 清空输入；
- Main Credential Broker 是唯一 OS 安全存储访问者；Kernel/Agent Host/Preload 不导入 Electron `safeStorage`；
- 数据库只保存稳定 CredentialRef，不保存密文、明文或 Key 摘要；
- DeepSeek Base URL 固定为官方地址；Kernel、Main 和 Agent Host 三层均拒绝 CredentialRef/Provider/URL 不一致；
- API Key 不进入启动参数、环境变量、日志、错误、Prompt、Pi message/session、Tool 参数、Checkpoint、项目或 Artifact；
- 云运行必须携带当前 UI 的显式数据出境确认，Kernel 持久化该确认；本机运行不伪造出境批准；
- Provider 原始错误在 Agent Host/Main 边界归一为稳定安全错误，不返回响应正文；
- 删除/替换凭据不改写历史 Run；缺失 Credential 时新 Run 安全失败，不回退到其他 Provider。

## 7. Acceptance criteria

- [x] 全局设置页可保存、替换和删除 DeepSeek Key，并只显示“已配置/未配置”；刷新与重启后状态可恢复但 Key 不回显；
- [x] OS 安全存储不可用或不安全时拒绝保存/解析，密钥文件是固定位置的密文且最小权限；
- [x] Story Agent 可选择 DeepSeek，固定官方 Base URL，并在未配置凭据或未勾选本次数据出境确认时阻止启动；
- [x] Kernel Run 只保存 `providerKind/modelId/credentialRef/dataOutboundApproved` 与既有 Prompt/Context 血缘，不保存 Key；
- [x] Main 只为匹配 DeepSeek 固定 Policy 的单次 Agent execute 解析 CredentialRef，错误和日志不含 Key；
- [x] Agent Host 使用真实 Pi Agent Core + DeepSeek OpenAI-compatible Tool Calling 路径，凭据只作为 Provider 调用选项，不进入消息或 Tool；
- [x] 本机 loopback Provider 继续工作，旧 Run/Project migration 后保持可读；
- [x] DeepSeek 生成结果仍只能成为 StoryCoreCandidate，拒绝/取消/失败不改正式故事，采用仍显式创建新版本；
- [x] 契约、安全、迁移、Kernel、Main、Preload、React、全仓测试、package 与打包 smoke 通过；真实 DeepSeek 冒烟仅在用户本机已配置 Key 时由用户主动触发，不在自动测试中消费额度。

## 8. Allowed changes

- `packages/contracts` Provider/Credential/Agent Runtime 契约与 Protocol 版本；
- `apps/desktop` Main Credential Broker、进程路由、IPC/Preload、全局设置和 Story Agent UI；
- `apps/agent-host` Provider Policy 与 Pi Adapter；
- `apps/kernel` Story Agent Provider 血缘、严格新增 migration/backup/legacy tests；
- 相关测试、模块、安全文档和本 Task Spec。

## 9. Forbidden changes

- 不修改已提交 migration、旧 Story/Run/Candidate/Adoption 历史或既有 ADR 结论；
- 不提交真实/伪装真实 API Key、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`；
- 不引入通用 Secret 读取 IPC、任意 Provider URL/Header、Renderer 网络请求或 Agent Host Keychain 访问；
- 不使用 `--no-verify`、跳过测试或降低安全规则。

## 10. Validation

- Contract：合法/非法 Provider、Credential 操作、Protocol 与密钥不出现在响应；
- Credential Broker：可用性、密文持久化、重启恢复、替换、删除、符号链接/不安全后端拒绝；
- Agent Host：loopback/DeepSeek allowlist、凭据要求、真实 Pi Tool Loop 的本机 Fake SSE；
- Kernel SQLite：`0024 -> 0025`、旧 Run 默认映射、DeepSeek provenance、幂等与 Candidate/Adoption；
- Main/Preload：具名 IPC、路由即时解析、缺失凭据安全失败、无 Secret 回送；
- Renderer：设置管理、Provider 选择、出境确认、运行候选/采用；
- 全仓 tracked Prettier、lint、typecheck、test、desktop package、packaged smoke。

## 11. Data, security and rollback

- 数据：新增 `0025_project_deepseek_cloud_provider`，只增加 Provider/CredentialRef/出境确认列，不修改历史 migration；
- 凭据：固定 CredentialRef 指向 Main 管理的 OS-backed encrypted secret；项目备份不包含密钥密文；
- 回退：禁用 DeepSeek Provider 与设置入口即可；保留历史 CredentialRef provenance 和候选/采用版本；用户可从设置显式删除本机凭据；
- 恢复：Keychain/安全存储不可用时显示未就绪并拒绝云运行，不尝试明文降级。

## 12. Completion evidence

- 修改摘要：新增 Protocol v21 AI Provider/Credential 与内部运行时契约、Main `safeStorage` Credential Broker 和固定 DeepSeek 解析路由、Agent Host Provider Policy/Pi Adapter、Project migration `0025`、全局 AI Provider 设置页，以及 Story Architect 的 Provider 选择与逐次数据出站确认；
- 验收映射：契约与 Main/Preload 测试证明密钥单向提交且响应不含明文；Broker 测试覆盖密文、权限、重启、替换、删除、不安全存储和符号链接；三层 Provider Policy 与 Kernel SQLite 测试覆盖固定 URL/Ref、隐私门禁、provenance、旧 Run 映射和 Candidate/Adoption；React 测试覆盖设置管理和逐次确认；
- 验证结果：tracked Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（70 files / 268 tests）；`pnpm package` 通过；`pnpm smoke` 通过并报告 Protocol v21、Kernel/Agent Host 启停、完整项目到 Storyboard Release 流程与重启恢复；
- 未执行验证和原因：未向真实 DeepSeek 发起计费请求，因为自动测试不得读取用户凭据或消费额度；真实 Pi Core + OpenAI-compatible DeepSeek 请求形状、Bearer 注入和结构化 Tool Loop 已由注入 Fake Fetch 覆盖；
- 已知限制：仅支持一个本机 DeepSeek Credential Profile；不含余额/价格、自动模型发现、其他云 Provider、图谱/剧情 ProposalTool、子智能体或流式 Token UI；`local-only` 项目明确禁止 DeepSeek；
- Commit：`52a672c feat(agent): add secure deepseek cloud provider`；文档完成提交见本任务历史。
