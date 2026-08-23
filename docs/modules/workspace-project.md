# Workspace/Project 模块

状态：Accepted

本页记录 `workspace-project` 首个可运行纵向切片。长期边界仍以 ADR-0004、ADR-0005 和架构文档为准。

## 1. 当前职责

- 在稳定应用数据根下引导一个默认本地 Workspace；
- 维护项目注册表和 `creating → active / failed` 生命周期；
- 创建、校验并打开自包含 `.nosproj` 项目包；
- 处理项目创建幂等、同键冲突、失败隐藏和同请求恢复；
- 向桌面端提供 `project.create`、`project.list`、`project.open` 三个固定协议操作。

本切片不包含多 Workspace、项目归档/删除、导入导出、备份、Artifact 业务接纳、权限成员或 Agent 能力。

## 2. 运行边界

```text
Renderer project feature
  -> fixed Preload projects.create/list/open
  -> fixed Main IPC handlers + runtime validation
  -> KernelClient
  -> Kernel CommandBus / QueryBus
  -> workspace-project Application
  -> Repository / ProjectPackageStore ports
  -> SQLite + trusted workspace root
```

- Renderer 只接收 `ProjectSummary`，其中没有绝对路径、数据库句柄或任意 IPC 能力；
- Main 从 Electron `userData` 解析稳定根 `NarrativeOS/workspace`，不执行项目领域规则；
- Kernel 是 `workspace.sqlite`、`project.sqlite` 和项目目录的唯一写入者；
- Domain 不依赖 Electron、Zod、Kysely、SQLite 或 React。

## 3. 当前存储布局

```text
NarrativeOS/workspace/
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

1. 规范化名称并以幂等键预留 `creating` 注册记录；Audit 与 Outbox 在同一 Workspace 事务写入；
2. 在 `projects/.staging/<project-id>.nosproj` 初始化 Manifest、Project 数据库和固定目录；
3. 校验 Manifest、数据库元数据和目录结构；
4. 在同一文件系统内原子重命名为正式项目包；
5. 短事务把注册记录转换为 `active`，此后项目才会进入列表；
6. 失败记录转换为 `failed` 并从正式列表隐藏；同一幂等键和相同规范化意图可重新进入 `creating` 并恢复，意图不同返回 `CONFLICT`；
7. Kernel 启动时对 `creating` 记录执行对账；若正式包已完成，则校验后补齐 `active`。

失败信息和日志不包含绝对路径、SQL 或原始 Payload。当前 `failed` 记录需要相同创建请求重试；独立恢复中心属于后续任务。

## 5. Schema 与迁移

Workspace 首版迁移 `0001_workspace_project_registry` 创建：

- `workspaces`：默认 Workspace；
- `projects`：注册、相对路径、幂等意图和创建状态；
- `audit_log`：创建生命周期审计；
- `outbox`：创建生命周期事件。

Project 首版迁移 `0001_project_metadata` 创建 `project_metadata`。两类数据库各自维护 `schema_migrations` 和 SQL SHA-256 校验和；已应用迁移校验和不匹配时拒绝启动。连接启用 WAL、外键、Busy Timeout 和 `synchronous=NORMAL`。

## 6. 验证入口

- 真实临时 SQLite 与文件系统集成测试覆盖创建、重启、幂等冲突、失败隐藏/恢复和越界路径；
- Kernel Service 测试覆盖健康、创建、列表、打开、稳定错误和伪造协议；
- Main、Preload 和 Renderer 测试覆盖固定能力、双边校验、UI 状态和错误脱敏；
- `pnpm smoke` 在隔离临时 Workspace 中打包并启动真实应用，执行健康、创建、列表和打开后清理测试数据；
- Forge 构建把当前目标平台的 `better-sqlite3` 原生绑定放入 `app.asar.unpacked`。
