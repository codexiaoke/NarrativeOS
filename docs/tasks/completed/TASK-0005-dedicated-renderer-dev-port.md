# TASK-0005 配置 Renderer 专用开发端口

状态：Done

## 1. Goal

将 NarrativeOS Vite Renderer 开发服务器固定到专用端口，避免与其他项目的默认 Vite 端口冲突。

## 2. Source requirements

- RPD 章节或需求 ID：None；
- Accepted ADR：ADR-0002；
- 模块文档：`README.md`；
- 关联 Issue/Task：TASK-0001、TASK-0004。

## 3. Context

Vite 默认使用 5173，当本机其他项目占用该端口时会自动漂移到 5174 或更高端口，增加多项目并行开发时的冲突和排查成本。

## 4. In scope

- 配置 Renderer Vite 专用端口 `43123`；
- 启用 `strictPort`，冲突时立即失败；
- 文档化本地开发端口；
- 重启开发版 Electron 并验证实际监听端口。

## 5. Out of scope

- Main、Preload 和 Kernel 端口或协议变更；
- 动态端口发现；
- 修改生产打包资源加载方式。

## 6. Architecture constraints

- 端口只属于 Vite Renderer 开发服务器；
- 不新增环境变量或依赖；
- 生产 Electron 继续从打包文件加载 Renderer。

## 7. Acceptance criteria

- [x] `pnpm dev` 明确监听 `localhost:43123`；
- [x] 端口被占用时 Vite 不自动漂移；
- [x] Electron 仍能正常加载 Renderer 并连接 Kernel；
- [x] `pnpm check`、`pnpm package` 和 `pnpm smoke` 通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/vite.renderer.config.mts`、`README.md`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：运行时代码、契约、Kernel、数据库和 UI；
- 不允许引入的依赖或行为：新依赖、非 localhost 监听、自动端口漂移。

## 10. Validation

- 单元测试：现有测试；
- 契约/集成测试：None；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`、`pnpm smoke`；
- 人工验收：启动开发版 Electron，检查输出和端口监听。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None，服务仅监听 localhost；
- 回退方案：回退本任务提交，恢复 Vite 默认端口行为。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：将 Renderer Vite 开发服务器固定到 `localhost:43123`，并启用 `strictPort`；README 同步记录开发端口和冲突行为；
- 验收映射：开发启动输出明确显示 `http://localhost:43123/`，`lsof` 确认 Node 仅在本机 `43123` 监听；保持首个实例运行后再启动第二个实例，Vite 明确报错 `Port 43123 is already in use` 并以状态码 1 退出，未漂移端口；
- 执行的验证及结果：`pnpm check` 通过，包含 Prettier、ESLint、7 个工作区类型检查及 4 个测试文件/14 个测试；`pnpm package` 通过；`pnpm smoke` 通过；开发版 Electron 在新端口成功启动且 Kernel 达到 ready；
- 未执行验证和原因：None；
- 已知限制：`43123` 仍可能被外部进程占用，此时设计上会直接失败并要求释放端口，不做隐式漂移；
- Commit：`67a8fa8`。
