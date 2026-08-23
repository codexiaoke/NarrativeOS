# TASK-0007 精简顶部品牌标识

状态：Done

## 1. Goal

移除顶部栏图形 Logo，并以 2 个中文字展示紧凑品牌名称，把空间留给工作台信息。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与创作体验；
- Accepted ADR：ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0004、TASK-0006。

## 3. Context

当前顶部栏同时展示 N 图形标识与完整英文名称，占用空间较多。用户希望去掉图形 Logo，并将可见名称控制在 2–4 个字。

## 4. In scope

- 删除顶部栏 N 图形标识；
- 将可见品牌名称改为“叙事”；
- 收紧顶部栏品牌列宽度；
- 保留完整的无障碍产品名称。

## 5. Out of scope

- 修改应用名称、包名或产品正式名称；
- 设计新的图形 Logo；
- 调整其他页面文案。

## 6. Architecture constraints

- 不改变 Renderer 数据边界和布局语义；
- 使用现有 Design Tokens，不引入新依赖。

## 7. Acceptance criteria

- [x] 顶部栏不再显示 N 图形 Logo；
- [x] 顶部栏可见品牌名称为 2 个字的“叙事”；
- [x] 品牌入口仍具有完整、明确的无障碍名称；
- [x] 顶部品牌列宽随内容收紧，且真实 Electron 窗口无裁切。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库；
- 不允许引入的依赖或行为：新依赖、新图形资产、隐藏无障碍名称。

## 10. Validation

- 单元测试：Renderer 组件测试；
- 契约/集成测试：None；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：受影响桌面包构建；
- 人工验收：真实 Electron 窗口视觉检查。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务提交。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：移除顶部栏 N 图形标识及其样式，将可见品牌名称改为“叙事”，并将默认与 1040px 响应式品牌列收紧至 64px；
- 验收映射：顶部栏只显示“叙事”两字，无图形 Logo；品牌链接继续使用 `NarrativeOS 项目总览` 作为无障碍名称；窄窗口不再隐藏短名称；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；停止占用固定端口的开发版后，`pnpm smoke` 通过；重新启动真实 Electron 开发版完成视觉验收，短名称、面包屑和搜索栏无裁切；
- 未执行验证和原因：None；
- 已知限制：“叙事”仅是界面短名称，应用正式名称、包名与无障碍产品名仍为 NarrativeOS；
- Commit：`5e613e8 refactor(desktop): simplify app wordmark`。
