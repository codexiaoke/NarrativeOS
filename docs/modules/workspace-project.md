# Workspace/Project 模块

状态：Accepted

本页记录 `workspace-project` 首个可运行纵向切片。长期边界仍以 ADR-0004、ADR-0005 和架构文档为准。

## 1. 当前职责

- 在稳定应用数据根下引导一个默认本地 Workspace；
- 维护 Workspace 级默认文本模型选择，并以 revision、幂等回执、Audit 与 Outbox 记录设置变更；
- 维护项目注册表和 `creating → active / failed` 生命周期；
- 创建、校验并打开自包含 `.nosproj` 项目包；
- 持久化创建来源和不可变 `DeliveryClassificationVersion`，并向项目页返回当前交付分类；
- 把当前权威 DeliveryClassificationVersion、预算与类型化技术规格发布为不可变 `DeliveryBriefRelease`，保留 sequence、manifest hash、supersede/revoke 历史和幂等审计；
- 处理项目创建幂等、同键冲突、失败隐藏和同请求恢复；
- 向桌面端提供项目创建/读取以及具名 Delivery Brief publish/get/revoke 固定协议操作。
- 以不可变 `DirectingKnowledgeBindingVersion` 显式锁定、升级和回滚项目使用的电影术语与 RulePack Release。

本切片不包含多 Workspace、项目归档/删除、实际导入、通用备份恢复、Artifact 业务接纳、权限成员或项目级模型覆盖。小说、剧本、模板、备份和复制入口只展示后续能力，不会建立虚假业务数据。

## 2. 运行边界

```text
Renderer project feature
  -> fixed Preload projects.create/list/open + Delivery Brief publish/get/revoke
     + aiProvider.getTextModelSettings/setTextModelSettings
  -> fixed Main IPC handlers + runtime validation
  -> KernelClient
  -> Kernel CommandBus / QueryBus
  -> workspace-project Application
  -> Repository / ProjectPackageStore ports
  -> SQLite + trusted workspace root
```

- Renderer 的列表只接收轻量 `ProjectSummary`；创建和打开接收带正式 Delivery 版本的 `ProjectDetails`。两者都不包含绝对路径、数据库句柄或任意 IPC 能力；
- Main 从 Electron `userData` 解析稳定根 `NarrativeOS/workspace`，不执行项目领域规则；
- Kernel 是 `workspace.sqlite`、`project.sqlite` 和项目目录的唯一写入者；
- Provider Profile、模型能力、默认选择与 Endpoint 属于 Workspace 非敏感偏好；每个 Profile 的 API Key 仍由 Main Credential Broker 使用 Electron `safeStorage` 独立持有，不进入 Workspace 或项目数据库；
- Domain 不依赖 Electron、Zod、Kysely、SQLite 或 React。

## 3. 当前存储布局

```text
NarrativeOS/workspace/
├── backups/migrations/
│   ├── workspace/
│   └── projects/<project-id>/
├── workspace.sqlite
└── projects/
    ├── .staging/
    │   └── <project-id>.nosproj/
    └── <project-id>.nosproj/
        ├── manifest.json
        ├── project.sqlite
        ├── artifacts/
        │   ├── objects/sha256/
        │   └── staging/
        └── indexes/
```

目录名只由 Kernel 生成的 UUID ProjectId 构造，项目名称不参与路径。Workspace Registry 只保存受控相对路径。`manifest.json` 仅保存格式、格式版本、ProjectId 和创建时间；项目名称保存在项目数据库，不复制为 Manifest 业务事实。

## 4. 创建与恢复

空白项目创建采用短事务与文件阶段组合，不伪装成跨介质 ACID 事务：

1. 规范化名称、创建来源和完整 Delivery Selection，以完整意图指纹和幂等键预留 `creating` 注册记录；Audit、Outbox 和不可变创建意图在同一 Workspace 事务写入；
2. 在 `projects/.staging/<project-id>.nosproj` 初始化 Manifest、Project 数据库、正式 Delivery v1、当前 Binding 和固定目录；
3. 校验 Manifest、数据库元数据、当前 Delivery 版本和目录结构；
4. 在同一文件系统内原子重命名为正式项目包；
5. 短事务把注册记录转换为 `active`，此后项目才会进入列表；
6. 失败记录转换为 `failed` 并从正式列表隐藏；同一幂等键和相同完整规范化意图可重新进入 `creating` 并恢复，名称或任一 Delivery 字段不同均返回 `CONFLICT`；
7. Kernel 启动时对 `creating` 记录执行对账；若正式包已完成，则校验后补齐 `active`。

失败信息和日志不包含绝对路径、SQL 或原始 Payload。当前 `failed` 记录需要相同创建请求重试；独立恢复中心属于后续任务。

## 5. Schema 与迁移

Workspace 首版迁移 `0001_workspace_project_registry` 创建：

- `workspaces`：默认 Workspace；
- `projects`：注册、相对路径、幂等意图和创建状态；
- `audit_log`：创建生命周期审计；
- `outbox`：创建生命周期事件。

Workspace 迁移 `0002_workspace_project_creation_intents` 新增旧研究期创建意图；`0003_workspace_delivery_classification_intents` 将其重建为稳定 Content Form Term ID 与 Delivery Version ID。旧 Content Form 不做映射，统一重置为 `nos.delivery.form.unspecified`。该表只服务创建 Saga 恢复，不是当前 Delivery 真源。

Project 首版迁移 `0001_project_metadata` 创建 `project_metadata`。旧研究期迁移 `0002`/`0003` 曾建立通用设置快照；`0007_project_delivery_classification` 新增 `project_origins`、不可变 Delivery Version、项目当前 Binding、Audit 与 Outbox，并删除旧运行时设置表。复合外键同时锁定项目所有权以及 Vocabulary Release/Content Form Term。旧 Content Form 不迁入正式版本，统一重置为 `unspecified`；平台、语言、画幅、结构/时长、质量、隐私和权利等正交设置保留。

项目迁移 `0013_project_delivery_script_release` 的 Workspace & Project 部分新增类型化 Delivery Brief Release、当前 Binding、Policy 引用、Command receipt、Audit 和 Outbox 表。发布请求不能提交分类快照；Application Service 始终读取项目当前 DeliveryClassificationVersion，并校验分辨率与权威画幅精确一致。预算以 ISO 币种和最小货币单位保存，帧率以整数分子/分母保存；新版本只推进旧 current 为 `superseded`，显式 revoke 不删除 manifest。

Workspace migration `0004_workspace_directing_knowledge_library` 保存 Library 所有的电影术语和导演规则 Release；Project migration `0016_project_directing_knowledge` 只保存项目 Binding Version、current、命令回执、Audit 与 Outbox。知识定义与项目选择即使物理同置也通过 Repository 和公开服务隔离；业务回滚追加新版本，不修改历史。

Workspace migration `0005_workspace_text_model_settings` 新增单例当前文本模型设置及命令回执。默认迁移值为本机 loopback OpenAI-compatible Provider；后续可显式切换到固定官方地址的 DeepSeek。设置保存稳定 Provider ID、Model ID、本地 Endpoint、revision 与更新时间，不保存 Credential、Prompt 或项目内容。迁移前创建 `before-0005_workspace_text_model_settings` 一致性备份，已有设置变更通过 Audit 与 Outbox 追踪。

Workspace migration `0006_workspace_ai_model_profiles` 在不改写 `0005` 的前提下增加完整的非敏感文本模型配置 JSON、revision、幂等命令回执、Audit 与 Outbox。配置包含多个 Provider Profile、DSH catalog route、自定义协议/Base URL、模型容量/模态/推理强度和 Workspace 默认选择；旧 DeepSeek/loopback 设置确定性迁移为首个 Profile。CredentialRef 可以进入配置，API Key 仍只存在于 Main 的 OS-backed Credential Broker。

项目迁移 `0004_project_artifact_store` 建立 Artifact 平台的内容引用、导入恢复、逻辑回收、Audit 和 Outbox 表；具体职责与二进制接纳流程见 `artifact-platform.md`。Artifact 仍是平台技术记录，不承载 Production Asset 的候选、采用或使用关系。

项目迁移 `0023_project_storyboard_animatic_occurrence_transitions` 以递增方式补充 Animatic occurrence transition 表。研究阶段曾有两个 `0020_project_storyboard_continuity_release` 精确校验和进入本地项目：提交前格式版本不含该表，后续误扩展版本包含该表。Kernel 只接受这两个精确 lineage 的合法迁移状态：首次收口前必须匹配各自表结构且没有 `0023` 记录；收口后的再次启动必须同时存在 transition 表与 checksum 精确匹配当前不可变 SQL 的 `0023` 记录。数据库历史 checksum 保持不变；未知 `0020`、伪造 `0023` 或 migration 记录与表结构不一致仍拒绝启动。

Workspace 和 Project 数据库在已有数据上应用新迁移前均使用 SQLite 在线备份。备份位于项目包外的 `workspace/backups/migrations/`，包含源迁移版本、一致性数据库快照、SHA-256、项目 Manifest 副本及 Artifact 哈希清单；现有备份在继续迁移前必须通过完整性校验。两类数据库各自维护 `schema_migrations` 和 SQL SHA-256 校验和；已应用迁移校验和不匹配时拒绝启动。连接启用 WAL、外键、Busy Timeout 和 `synchronous=NORMAL`。

## 6. Delivery 分类与协议

当前三步中文创建向导依次收集：

1. 创建方式：当前只允许空白项目；
2. 项目目标：名称、内容形态、主平台和主要语言；
3. 生产基线：主画幅、单篇/系列结构与目标时长、质量档位、隐私策略和权利声明。

`project.create` 直接提交严格 `DeliveryClassificationSelection`：Content Form 必须是 `nos.delivery.form.*` 稳定 Term ID，其余字段表达平台、语言、画幅、结构/时长、质量、隐私和权利。创建成功形成锁定 `nos.core.creative:v1` 的 `DeliveryClassificationVersion` v1，包含稳定版本 ID、来源、确认状态、理由和创建元数据。

Protocol v10 新增 `project.publishDeliveryBriefRelease`、`project.getDeliveryBriefReleases` 和 `project.revokeDeliveryBriefRelease`。Delivery Brief 是下游锁定的正式项目输入，不替代仍可编辑的项目分类；发布中心只提交预算、技术规格、变更摘要和 expected current release。Narrative 与 Production Visual Development 通过公开 DeliveryBriefService 解析明确 Release，不读取 Workspace & Project 私有表。Protocol v12 加入 Visual Classification 与 Visual Bible，v13 加入导演知识 Catalog、Binding 与确定性评估能力，但不改变这些 Release 契约的所有权。

Protocol v24 新增 `aiProvider.getTextModelSettings` Query 与 `aiProvider.setTextModelSettings` Command。Renderer 只读取/提交严格 DTO；Preload 与 Kernel 双边校验 Provider、Model ID 和 Endpoint，本地 Endpoint 只接受 loopback 地址。全局默认只影响之后启动的 Agent Run，每个 Run 仍保存实际 Provider 执行快照；项目 `local-only` 等隐私策略优先于全局设置，禁止自动改写隐私或静默回退 Provider。

Protocol v39 将模型设置扩展为 ADR-0023 的多 Profile 契约，并增加 Provider catalog、按 Profile 写入/删除凭据、连接测试和 OpenAI-compatible 模型发现的具名能力。内置目录由锁定 DSH/pi-ai 版本生成；Renderer 永远只能看到凭据是否已配置。主会话按 `(profileId, modelId)` 选择，Kernel 结构化 Agent Run 锁定实际 Endpoint、Model 与 CredentialRef，DSH Runtime 以完整快照匹配 Profile，避免同名 Model ID 猜测或回退到 DeepSeek 默认值。

该破坏性契约将 Kernel 协议提升到 v4，不接受旧 Payload 或旧值别名。`project.list` 继续返回轻量摘要；`project.create` 和 `project.open` 返回同一 `ProjectDetails`，直接包含正式 Delivery Version。`project.sqlite` 是当前版本与项目 Binding 的事实真源，Workspace 创建意图只用于跨文件创建的幂等恢复。Delivery Content Form 不推断 Story Era、World Mode、Genre、Setting、Visual Medium 或导演规则。

## 7. 验证入口

- 真实临时 SQLite 与文件系统集成测试覆盖正式 Delivery v1 创建、重启、幂等冲突、失败隐藏/恢复、旧研究库重置迁移、项目外完整性备份、跨项目 Binding 篡改和越界路径；
- Kernel Service 测试覆盖健康、创建、列表、打开、稳定错误和伪造协议；
- Main、Preload 和 Renderer 测试覆盖固定能力、双边校验、UI 状态和错误脱敏；
- 日常桌面验收使用 `pnpm dev` 启动真实 Electron 开发窗口；完整打包烟测只在发布准备或打包链路变化时执行；
- Forge 构建把当前目标平台的 `better-sqlite3` 原生绑定放入 `app.asar.unpacked`。
