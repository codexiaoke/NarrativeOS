# 系统架构总览

状态：Accepted

NarrativeOS 采用“安全桌面壳 + 独立 Production Kernel + 隔离 AI/执行进程”的本地优先模块化单体。项目事实由 Kernel 管理；Renderer、Agent、DSH、插件和 Sidecar 都是受控客户端或执行器，不能建立第二套业务逻辑。

## 1. 目标运行时

```text
┌──────────────────────── Electron Desktop ────────────────────────┐
│ React Renderer                                                   │
│   │ window.narrativeOS：具名、最小、运行时校验的能力             │
│   ▼                                                              │
│ Preload ──► Electron Main                                        │
│              │ 窗口/系统集成/安全策略/进程监督/Credential Broker │
└──────────────┼────────────────────────────────────────────────────┘
               │ 版本化内部协议 + Capability
       ┌───────┴────────┬──────────────────┐
       ▼                ▼                  ▼
Production Kernel   DSH Control Plane Workers / Sidecars
Command/Query Bus   Main/Subagents    ComfyUI / FFmpeg
领域模块与事务       Context 消费       本地模型 / Provider Adapter
Tool Gateway         Tool 请求         外部任务执行
Durable Operations
       │
       ├── workspace.sqlite
       ├── <project>.nosproj/project.sqlite
       └── Artifact Store / Outbox / Derived Indexes
```

进程只是故障和权限边界，不等于领域边界。8 个领域上下文先作为 Kernel 内部模块落地；只有在独立权限、部署、资源或复用价值被证明后才提取为包或服务。

## 2. 运行时职责

| 运行时 | 核心职责 | 禁止事项 |
|---|---|---|
| Renderer | React 展示、交互状态、草稿、调用 Preload 能力 | Node、Electron、SQLite、任意文件、密钥、通用 IPC |
| Preload | 暴露具名白名单、校验 IPC 参数/结果、管理订阅 | 领域规则、通用 `invoke`、路径/Token 泄漏 |
| Main | 窗口和协议、安全策略、系统集成、进程监督、凭据代理、受控路由 | 持久化和领域决策、长任务业务状态机 |
| Production Kernel | Command/Query、领域规则、事务、持久化、权限、审计、Tool Gateway、耐久任务 | Electron/React、直接依赖具体 AI 或执行 Provider |
| DSH Control Plane | Headless 主/子 Agent、模型调用、锁定上下文消费、Tool 请求、会话压缩 | 直接访问项目 DB/文件/Keychain、通用编码工具、正式业务写入 |
| Worker/Sidecar | GPU/CPU 重任务、第三方运行时、外部执行和进度报告 | 成为项目任务真源、绕过 Kernel 采用结果 |
| DSH 插件 | 受限领域工具、Host Bridge 与预置 Workflow | 自有领域真源、永久权限、直连数据库、任意模型生成脚本 |

## 3. Kernel 领域上下文

| 上下文 | 拥有的核心事实 |
|---|---|
| Workspace & Project | 工作区、项目生命周期、项目设置、Delivery Classification/Variant、成员/设备范围 |
| Market & Portfolio | 市场研究、题材池、作品组合、立项决策和研究来源 |
| Rights & Governance | 权利、授权、敏感级别、合规限制、审批策略和审计 |
| Narrative | 格式中立叙事设计、Source/Target Narrative Classification、来源/目标正典、Story Bible、角色认知、观众披露、事件/因果/时间线、分支、改编、剧情契约、小说/剧本实现、ScriptScene、Story Assertion、本体扩展和语义外观状态 |
| Production | Visual Classification 与 Visual Development、Storyboard、Media、Audio、Post 子模块；分镜/镜头、实际妆造与场景绑定、Prompt 实例、项目 Asset/Candidate、配音和时间线的质检与采用 |
| Execution | Provider/模型能力、可执行工作流、RenderJob、外部执行和技术校验 |
| Library | Prompt/Skill/AgentPreset 等可复用内容，以及其他上下文发布物的跨项目目录、授权和锁版引用 |
| Distribution & Intelligence | 导出、交付、发布、反馈、成本和效果分析 |

详细所有权和协作关系见 `domain-map.md`。模块不能读写其他上下文的表或 Repository；需要强一致时使用经评审的小事务边界，其余通过公开 Application API、版本化事件、Outbox 和 Saga 协作。

产品工作区不等于 Bounded Context。Production 首期在同一上下文内按 Visual Development、Storyboard、Media Production、Audio Production 和 Post Production 隔离 Application API、Repository、表、Command/Query 和事件；只有独立权限、资源、部署或团队价值被证明后才提取。端到端交付使用类型化不可变 Release，详见 `modular-content-production-system.md`。

## 4. 平台能力

下列能力服务多个领域，但不是新的“万能领域”：

- Identity、Authorization、Approval 和 Audit；
- SQLite Unit of Work、Migration、Outbox 和 Saga；
- Artifact Store、FileGrant、内容哈希和媒体校验；
- Durable Operation Runtime、OperationEnvelope、Attempt、Lease 和 Reconciler；
- DSH Execution Bridge、Context Compiler 和 Tool Gateway；
- Provider Registry、Credential Broker 和 Executor Port；
- Diagnostics、Tracing、Metrics 和错误分类；
- FTS、Graph Projection、Vector Retrieval 等可重建索引；
- Version Dependency、Impact Projection 和跨模块组合 Read Model。

本地向量索引由受监督的 Indexer Worker 构建；Worker 只消费锁定版本并更新可重建索引状态，不能写 Narrative 正典。角色妆造的语义约束属于 Narrative，具体 Look 版本和镜头绑定属于 Production。详细边界见 `narrative-design-and-memory.md`。

领域模块依赖自身拥有的 Port 或稳定平台接口，不能依赖基础设施实现。平台能力也不能通过通用 CRUD、通用 SQL 或通用文件 API 绕过领域模型。

## 5. 事实真源

| 数据 | 正式真源 | 非真源 |
|---|---|---|
| 项目业务事实、版本、审批、项目范围 Operation | 项目 `project.sqlite` | React Store、Agent State、外部队列 |
| 工作区索引、偏好、非敏感凭据引用、工作区范围 Operation | `workspace.sqlite` | 项目缓存、Renderer localStorage |
| 大文件和不可变快照 | Artifact Store + 数据库 `ArtifactRef` | 临时目录、ComfyUI 输出目录 |
| 密钥 | 操作系统 Keychain | SQLite、配置文件、Prompt、日志 |
| Agent 图执行状态 | 受控 Checkpoint，可从正式记录对账 | 领域事实、生产任务真源 |
| 搜索、知识图谱和向量结果 | 可重建 Projection/Index | 原始 Story Bible 和来源证据 |
| 外部执行 | Kernel 中的任务意图和镜像状态 | Provider/ComfyUI 队列单独存在的状态 |

任何“批准、采用、发布、删除、付费、数据出境”都必须成为显式 Command；模型输出、检索命中和外部生成结果默认只是 Proposal、Candidate 或 Artifact。

## 6. 当前部署单元与目标演进

当前已落地：

- `apps/desktop`：Electron Main、Preload 和 Renderer；
- `apps/kernel`：由 Main 启动的 Production Kernel Utility Process；
- `packages/contracts`：跨进程 Schema、类型和协议常量；
- `packages/kernel-client`：不依赖 Electron 的请求关联客户端；
- `packages/command-bus`：Kernel 内消息分发基础；
- `packages/diagnostics`：安全结构化日志接口；
- `packages/ui`：无业务含义的 UI 原语。

按纵向切片逐步增加，而不是立即创建空目录：

- `apps/kernel/src/modules/<context>`：8 个领域上下文的默认落点；
- `apps/kernel/src/platform/*`：持久化、Artifact、Outbox、权限等适配；
- `packages/runtime-dsh` 与仓库内 DSH 插件：AI 控制面和受控执行边界；
- Worker/Sidecar Adapter：对应生产能力首次进入验收范围时建立；
- 稳定且具有独立价值的模块才提取为 `packages/*`。

## 7. 架构演进原则

1. 先做可验收纵向切片，再抽象共享能力；
2. 正式写路径统一经过 Kernel Command Bus，读路径经过 Query Bus；
3. DSH 主/子 Agent 和插件统一使用 Tool Gateway，不直接调用 Repository；
4. 大文件进入 Artifact Store，SQLite 保存结构、关系、哈希和受控引用；
5. 外部副作用由 DurableOperation 驱动，数据库事务内只保存意图和状态；
6. Graph、FTS、Vector、缓存和 Checkpoint 均可重建或对账，不取代领域事实；
7. 第三方 SDK 只存在于 Adapter/隔离进程，核心 Port 使用项目自有类型；
8. 重大或难以逆转的变化先更新 ADR，不能让实现反向定义架构。

## 8. 已接受决策

- `../adr/0001-pnpm-modular-monorepo.md`
- `../adr/0002-electron-forge-vite-and-utility-kernel.md`
- `../adr/0003-versioned-runtime-validated-ipc.md`
- `../adr/0004-kernel-modular-monolith-and-bounded-contexts.md`
- `../adr/0005-local-storage-topology-and-artifact-store.md`
- `../adr/0006-temporal-narrative-graph-and-versioned-ontology.md`
- `../adr/0007-database-prompt-library-and-context-compiler.md`
- `../adr/0008-isolated-agent-host-pi-agent-core-and-tool-gateway.md`
- `../adr/0009-durable-operations-and-external-execution.md`
- `../adr/0010-format-neutral-narrative-core.md`
- `../adr/0011-epistemic-memory-and-local-hybrid-retrieval.md`
- `../adr/0012-modular-production-pipeline-and-immutable-releases.md`
- `../adr/0013-versioned-generative-iteration-and-explicit-adoption.md`
- `../adr/0014-multidimensional-versioned-creative-classification.md`
- `../adr/0023-dsh-headless-ai-control-plane.md`
