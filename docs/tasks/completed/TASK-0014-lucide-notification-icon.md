# TASK-0014 引入 Lucide 通知图标

状态：Done

## 1. Goal

引入统一的 React 图标库，并将顶部通知占位字符替换为正式铃铛图标。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与通知入口；
- Accepted ADR：ADR-0001、ADR-0002；
- 模块文档：`docs/standards/engineering-principles.md`、`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0013。

## 3. Context

顶部通知按钮当前使用 Unicode 字符 `◌` 作为占位图标，视觉语义不正确。用户已明确授权引入图标库。

依赖评估：`lucide-react` 1.33.0 使用 ISC 许可、无运行时依赖，官方支持按图标导入与 tree-shaking，适合当前 React Renderer。

## 4. In scope

- 为桌面应用添加 `lucide-react` 依赖；
- 使用 `Bell` 替换通知按钮中的 `◌`；
- 保留按钮的中文无障碍名称；
- 增加对应 Renderer 回归断言。

## 5. Out of scope

- 一次性替换全部现有占位图标；
- 建立通用 Icon 包装层；
- 修改通知业务行为。

## 6. Architecture constraints

- 图标库只作为 Renderer 展示依赖；
- 使用具名静态导入，不使用动态全量图标映射；
- 不修改跨进程边界和公共契约。

## 7. Acceptance criteria

- [x] 通知按钮显示 Lucide `Bell`，不再显示 `◌`；
- [x] 通知按钮仍可通过“通知”无障碍名称定位；
- [x] `lucide-react` 仅加入桌面应用运行时依赖；
- [x] 检查、构建与真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/package.json`、`apps/desktop/src/renderer/`、`pnpm-lock.yaml`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库、其他工作区包；
- 不允许引入的依赖或行为：第二个图标库、动态图标映射、通知业务逻辑。

## 10. Validation

- 单元测试：Renderer 布局测试；
- 契约/集成测试：None；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`；
- 人工验收：真实 Electron 窗口视觉检查。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务提交并由 pnpm 恢复锁文件。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：为桌面应用添加 `lucide-react` 1.33.0，使用具名静态导入的 16px `Bell` 替换通知按钮 Unicode 占位字符，并增加 SVG 与无占位文本断言；
- 验收映射：通知按钮渲染 Lucide SVG 且保持 `aria-label="通知"`；依赖仅出现在 `@narrativeos/desktop` 的运行时依赖和锁文件中；
- 执行的验证及结果：依赖供应链策略检查通过；`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；重启 Vite 开发进程后，真实 Electron 视觉验收通过，铃铛尺寸和描边正常；
- 未执行验证和原因：None；
- 已知限制：运行中的 Vite 首次优化新增 React 依赖时出现重复 React 实例错误，需要完整重启开发进程；冷启动、测试与生产打包均正常；其他占位图标尚未迁移；
- Commit：`3d4fa7b feat(desktop): add Lucide notification icon`。
