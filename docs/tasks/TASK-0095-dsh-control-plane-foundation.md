# TASK-0095 DSH AI 控制面基础迁移

- 状态：In Progress
- 日期：2026-08-28
- 关联 ADR：ADR-0023

## 1. Goal

将 `opc-desktop` 已验证的 DSH 桌面控制面基础迁入 NarrativeOS 空白 Renderer，形成无需登录、不依赖中央模型代理服务、也不启动独立 WebUI 的本地 AI 会话首页，并用真实 Electron 启动验证。

## 2. User outcome

- 启动 NarrativeOS 后直接进入 AI 会话控制面；
- 左侧可创建和选择本地会话，中间是主 Agent 对话与输入区，详情栏默认收起；
- 用户不需要登录；
- 模型通过 NarrativeOS 本机安全凭据直连，不经过 OPC Java 或其他中央代理；
- UI 由仓库内 `@narrativeos/dsh-webui` 源码包编译，不启动 DSH WebUI 服务。

## 3. Source baseline

- 源仓库：`/Users/example/code/project/opc-desktop`
- 源提交：`f268adefb66267b232e97d5ebb27d8f31cf1d7c2`
- UI 基线：`packages/dsh-webui`
- 仅选择性迁入通用 Runtime 契约、Headless JSON-RPC 适配和主题资源；登录、牙科角色、企业数据、Java API、中央模型网关、A2A 牙科业务和交互插件全部排除。

## 4. In scope

- 新增并重命名 `@narrativeos/dsh-webui` 源码包及 DSH 主题基线；
- 定义最小 Runtime 中立会话/消息/命令/审批/提问契约；
- 在 Electron Main 中接入 DSH Headless JSON-RPC 生命周期；
- 复用现有 Credential Broker，直连固定 DeepSeek Provider；
- 增加具名、运行时校验的 DSH Preload IPC；
- 用 DSH AppFrame、Sidebar、Conversation、ChatView 和 InputBar 组合 NarrativeOS 首页；
- 支持空会话、创建会话、发送、流式展示、停止和本地会话恢复的首个纵向切片；
- 从启动与构建链路移除 Pi Agent Host；
- 更新相关架构文档、测试和构建资源。

## 5. Out of scope

- 复制 OPC 登录、牙科角色、Java 后端或中央模型会话；
- 复制 OPC 企业数据、RAG、A2A、医生/老板/运营工具和语义组件；
- 启动、嵌入或代理 DSH WebUI HTTP 服务；
- 在本任务内实现完整 NarrativeOS Kernel Tool Bridge 与全部专业子 Agent；
- 恢复已删除的传统项目、故事、剧本或分镜页面；
- 提交构建出的 200MB 级 DSH 本机二进制；
- 推送远端或发布安装包。

## 6. Acceptance criteria

- [ ] `@narrativeos/dsh-webui` 从固定 OPC commit 导入，仓库和用户界面不存在 OPC/牙科品牌泄漏；
- [ ] 应用启动直接展示三栏 DSH 控制面，右侧详情默认收起且可恢复打开；
- [ ] 不存在登录页、登录 IPC、中央模型代理请求或远端 WebUI 加载；
- [ ] 未配置 DeepSeek 凭据时 UI 给出稳定、可恢复的提示；
- [ ] 配置有效凭据时 Headless DSH 可创建本地会话并完成一轮流式对话；
- [ ] 会话关闭/重启后可从 DSH 本地记录恢复；
- [ ] Renderer 不访问 Node、Electron、文件系统、密钥、Kernel 实现或 DSH 私有 JSON-RPC；
- [ ] Pi Agent Host 不再由 Forge 构建，也不在 Main 启动；
- [ ] 新行为有自动测试，Typecheck、Lint、格式、全量测试和 Desktop 构建通过；
- [ ] 真实 Electron 窗口完成创建会话、输入、滚动、侧栏折叠和详情栏开关检查。

## 7. Allowed changes

- `apps/desktop/**`
- `apps/agent-host/**`
- `packages/dsh-webui/**`
- `packages/runtime-contracts/**`
- `packages/runtime-dsh/**`
- `packages/ui/**`
- `resources/dsh/**` 中的文本配置和 `.gitkeep`
- `scripts/dsh/**`
- Workspace manifests、Lockfile、相关测试和文档。

## 8. Forbidden changes

- 不修改 Kernel 领域规则、数据库表、Migration、正式项目数据或 Candidate/Adoption 语义；
- 不复制 OPC 密钥、部署配置、会话数据、用户数据或大型 Runtime 二进制；
- 不暴露通用 IPC、任意 URL、任意文件或任意命令执行；
- 不回滚用户已有提交和未跟踪文件；
- 不跳过 Git Hook、测试或构建检查。

## 9. Validation plan

1. 包级：DSH WebUI、Runtime Contract、JSON-RPC 客户端和投影测试；
2. 安全边界：Preload Schema、Renderer 禁止导入和 BrowserWindow 配置测试；
3. 全仓：Prettier、ESLint、Typecheck、Vitest；
4. Desktop：Vite/Forge 生产构建和 package；
5. Runtime：Headless DSH 状态/会话冒烟；
6. 真实 Electron：辅助树与截图检查首页、折叠、输入、滚动和错误态。

## 10. Rollback and data safety

- 空白首页基线保留在提交 `1e303fe`，完整旧 UI 保留在分支 `codex/backup-ui-before-rewrite-20260828`；
- DSH 会话使用独立 NarrativeOS 用户数据子目录，不读取或迁移 OPC 会话；
- 本任务不执行 Kernel 业务 Command，不修改用户项目数据库；
- 每个完整迁移目标形成独立 Commit，可按提交回退。

## 11. Completion evidence

待实现完成后填写验证命令、真实窗口检查、Commit ID、已知限制和后续 Kernel Bridge 任务。
