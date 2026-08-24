# TASK-0064 DeepSeek Provider Connectivity Check

状态：Done

## 1. Goal

为已配置的 DeepSeek 凭据提供不发送项目内容的受控连通性检查，并通过桌面设置页验证用户当前保存的 API Key 可以调用官方云 API。

## 2. Source requirements

- RPD 章节或需求 ID：AI Provider / BYOK；
- Accepted ADR：ADR-0008；
- 模块文档：`docs/architecture/process-model.md`；
- 关联 Issue/Task：TASK-0061、TASK-0060。

## 3. Context

设置页目前只能确认加密凭据文件存在，不能证明 Key 有效、网络可达或官方 API 接受鉴权。两个现有项目均为 `local-only`，通过故事 Agent 试跑会被项目隐私策略正确拒绝，因此不能把项目内容作为凭据测试载荷。

### 3.1 上游设计就绪检查

- [x] 本任务没有新增混合分类或领域维度；
- [x] Main 的 AI Provider 系统集成拥有固定官方 Endpoint 和 Credential Broker，Renderer 只获得脱敏结果；
- [x] 不新增持久化身份、业务版本、Vocabulary 或 Schema Release；
- [x] 不涉及 `source / target / current` 隔离；
- [x] 不修改数据库，无迁移和旧值映射；
- [x] 只发送鉴权请求，不发送 Prompt、项目、记忆、图谱或媒体内容；
- [x] ADR-0008 和现有 Provider 边界已覆盖本任务，不需要新 ADR。

## 4. In scope

- 新增版本化、运行时校验的 DeepSeek 连通性 IPC 契约；
- 通过受控 Credential Broker 解析 Key，只请求固定官方 `/models` Endpoint；
- 对未配置、无效鉴权、网络/超时和成功结果返回脱敏稳定状态；
- 设置页增加“测试连接”并显示不含 Provider 原始响应的结果；
- 使用用户已经配置的 Key 完成真实 UI 连通性验证。

## 5. Out of scope

- 不发送模型 Prompt 或项目内容；
- 不修改项目隐私策略；
- 不自动选择或持久化模型；
- 不记录、回显或重新保存 API Key。

## 6. Architecture constraints

- Renderer 不接触密钥和任意网络代理；
- Endpoint、Provider ID 与 CredentialRef 固定在可信代码中；
- Main 只执行 Provider 系统连通性检查，不承载故事工作流；
- 日志、响应和错误不得包含 Key、Authorization Header 或 Provider 原始 Body。

## 7. Acceptance criteria

- [x] 已配置且有效的 Key 返回 `ready`，并提供测试时间；
- [x] 未配置、无效鉴权、超时或网络错误返回稳定脱敏错误；
- [x] 请求只访问 `https://api.deepseek.com/models`，不发送项目或 Prompt 内容；
- [x] Renderer、Preload、IPC 和契约边界均运行时校验；
- [x] UI 测试证明结果可见且页面无法读取密钥；
- [x] 使用当前系统加密存储中的真实 Key 完成连接测试。

## 8. Allowed changes

- `packages/contracts` AI Provider 契约；
- `apps/desktop` Main Provider 服务/IPC、Preload、设置 UI 与相关测试；
- AI Provider 文档和本 Task Spec。

## 9. Forbidden changes

- 不修改 Kernel、Narrative 数据库或项目隐私策略；
- 不新增通用 URL/Header/Secret/Fetch IPC；
- 不提交凭据、用户项目、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：Provider Service 成功、鉴权拒绝、超时/网络错误；
- 契约/集成测试：Contracts、Main IPC、Preload 和 Renderer；
- 类型与静态检查：受影响包 typecheck、lint、Prettier；
- 构建或冒烟测试：desktop package，最终目标阶段执行 packaged smoke；
- 人工验收：设置页真实 DeepSeek 连接测试。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：向用户已明确配置的 DeepSeek 官方 API 发送一次带鉴权的只读模型目录请求，不发送项目内容；
- 回退方案：移除具名测试 IPC 和 UI；现有凭据文件不变。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增固定 `aiProvider.testDeepSeekConnection` IPC/Preload 能力，Main 通过 Credential Broker 临时解析 DeepSeek Key，只向官方 `/models` 发起带 10 秒超时的只读鉴权请求；设置页提供“测试连接”并只显示脱敏结果；
- 验收映射：Service 测试覆盖成功、401/403、429/503、凭据不可用和超时；契约、Main IPC、Preload、Renderer 测试覆盖严格 Schema、具名能力、无项目载荷和无密钥/Provider Body 回显；
- 执行的验证及结果：定向测试 5 files / 31 tests 通过；tracked Prettier、`pnpm lint`、Contracts/Desktop typecheck 通过；`pnpm test` 通过（72 files / 291 tests）；`pnpm package` 通过；通过 Electron 设置页使用当前系统加密存储中的 Key，真实调用后显示“DeepSeek 连接正常”；
- 未执行验证和原因：本 Task 未单独执行 packaged smoke，因其不读取用户凭据且无法验证真实云 Key；最终故事工作流目标完成时统一执行 packaged smoke；
- 已知限制：只验证官方 API 鉴权和基础网络，不检查账户余额、具体模型权限或付费生成质量；现有 `local-only` 项目仍按隐私策略禁止发送项目上下文；
- Commit：`e03353a feat(desktop): add DeepSeek connectivity check`；文档完成提交见本任务历史。
