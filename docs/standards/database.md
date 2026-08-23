# SQLite 与数据持久化规范

## 1. 数据布局

- `workspace.sqlite` 保存项目索引、工作区配置、共享目录、非敏感 `CredentialRef` 和 Workspace Scope Operation/Audit/Outbox。
- 每个 `.nosproj` 项目使用独立 `project.sqlite`，保存项目正式结构化事实、任务、Audit、Outbox 和 Artifact 引用。
- 图片、视频、音频、模型和大文档进入 Artifact Store。
- 数据库只保存结构化数据、关系、内容哈希、元数据和受控相对路径。
- `ArtifactRef` 从第一版包含 `storeId`、SHA-256、大小和媒体类型；绝对路径不进入领域模型或跨进程契约。
- FTS、Graph、Vector、缩略图和 Cache 是带来源版本的可重建数据，不是事实真源。

## 2. 连接与并发

- 使用 `better-sqlite3`，仅由 Production Kernel 打开；查询通过 Kysely/Repository，领域层不暴露驱动和 SQL 类型。
- 使用 WAL，并明确同步、busy timeout、checkpoint 和异常退出恢复策略。
- 每个数据库只有 Kernel 的受控写入入口，禁止 Renderer、Main、Agent、Worker 或多个无协调进程直接写入。
- 事务保持短小，不在事务内等待模型、网络或长文件操作。
- 读取和写入路径必须有超时、取消和错误分类。

## 3. Schema

- 表和字段使用一致的 `snake_case`；TypeScript 映射在持久化边界完成。
- 主键、外键、唯一约束和检查约束由数据库明确表达。
- 关键查询先定义索引和排序策略，避免无界全表读取。
- 时间统一保存为明确 UTC 表示；业务时区另存语义字段。
- 金额不使用浮点数，保存最小货币单位及币种。
- JSON 字段只用于真正半结构化且不参与关键约束的数据。
- 稳定身份与不可变版本使用不同主键；哈希不替代业务 ID。
- 状态机使用受约束状态和合法转换，不使用多个布尔字段组合隐式状态。

## 4. 迁移

- 已提交并可能被用户执行的迁移永远不得修改。
- 每次 Schema 变化必须新增迁移并更新 schemaVersion。
- 迁移使用显式 SQL/声明和校验和；编号全仓唯一、严格递增，并标明属于 workspace 或 project 数据库及拥有模块。
- 迁移前创建可恢复备份；迁移失败不得留下半完成状态。
- 迁移测试至少覆盖空数据库、上一个发布版本和具有代表性数据的数据库。
- 破坏性迁移采用 expand → migrate → contract，不能直接删除仍被旧代码使用的结构。
- 生产环境禁止 schema push、自动同步或根据当前 TypeScript 模型重写历史迁移。

## 5. 文件与 Artifact 一致性

- 文件写入使用 staging、fsync、哈希/媒体/安全校验、同文件系统原子重命名，再提交数据库关联。
- 数据库记录包含内容哈希、大小、媒体类型和相对路径。
- 删除默认进入可恢复流程；数据库与文件删除必须能够对账。
- 支持发现缺失文件、孤立文件、哈希不符和外接磁盘路径变化。
- 用户提供的文件名不能直接作为可信目标路径。
- Renderer、Agent 和插件只能使用 ArtifactRef、ResourceRef、SourceLocator 或短期 FileGrant。
- 源文件和 Artifact 不原地覆盖；新内容创建新版本，物理 GC 必须经过引用检查和保留期。

## 6. 查询与 Repository

- Repository 以 Aggregate 和用例为边界，不暴露任意 SQL 查询器。
- 查询列表分页、稳定排序并限制上限。
- 避免 N+1；批量加载必须有数量和内存边界。
- SQL 参数化，禁止拼接用户输入。
- 持久化错误转换为稳定基础设施错误，不泄露 SQL 和绝对路径。
- 模块不能查询或修改其他上下文拥有的表；跨上下文使用公开 Query/API、投影或事件。

## 7. Outbox、耐久任务与跨介质一致性

- 领域事实、Audit 和 Outbox 在同一短事务提交。
- 网络、模型、媒体探测、外部任务和大文件复制不得占用数据库事务。
- 跨 workspace/project 数据库、数据库/文件或外部 Provider 使用 DurableOperation/Saga 和补偿。
- Worker 通过 Lease、到期时间和 fencing token 领取任务，过期 Worker 的更新必须被拒绝。
- 外部调用保存幂等键、Attempt 和 ExternalExecutionRef；状态未知先对账，不盲目重试。
- 高频进度先聚合/节流，数据库保存关键里程碑和最终摘要。
- Operation 声明 Workspace 或 Project Scope 并进入对应数据库；跨 Scope 使用父子 Operation/Saga，不建立跨库 Lease。
- OperationOutput 只包含技术校验后的 ArtifactRef；业务 Candidate/Adoption 由拥有上下文通过独立 Command 创建。

## 8. 备份与恢复

- 备份必须包含数据库版本、校验信息和关联 Artifact 清单。
- 恢复默认创建新副本或显式确认覆盖目标。
- 应用强制退出后能够处理未完成事务和遗留任务状态。
- 新版本无法安全降级时，旧版本应以只读方式打开或明确拒绝，不猜测写入。
- 备份目标必须位于项目目录外，并包含一致性数据库快照、Manifest、Artifact 清单和哈希。
- Staging、孤立文件、缺失文件、过期 Lease 和未决外部执行都有启动对账与诊断入口。
