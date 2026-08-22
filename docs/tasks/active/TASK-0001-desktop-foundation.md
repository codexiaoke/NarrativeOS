# TASK-0001 搭建桌面端代码架构基础

状态：In Progress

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

- [ ] Given 应用启动，When Renderer 请求系统健康状态，Then 请求经 Preload、Main 和 Kernel 返回 `ready`；
- [ ] Given 非法协议消息，When 任一信任边界收到消息，Then 拒绝消息且不向 UI 泄露内部堆栈；
- [ ] Given Kernel 未响应，When 超过超时时间，Then Client 返回稳定错误并清理挂起请求；
- [ ] Electron 启用上下文隔离、沙箱并禁用 Renderer Node 集成；
- [ ] 所有质量门禁与打包、冒烟测试通过。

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

- 修改摘要：待完成；
- 验收映射：待完成；
- 执行的验证及结果：待完成；
- 未执行验证和原因：待完成；
- 已知限制：待完成；
- Commit：待完成。
