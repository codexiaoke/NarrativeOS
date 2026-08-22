# TASK-0001 搭建桌面端代码架构基础

状态：Done

## 1. Goal

建立一个可运行、可测试、可打包的 Electron 桌面端基础，使 Renderer 能通过受控 Preload 和 Main 查询独立 Production Kernel 的健康状态。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 第 9、18、19、21 章；
- Accepted ADR：ADR-0001、ADR-0002、ADR-0003；
- 模块文档：`docs/architecture/`；
- 关联 Issue/Task：None。

## 3. Context

仓库目前只有产品与工程规范。开始业务能力开发前，需要先建立安全进程边界、模块依赖方向、跨进程契约和统一质量门禁。

## 4. In scope

- pnpm workspace 与统一 TypeScript、ESLint、Prettier、Vitest 工具链；
- Electron Main、Preload、React Renderer 和独立 Kernel 进程；
- 版本化、运行时校验的 `system.getHealth` 纵向切片；
- Kernel Client、Query Bus、诊断日志和最小 UI 包；
- 单元测试、类型检查、Lint、构建、打包和 Electron 冒烟测试。

## 5. Out of scope

- 工作空间、项目、素材、资产和平台适配器等业务能力；
- SQLite、迁移、制品存储和备份恢复；
- DSH、插件系统、自动更新、签名和发布流水线；
- 完整视觉设计系统。

## 6. Architecture constraints

- Renderer 不得访问 Node.js、Electron、文件系统或数据库；
- Preload 只暴露按能力命名的最小 API；
- Main 只负责桌面生命周期、安全策略、IPC 编排和 Kernel 生命周期；
- Kernel 不依赖 Electron、React 或 Renderer；
- 跨包只通过包公开入口导入；
- 所有跨进程输入和输出均做运行时校验。

## 7. Acceptance criteria

- [x] Given 应用启动，When Renderer 请求系统健康状态，Then 请求经 Preload、Main 和 Kernel 返回 `ready`；
- [x] Given 非法协议消息，When 任一信任边界收到消息，Then 拒绝消息且不向 UI 泄露内部堆栈；
- [x] Given Kernel 未响应，When 超过超时时间，Then Client 返回稳定错误并清理挂起请求；
- [x] Electron 启用上下文隔离、沙箱并禁用 Renderer Node 集成；
- [x] 所有质量门禁与打包、冒烟测试通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：仓库根工程配置、`apps/`、`packages/`、`docs/architecture/`、本 Task 和相关 ADR；
- 允许新增的文件类型：TypeScript、TSX、CSS、HTML、JSON、YAML、Markdown 和工具配置。

## 9. Forbidden changes

- 不允许修改的区域：RPD 的产品范围；
- 不允许引入的依赖或行为：Renderer Node 集成、未校验的通用 IPC、数据库和业务功能占位实现。

## 10. Validation

- 单元测试：Contracts、Query Bus、Kernel Client、Renderer；
- 契约/集成测试：Kernel 消息往返和非法消息；
- 类型与静态检查：TypeScript、ESLint、Prettier；
- 构建或冒烟测试：Forge package 和无窗口 Kernel health smoke；
- 人工验收：启动桌面应用并观察 Kernel 状态。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：建立默认拒绝的窗口、导航、权限和 IPC 边界；
- 回退方案：回退本任务提交，不涉及用户数据迁移。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：建立 pnpm Monorepo、统一工具链、安全 Electron 桌面壳、独立 Utility Kernel、版本化 Zod 契约、Kernel Client、Query Bus、诊断日志、最小 UI 和测试；
- 验收映射：`system.getHealth` 覆盖完整 Renderer → Preload → Main → Kernel 路径；契约测试覆盖非法版本和字段；Client 测试覆盖超时、退出和非法响应；窗口配置与 ESLint 固化安全边界；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、12 个测试）；`pnpm package` 通过（macOS arm64）；`pnpm smoke` 通过；打包后 `.app` 无窗口 smoke 通过；`pnpm install --frozen-lockfile --offline`、`pnpm peers check` 和 `pnpm audit --prod` 通过；
- 未执行验证和原因：未执行 Windows/Linux 打包、代码签名、安装升级与可视化人工验收，它们超出基础架构任务和当前主机能力；
- 已知限制：Forge Vite 插件仍为实验状态且 Vite 8 构建会输出 Forge 内部 `inlineDynamicImports` 弃用警告；当前只配置 ZIP Maker；Kernel 自动重启和业务恢复语义留待后续任务；
- Commit：架构文档 `47dabc7`；基础实现 `644db14`。
