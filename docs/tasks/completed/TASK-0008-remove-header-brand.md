# TASK-0008 移除顶部品牌标识

状态：Done

## 1. Goal

完全移除顶部栏品牌文字与入口，让导航信息直接使用释放出的空间。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与创作体验；
- Accepted ADR：ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0007。

## 3. Context

TASK-0007 已将品牌区精简为“叙事”两字，用户进一步确认顶部栏不需要任何品牌标识。

## 4. In scope

- 删除顶部栏“叙事”文字及品牌链接；
- 删除对应样式与网格占位；
- 保持面包屑、搜索和操作区完整可用。

## 5. Out of scope

- 修改应用正式名称或包名；
- 调整其他页面中的 NarrativeOS 产品说明。

## 6. Architecture constraints

- 不改变 Renderer 数据边界和布局语义；
- 不引入新依赖。

## 7. Acceptance criteria

- [x] 顶部栏不显示 Logo 或品牌文字；
- [x] 顶部栏不存在无内容的品牌占位；
- [x] 面包屑、搜索框和操作区无裁切或错位；
- [x] Renderer 测试与真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库；
- 不允许引入的依赖或行为：新依赖、替代品牌图形。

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

- 修改摘要：删除顶部栏“叙事”品牌链接及全部对应样式，将三档顶部网格同步改为无品牌列结构；
- 验收映射：顶部栏不再渲染 `.wordmark`，常规与 1040px 布局均由三列承载面包屑、搜索和操作区，840px 布局由两列承载搜索和操作区；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；真实 Electron 开发版视觉验收通过，品牌内容与空占位均已移除，面包屑、搜索框和操作区无裁切；
- 未执行验证和原因：None；
- 已知限制：应用正式名称、窗口标题和内容区产品说明仍保留 NarrativeOS，本任务仅移除顶部栏品牌标识；
- Commit：`56db801 refactor(desktop): remove header branding`。
