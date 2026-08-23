# TASK-0020 实现 Artifact 平台首个纵向切片

状态：Done

## 1. Goal

实现可在真实桌面应用中选择本地文件、通过短期 FileGrant 安全接纳到当前项目内容寻址存储、持久化列出技术元数据，并支持可恢复移除与恢复的 Artifact 最小闭环。

## 2. Source requirements

- RPD 章节或需求 ID：AS-004、AS-005、AS-011、NFR-R-001，以及功能明细 AS-G04、AS-G07；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0009；
- 模块文档：`docs/architecture/data-and-truth-model.md`、`docs/architecture/process-model.md`、`docs/standards/database.md`、`docs/standards/electron-security.md`、`docs/standards/ipc-contracts.md`；
- 关联 Issue/Task：TASK-0016、TASK-0017、TASK-0019。

## 3. Context

项目包已经预建 `artifacts/objects/sha256/` 与 `artifacts/staging/`，迁移备份也会清点已有 Artifact 文件，但当前没有 FileGrant、ArtifactRecord、文件接纳命令或 UI。Renderer 不能获得绝对路径，Artifact 平台只拥有文件完整性、位置和技术状态，不能提前创建 Production 的 Asset、Candidate 或 Adoption。

## 4. In scope

- Main 使用系统文件选择器签发短期、绑定调用页面的单文件 FileGrant；Renderer 只接收 grant ID、显示名、大小和失效时间；
- Main 将有效 Grant 解析为只在 Main→Kernel 内部协议出现的可信文件描述，外部 IPC 和公开 DTO 不包含绝对路径；
- Kernel 校验项目、Grant、普通文件类型、大小、时间戳、媒体签名和允许的媒体类型；
- 使用项目内 Staging、流式 SHA-256、文件刷新、同文件系统原子重命名，将内容写入 `artifacts/objects/sha256/<prefix>/<hash>`；
- Project DB 新增 ArtifactRecord、导入操作/来源、Audit 和 Outbox 记录；同内容在项目 Store 内去重，同幂等键重试返回同一结果；
- 项目启动和访问时对未完成导入执行有限对账：已完成 Staging 可继续接纳，损坏或不完整 Staging 标记失败并安全清理；
- 提供 Artifact 列表、技术元数据预览、移入回收区和恢复命令；本切片不执行物理 GC；
- Renderer 提供当前项目的最小“素材”页面，支持选择/导入、活动/已移除列表、元数据查看、移除和恢复；
- 同步契约、迁移、Kernel、IPC、Preload、Renderer 测试和 Artifact 模块文档。

## 5. Out of scope

- Production Asset/AssetVersion/AssetCandidate/Adoption、标签、评分、视觉语义和使用关系；
- 图片缩略图、视频播放、波形、代理媒体、OCR、FTS、向量或感知哈希；
- 批量导入、拖拽、剪贴板、外部链接、相机扫描和跨项目/共享 Store；
- 通用 Durable Operation Runtime、后台进度订阅、取消、配额和物理 GC；
- 原著解析、Story Bible、ComfyUI、Provider、Agent、Rights 或云上传；
- 修改或提交用户未跟踪的功能需求明细原文。

## 6. Architecture constraints

- Renderer 不接收绝对路径、任意文件句柄、数据库行或通用 IPC；Preload 仅暴露具名 Artifact 能力；
- Main 只负责系统文件选择、短期 Grant 生命周期和受控路由，不判断 Artifact 业务状态；
- Kernel 是 Project DB 和项目 Artifact Store 的唯一正式写入者；
- Artifact 平台只拥有二进制完整性、受控位置、导入来源和回收状态，不创建业务 Asset；
- ArtifactRef 至少包含 `artifactId`、`storeId`、SHA-256、字节大小和媒体类型，不包含路径；
- 用户文件名只作为经过规范化的显示元数据，不参与目标路径；符号链接、目录、特殊文件和过期/伪造 Grant 必须拒绝；
- 文件先接纳、后用短数据库事务建立引用；失败不能产生指向缺失对象的 Active 记录；
- 移除只写 tombstone，恢复只改变显式状态；物理文件由未来引用检查和保留期 GC 处理。

## 7. Acceptance criteria

- [x] Given 用户在活动项目选择受支持普通文件，When 完成导入，Then 文件按 SHA-256 原子接纳、DB 返回无路径 Artifact DTO，刷新和重启后仍可列出；
- [x] Given 同一文件或同一幂等键重复导入，When 请求重试，Then 同内容只保存一份对象，同键返回同一导入结果且不重复 Audit/Outbox；
- [x] Given 过期/伪造 Grant、符号链接、目录、导入中被替换的文件、过大或媒体签名不符，When 到达可信边界，Then 返回稳定安全错误且不创建正式引用；
- [x] Given Staging 写入后进程中断，When 项目再次准备或同请求重试，Then 完整 Staging 可对账接纳，不完整文件被标记失败并安全清理；
- [x] Given Active Artifact，When 用户移除，Then 列表将其显示在已移除区域且对象文件仍存在；When 用户恢复，Then Artifact 回到活动列表；
- [x] Artifact 列表有界且稳定排序，UI 覆盖 loading、empty、importing、ready、error 和 trashed 状态；
- [x] 契约、领域/基础设施、真实 SQLite/文件系统、Main/Preload 和 Renderer 测试通过；全仓 lint、typecheck、test 与打包 smoke 通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/contracts/`、`packages/kernel-client/`、`apps/kernel/`、`apps/desktop/`、`docs/modules/`、相关测试、根 lockfile 和本 Task；
- 允许新增的文件类型：TypeScript、TSX、CSS、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：产品需求原文、其他未进入切片的业务上下文；
- 不允许引入的依赖或行为：Renderer Node/File API、通用文件 IPC、外部网络、Shell、Schema 自动同步、任意媒体解析插件、物理删除 Artifact、用 Artifact 代替 Asset。

## 10. Validation

- 单元测试：Artifact DTO/状态规则、媒体签名、文件名和大小边界；
- 契约/集成测试：公开/内部协议、真实 SQLite、内容寻址导入、去重、幂等、重启、对账、移除/恢复、路径和符号链接攻击；
- 类型与静态检查：目标文件 Prettier、`pnpm lint`、`pnpm typecheck`；
- 构建或冒烟测试：`pnpm test`、`pnpm package`、`pnpm smoke`；
- 人工验收：真实 Electron 选择小型受支持文件，导入后切换项目/重启并核对活动与已移除列表。

## 11. Data, security and migration

- 数据变更：Project DB 新增不可变 `0004_project_artifact_store` 迁移；现有项目迁移前继续使用项目外一致性备份，旧项目获得空 Artifact 表；
- 权限/隐私影响：Main 持有短期绝对路径并绑定 WebContents；Kernel 仅在受信内部请求中接收且不持久化、不记录；Renderer、日志和公开 DTO 不包含绝对路径或文件内容；
- 回退方案：实现 Commit 可回退；已迁移项目由新代码继续读取，旧代码不得写入未知 Schema；Artifact 对象按内容哈希保留，逻辑移除可恢复且本切片不物理清理。

## 12. Open questions

None。首切片接受一组显式白名单媒体类型并提供元数据预览；真实缩略图/播放、批量导入和通用耐久任务分别在后续 Task 扩展。

## 13. Completion evidence

- 修改摘要：新增公开/内部 Artifact 契约、短期页面绑定 FileGrant、Project DB `0004_project_artifact_store`、内容寻址对象存储、导入对账、逻辑移除/恢复以及桌面素材工作区；同步迁移备份清单、模块文档和打包冒烟。
- 验收映射：真实 SQLite/文件系统集成测试覆盖流式导入、超过 1 MiB 分块、完整 UTF-8 校验、哈希去重、幂等、非法输入、Staging 对账、迁移备份和 tombstone；Main/Preload/Renderer 测试覆盖路径隔离、页面绑定 Grant、固定能力与 UI 状态。
- 执行的验证及结果：目标文件 Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（12 个测试文件、60 项测试）；`pnpm smoke` 通过（arm64 macOS 打包、Kernel 启动、项目创建、Artifact 导入与重新列出，`artifactCount: 1`）。
- 人工验收：真实 Electron 文件选择器完成 TXT 导入，核对媒体类型、大小和 SHA-256，验证移入“已移除”与恢复；再次重启应用后软删除记录及技术元数据仍可列出。
- 未执行验证和原因：无；`pnpm smoke` 已包含生产打包流程。
- 已知限制：遵循本 Task 的 Out of scope，暂不提供缩略图/播放、批量导入、业务 Asset/Adoption、后台进度、物理 GC 或跨项目 Store。
- Commit：`8cd9d94`（Task Spec）、`4205d0c`（实现）。
