# ADR-0023 DSH Headless AI 控制面与本地直连模型

- 状态：Accepted
- 日期：2026-08-28
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0095
- 替代：ADR-0008 中 Pi Agent Core 默认运行时与独立 Agent Host 的决策
- 被替代：None

## Context

NarrativeOS 已验证 Production Kernel、候选、采用、版本和持久化边界，但旧 Renderer 依赖大量页面、按钮和独立 Agent 面板。用户已经决定将产品重构为 AI 原生控制面：用户通过一个主 Agent 描述目标，主 Agent 再按任务启动受限的专业子 Agent；Kernel 继续拥有正式业务事实、确定性工作流、权限、验证和 Command Bus。

ADR-0008 选择 Pi Agent Core 作为默认 Agent Loop，并增加独立 Agent Host。进一步调研和原型验证表明 DeepSeek Harness 已经提供主 Agent、父子 Agent、结构化输出、后台 Job、固定 Workflow、会话持久化和上下文压缩。继续同时维护 Pi Agent Host 与 DSH 会产生两个 Agent Runtime、两套会话生命周期和重复的工具适配。

`opc-desktop` 已形成一套可复用的 DSH Headless 桌面控制面：Electron Main 运行 Headless JSON-RPC，Renderer 使用一次性导入并长期二开的 `packages/dsh-webui` 源码包。该实现中的登录、牙科角色、Java 中央模型网关和企业业务插件不属于 NarrativeOS。

## Decision drivers

- AI 原生：主 Agent 是默认交互入口，专业子 Agent 是受控执行者；
- 单一运行时：不并存 Pi Agent Core 与 DSH 两套 Agent Loop；
- 单一事实真源：Kernel 继续独占领域事实、正式 Workflow、Candidate 和 Adoption；
- 本地优先：桌面端不要求登录，不依赖中央模型代理服务；
- 安全：Renderer 不接触模型密钥、Node、DSH 进程或项目数据库；
- 可维护 UI：复用经过验证的 DSH WebUI 源码包，而不是启动或嵌入独立 WebUI 服务；
- 可回溯：固定 DSH Runtime 和 DSH WebUI 导入来源，后续选择性合并上游变化。

## Options considered

### Option A：保留 Pi Agent Host，DSH 只做 UI

UI 可以快速迁移，但主 Agent、子 Agent、会话和工具生命周期仍由两个 Runtime 分担，形成长期重复适配，不采用。

### Option B：启动 DSH WebUI 服务并在 Electron 中加载

接入成本较低，但会引入额外 Web 服务、来源和安全边界，Renderer 也难以与 Kernel 的本地能力保持窄契约，不采用。

### Option C：DSH Headless 控制面 + 本地源码 UI Fork + Kernel Bridge

Electron Main 监督 DSH Headless；Renderer 编译仓库内 `dsh-webui` 包；DSH 专用插件通过受控 Bridge 请求 Kernel 准备工作和提交候选。模型凭据由 Main 的 Credential Broker 在 DSH 子进程启动时短暂注入。采用此方案。

## Decision

### 1. 运行时拓扑

```text
React Renderer
  └─ @narrativeos/dsh-webui（编译期源码包，不是服务）
       ↓ 具名 Preload IPC
Electron Main
  ├─ DSH Headless 生命周期与 JSON-RPC 适配
  ├─ Credential Broker / Provider 配置
  └─ Production Kernel 受控路由
       ├─ DSH Main Agent
       └─ DSH 专业 Subagents / host-owned Workflows
```

删除 Pi Agent Core 作为产品默认 Runtime 的地位。迁移完成后 Electron 不再构建或启动旧 `apps/agent-host`；旧实现只允许在迁移提交历史中恢复，不保留并行生产路径。

### 2. UI 来源

`packages/dsh-webui` 以 `opc-desktop` 提交 `f268adefb66267b232e97d5ebb27d8f31cf1d7c2` 中的同名包作为一次性源码基线。导入后：

- 包名、用户文案、品牌和公开契约改为 NarrativeOS；
- 不复制登录、牙科角色工作台、Java API 或中央模型网关；
- 不启动 `third_party/deepseek-harness` 的 WebUI，不加载远端 UI；
- 后续 DSH WebUI 更新只做只读比较和人工选择性合并；
- Renderer 只消费 Runtime 中立 ViewModel，不识别 DSH JSON-RPC 原始帧。

### 3. 模型访问

NarrativeOS 不要求账户登录，也不调用中央模型代理服务。Main 从现有 OS-backed Credential Broker 解析用户已配置的 Provider 凭据，并仅向当前 DSH 子进程注入固定 Provider、Base URL、Model ID 和密钥环境变量。Renderer 只能读取脱敏配置状态和提交新的当前输入密钥，不能读取、枚举或回显密钥。

首个适配器使用 DSH 官方 `llm-deepseek` Provider 直连固定 DeepSeek API；后续 Provider 仍需通过项目自有配置和安全边界接入，不能允许 Renderer 或 Agent 自报任意 URL、Header 或 CredentialRef。

### 4. 主 Agent 与子 Agent

主 Agent 在模型可见工具中调用 NarrativeOS 专用工具。工具插件从 DSH 执行上下文取得当前 `exec.agent`，把它作为 `parent` 启动受限子 Agent或宿主预置 Workflow。Kernel 不持有 DSH Agent 对象，也不直接创建运行时子 Agent。

专业工具的固定流程是：

1. DSH 插件向 Kernel 请求 `ExecutionSpec`；
2. Kernel 锁定 ContextSnapshot、Preset、ToolPolicy、输出契约、预算和 Capability；
3. DSH 以当前主 Agent 为 parent 启动子 Agent；
4. 子 Agent 只获得白名单工具和最小上下文；
5. 结构化输出交给 Kernel 校验并登记 Candidate；
6. 主 Agent只获得有界摘要、候选引用和下一步，不继承完整子 Agent 对话；
7. 正式采用继续由 Kernel Command Bus 和显式 Adoption 完成。

简单一次性委派直接使用 Subagent Runtime；多阶段、扇出或评审流程使用 NarrativeOS 预置 Workflow。禁止让模型生成和运行任意 Workflow 脚本。

### 5. 会话、压缩和事实边界

DSH Session JSONL 是 AI 对话的耐久运行记录，但不是项目业务事实真源。项目、故事、剧情、剧本、候选、采用和任务状态仍只由 Kernel 管理。DSH Profile 必须显式启用受控 Compaction 与 Tool Result Pruning；大结果通过 Kernel 的分页 DTO 或 ArtifactRef 返回，不把完整项目或完整子 Agent 轨迹注入主上下文。

### 6. DSH 来源和扩展

DSH Runtime 固定到评审过的明确 commit。NarrativeOS 业务逻辑位于仓库自有 DSH 插件；若标准 SDK 缺少 DSH→Host 请求、取消或生命周期能力，只在下游 fork 中增加通用协议能力，不把 NarrativeOS 领域代码写入 DSH core。

开发模式可以使用评审后的源码 carrier；打包产物通过构建脚本生成到未跟踪的本机资源目录，不提交大型 Runtime 二进制。

## Consequences

### Positive

- 主 Agent、子 Agent、后台 Job、会话和压缩统一到一个 Runtime；
- UI 直接复用 DSH 控制面交互，不需要额外 WebUI 服务；
- 去除登录和中央代理后，本地个人用户可以直接使用自己的 Provider 凭据；
- Kernel 的领域边界、Command Bus、候选和显式采用保持不变；
- 子 Agent 的完整轨迹不会无限膨胀主 Agent 上下文。

### Negative

- 需要维护 DSH 下游固定版本、Host Bridge 和 UI Fork；
- 旧 Kernel AgentRuntimePort 在迁移期需要适配到 DSH ExecutionSpec/结果语义；
- DSH 当前仍处于快速演进阶段，升级必须评审和固定版本；
- 首次构建本机 DSH Runtime 需要额外时间与磁盘空间。

### Risks and mitigations

- DSH Session 成为第二业务真源 → 只保存交互记录，所有正式写入回到 Kernel；
- Agent 通过通用工具越权 → 默认空工具集，按 ExecutionSpec 白名单和短期 Capability 授权；
- 任意 Workflow 脚本扩大执行权限 → 只允许宿主预置 Workflow；
- 直接模型密钥泄漏 → Main 安全存储、子进程最小环境、Renderer 永不读取；
- 上下文无限增长 → 显式 Compaction、Tool Result Pruning、有界摘要和 ArtifactRef；
- UI Fork 漂移 → 固定导入 commit、保留来源说明、只读 Diff 与人工合并；
- Runtime 二进制污染仓库 → 源码构建、资源忽略和打包时显式接纳。

## Validation

- 应用无需登录即可进入 DSH 控制面；
- Electron 只启动 Headless DSH，不监听或加载独立 WebUI；
- 未配置 Provider 时显示可恢复的配置提示，不泄漏密钥；
- 配置有效 Provider 后可创建会话、发送消息、流式展示回答、停止运行并恢复本地会话；
- 主 Agent 启动子 Agent 时保留 parent lineage，结构化结果有界返回；
- Renderer 依赖检查证明其不能导入 Node、Electron、Kernel 实现或 DSH 私有协议；
- Pi Agent Host 不再进入构建和启动链路；
- Typecheck、Lint、测试、生产构建、打包冒烟和真实 Electron 交互通过。

## Revisit conditions

- DSH 无法提供稳定的 Headless、子 Agent、取消或会话恢复语义；
- 下游 fork 长期维护成本高于替代 Runtime；
- 多用户远端执行成为主路径，需要把 DSH Control Plane 移到独立受控服务；
- Provider 或系统安全要求需要比本机子进程更强的容器/虚拟机隔离。
