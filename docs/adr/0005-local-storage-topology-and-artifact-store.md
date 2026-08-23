# ADR-0005 使用双层 SQLite 与受控内容寻址 Artifact Store

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0016
- 替代：None
- 被替代：None

## Context

NarrativeOS 需要保存可移动项目、结构化叙事事实、海量媒体、Prompt 编译快照、生成血缘、共享模板、模型和耐久任务。SQLite 适合本地单写者业务事实，但不适合保存大型媒体；单一全局数据库不利于项目移动、归档和恢复，完全项目内存储又会重复模型和共享库内容。

Renderer、Agent、插件和外部工作流不得获得任意文件路径。项目创建、文件落盘、跨库注册和外部链接无法组成单一 ACID 事务，必须设计可恢复过程。

## Decision drivers

- 正确性：结构化记录、文件内容、哈希和引用能够持续对账；
- 安全与隐私：不向低信任运行时暴露路径、密钥和任意文件能力；
- 可靠性与恢复：崩溃、磁盘不足、项目移动和迁移失败可恢复；
- 开发与维护成本：不部署外部数据库、对象存储或同步服务；
- 性能与资源：SQLite 短事务、WAL 和内容去重满足本地工作负载；
- 兼容性与演进：项目可归档，未来可增加工作区共享 Store 和远程 Adapter。

## Options considered

### Option A：Workspace DB + Project DB + 受控 Artifact Store

工作区保存注册和共享配置，每个项目保存自身业务事实；大内容进入内容寻址 Store。优点是项目边界、备份和恢复清晰；缺点是跨库流程需要 Saga，项目与共享库之间需要显式发布和固化。

### Option B：单一 Workspace SQLite 与全局文件目录

跨项目查询和去重简单，但数据库规模、项目导出、权限隔离和移动恢复复杂，单点损坏影响全部项目。

### Option C：每个项目完全自包含并复制模型与共享素材

最容易移动，但重复占用磁盘，模板和模型升级无法受控共享，跨项目引用成本高。

### Option D：PostgreSQL、S3 或外部内容服务

具备服务端并发和共享能力，但给本地桌面引入部署、认证、端口和离线故障面，当前阶段不采用。

## Decision

采用以下存储拓扑：

```text
应用数据目录/
  workspace.sqlite
  library/
  models/
  plugins/
  cache/
  logs/
  temp/

Project.nosproj/
  manifest.json
  project.sqlite
  artifacts/
    objects/sha256/
    staging/
  indexes/
```

`workspace.sqlite` 保存项目注册、工作区设置、共享库目录、Provider 非敏感元数据、CredentialRef、模型与插件注册，以及工作区范围 Operation/Audit/Outbox。`project.sqlite` 保存项目内全部结构化业务事实、项目范围 Operation、审计、Outbox、Artifact 引用和索引元数据。

项目默认拥有独立 Artifact Store，保证移动和备份。`ArtifactRef` 从第一版包含 `storeId` 与内容哈希，以便未来增加工作区共享 Library Store；首个切片不实现跨 Store 去重。模型、LoRA 和节点包进入独立全局 Model Store，项目只锁定其 ID、版本、哈希和许可证快照。

SQLite 驱动选择 `better-sqlite3`，仅在 Kernel 中使用；类型化查询选择 Kysely，但 Repository 和领域对象不暴露 Kysely、SQL 或数据库行。迁移采用显式、不可变、带校验和的迁移声明，由 Kernel 按数据库类型和全仓唯一顺序执行；不在生产环境使用 schema push 或从当前模型自动改写历史迁移。

项目和工作区数据库分别只有 Kernel 的受控写入口。单个 Command 只建立一个数据库事务；跨数据库、数据库与文件、以及数据库与外部服务之间使用显式 `DurableOperation`/Saga、临时状态和补偿，不宣称跨介质 ACID。

Operation 必须声明 `workspace` 或 `project` Scope，并写入对应数据库。跨 Scope 流程使用有关联 ID 的父子 Operation/Saga，不能让一个 Lease 同时声称拥有两个数据库事务。

## Consequences

### Positive

- 项目可以独立移动、归档、校验和恢复；
- 大型媒体不膨胀 SQLite，结构化事实仍可事务和查询；
- 项目素材、共享发布物和全局模型具有明确生命周期；
- 后续远程 Store 或共享库可以通过 `storeId` 和 Port 增加。

### Negative

- 跨项目搜索需要工作区投影，不能直接事务查询所有 Project DB；
- Project、Workspace 和文件写入需要恢复状态与对账工具；
- `better-sqlite3` 是原生模块，需要 Electron ABI、ASAR、签名和多平台打包验证；
- 项目导出必须收集共享引用或明确列为外部依赖。

### Risks and mitigations

- 文件存在但数据库未关联 → 文件先进入 staging/对象目录，启动扫描并按操作日志回收孤立内容；
- 数据库已引用但文件缺失 → 提交前校验内容，健康检查按哈希重定位或从备份恢复；
- 路径穿越或符号链接逃逸 → 可信进程规范化真实路径并验证允许根，用户选择生成受限 FileGrant；
- 共享库删除破坏项目 → 项目绑定不可变发布版本，归档/导出时可固化内容；
- Migration 失败损坏项目 → 迁移前一致性备份，短事务执行，失败保留旧副本并进入只读恢复；
- 原生模块无法打包 → 增加 Forge 原生模块解包配置，并在目标 OS/架构运行安装包 smoke。

## Implementation constraints

- `ArtifactRef` 至少包含 `storeId`、SHA-256、字节大小和媒体类型；业务对象使用稳定 ID，不把哈希当业务 ID；
- Artifact 写入顺序为临时写入、刷新、哈希和媒体校验、同文件系统原子重命名、数据库关联；
- 源文件和已登记 Artifact 不原地覆盖，新内容创建新版本；
- 删除先产生业务 tombstone/回收状态，引用检查与保留期满足后才允许物理 GC；
- 备份使用 SQLite 一致性快照和 Manifest，不复制正在写入的数据库文件；
- 备份目标默认位于项目目录之外，避免递归包含；
- Renderer、Agent 和插件只接收 ArtifactRef、ResourceRef、SourceLocator 或 FileGrant，不接收内部绝对路径；
- 用户导入默认复制到项目；外部链接是显式高级选项，必须保存哈希和重定位信息；
- Cache、缩略图、FTS、向量和图投影均可删除重建，不得成为事实真源；
- 凭据明文、OAuth Token 和设备许可证不得进入数据库、项目包、Artifact 或备份。

## Validation

- 在真实临时目录验证导入、重复内容、崩溃中断、磁盘不足、缺失文件、孤立文件和项目移动；
- Migration 测试覆盖空库、上个受支持版本、失败回滚和校验和不一致；
- 打包测试覆盖 `better-sqlite3` 在目标 OS/架构、ASAR 和签名环境中的加载；
- 备份恢复验证项目 ID、版本、Artifact 哈希和血缘保持一致；
- 安全测试覆盖目录穿越、符号链接、特殊文件和伪造 FileGrant。

## Revisit conditions

- `node:sqlite` 达到稳定状态并在目标 Electron、FTS、备份和打包矩阵中验证通过；
- 单项目数据或并发写入超出 SQLite 的可接受范围；
- 团队协作需要远程多写者服务；
- 工作区共享 Store 的磁盘收益和调用规模足以抵消归档复杂度；
- 商业要求需要项目全盘加密或受信任远端密钥服务。
