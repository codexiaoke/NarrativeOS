# TASK-0017 实现 Workspace/Project 首个纵向切片

状态：Done

## 1. Goal

实现可在真实桌面应用中创建、持久化、重新列出并打开空白项目的首个 Workspace/Project 纵向切片，验证 `.nosproj`、双层 SQLite 和 Kernel 唯一写入口。

## 2. Source requirements

- RPD 章节或需求 ID：WS-001、PJ-001、PJ-004、HM-001，以及 `NarrativeOS_功能需求明细.md` 中 WS-G01、PJ-G01、PJ-G03；
- Accepted ADR：ADR-0001 至 ADR-0005；
- 模块文档：`docs/architecture/system-overview.md`、`domain-map.md`、`data-and-truth-model.md`、`process-model.md`、`dependency-rules.md`；
- 关联 Issue/Task：TASK-0001、TASK-0016。

## 3. Context

桌面壳、Preload、Main、Production Kernel 和健康检查已经可运行，但 UI 中的项目仍是静态占位，仓库尚无数据库、迁移、Workspace/Project 模块或项目文件布局。本切片只实现空白项目主链路，为后续 Artifact、Narrative 和 Production 切片提供真实项目边界。

## 4. In scope

- 在应用数据目录初始化一个默认本地 Workspace、`workspace.sqlite` 和受控 `projects/` 根目录；
- 在 Kernel 内建立 `workspace-project` 领域/Application/Port/Infrastructure 模块；
- 使用 `better-sqlite3`、Kysely 和显式不可变迁移建立 Workspace 与 Project 最小 Schema；
- 通过类型化 Command/Query 实现空白项目创建、项目列表和按 ID 打开；
- 创建 `<project-id>.nosproj`、`manifest.json`、`project.sqlite`、`artifacts/objects/sha256/`、`artifacts/staging/` 和 `indexes/`；
- 项目创建使用幂等键、受控相对路径和可恢复创建状态，不向 Renderer 暴露绝对路径；
- 更新 Main、Preload 和 Renderer，使用户可创建项目、查看项目列表并打开项目总览；
- 添加领域、迁移、Repository、契约、Kernel、Preload/Main 和 Renderer 测试，以及必要文档。

## 5. Out of scope

- 多 Workspace 创建、切换、成员、许可证和权限管理；
- 从小说、剧本、模板、备份或已有项目创建；
- PJ-002/PJ-003 的完整配置向导与模型/工作流锁版；
- 项目复制、归档、删除、导入、导出、备份、跨项目引用和完整健康检查；
- Artifact 文件导入、预览、GC 和内容业务模型；
- Agent、DSH、ComfyUI、Provider 和耐久外部任务；
- 修改或提交用户未跟踪的功能需求明细原文。

## 6. Architecture constraints

- Renderer 不接收 Workspace/Project 绝对路径，不访问 Node、Electron、SQLite 或文件系统；
- Main 只解析 Electron `userData` 根并监督/路由，不实现项目领域规则；
- Kernel 是 Workspace/Project 数据库和项目目录的唯一创建/写入者；
- `workspace-project` Domain 不依赖 Electron、SQLite、Kysely、React 或 Zod；
- 跨进程请求/响应使用 `@narrativeos/contracts` 的运行时 Schema 和稳定错误码；
- 目录名由稳定 ProjectId 生成，不使用用户输入名称拼接路径；
- 数据库事务不包裹长文件操作；创建失败不能出现可列出的半成品项目；
- 不建立通用 BaseEntity、通用 CRUD、通用 SQL 或任意文件 IPC。

## 7. Acceptance criteria

- [x] Given 首次启动，When Kernel 初始化，Then 创建默认 Workspace、`workspace.sqlite` 和 `projects/`，重复启动不产生重复 Workspace；
- [x] Given 合法项目名称和幂等键，When 用户创建空白项目，Then Kernel 创建完整 `.nosproj` 结构、项目数据库和 Active 注册记录；
- [x] Given 同一幂等键和相同意图重试，When 创建请求重复到达，Then 返回同一 Project；参数冲突返回稳定 Conflict；
- [x] Given 输入非法、目录不可写或初始化中断，When 创建失败，Then 不在项目列表暴露半成品，并保留可诊断/恢复状态；
- [x] Given 应用刷新或重启，When 查询项目列表并打开项目，Then 返回持久化项目摘要且 Renderer 不接收绝对路径；
- [x] Given 伪造 ProjectId、协议消息或路径输入，When 到达边界，Then 被运行时校验或可信根检查拒绝；
- [x] UI 具有 loading、empty、creating、ready 和 error/retry 状态，项目名称与当前项目状态取代静态占位；
- [x] 定向测试、全仓质量门禁、Forge 打包、Kernel smoke 和真实 Electron 主链路通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/kernel/`、`apps/desktop/`、`packages/contracts/`、`packages/kernel-client/`、`packages/command-bus/`、相关根工程/打包配置、`docs/`、lockfile；
- 允许新增的文件类型：TypeScript、TSX、CSS、SQL、JSON、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：产品需求原文、Agent/Execution/Narrative/Production/Library 业务模块；
- 不允许引入的依赖或行为：ORM Schema 自动同步、通用 IPC、Renderer 文件路径、第二数据库写进程、网络服务、云同步、任意脚本执行。

## 10. Validation

- 单元测试：Project/Workspace 值对象和创建规则、幂等与错误映射；
- 契约/集成测试：IPC Schema、Kernel Command/Query、真实临时 SQLite、迁移、项目目录创建与重启恢复；
- 类型与静态检查：`pnpm check` 及目标 docs Prettier 检查；
- 构建或冒烟测试：`pnpm package`、`pnpm smoke`、打包后 `.app` smoke；
- 人工验收：真实 Electron 中创建项目、关闭重开并重新打开项目。

## 11. Data, security and migration

- 数据变更：新增首版 Workspace/Project SQLite Schema 和全仓唯一迁移；数据库尚无已发布用户版本，不修改历史迁移；
- 权限/隐私影响：Main 解析应用数据根，Kernel 校验真实路径和允许根；IPC、错误和日志不返回绝对路径；
- 回退方案：实现提交可回退；已创建的 `.nosproj` 保持自包含，旧代码不写入未知 Schema，测试数据使用隔离临时目录。

## 12. Open questions

- None。首切片使用一个自动引导的默认本地 Workspace；多 Workspace UI 和许可证约束另建 Task。

## 13. Completion evidence

- 修改摘要：新增 `project.create/list/open` 运行时契约、Command/Query Bus、Kernel Workspace/Project 模块、双层 SQLite 显式迁移、`.nosproj` 原子创建与恢复、受控路径和符号链接防护；Main/Preload 仅暴露固定白名单能力，Renderer 提供项目创建、列表、打开及完整状态 UI；Forge 打包原生 SQLite 绑定并提供真实 `.app` smoke；
- 验收映射：契约与 Kernel 测试证明运行时校验、稳定错误和唯一写入口；Workspace/Project 集成测试证明默认 Workspace、幂等创建、失败隐藏/恢复、重启持久化、受控相对路径和符号链接拒绝；Preload/Main/Renderer 测试证明绝对路径不出 Kernel、固定 IPC 与 UI 状态；真实 Electron 验证项目 `架构验收` 创建、退出重开和打开；
- 执行的验证及结果：Tracked 文件 Prettier 检查通过；`pnpm lint`、`pnpm typecheck` 通过；`pnpm test` 通过（10 个测试文件、43 个测试）；`pnpm smoke` 通过，Forge 打包后的 arm64 macOS `.app` 启动 Kernel protocol v2、创建并列出 1 个隔离项目后正常退出；原生绑定位于 `app.asar.unpacked`；真实桌面应用创建并重启加载项目通过；重复启动进程数保持 `1 -> 1`；Terra 只读终审未发现 Blocking/High；
- 未通过验证和原因：完整 `pnpm check` 的 `prettier --check .` 会扫描用户未跟踪且不在任务授权范围的 `NarrativeOS_功能需求明细.md`；未修改该原文。其余等价门禁已在全部 tracked 文件范围分别通过；
- 未执行验证和原因：None；
- 已知限制：首切片仅支持一个自动引导的本地 Workspace 和空白项目；多 Workspace、完整项目向导、导入导出、备份及业务内容模块继续按独立 Task 实现；
- Commit：`dcfef89`、`49dacfe`、`619c009`、`d4e3fb9`、`6f4aca4`、`b7b835f`、`fdab88a`、`85a141e`、`0e6f2dc`、`d05a7fe`、`1dc5e1a`、`a34ac53`。
