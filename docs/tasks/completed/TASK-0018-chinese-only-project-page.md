# TASK-0018 项目页统一中文文案

状态：Done

## 1. Goal

建立 NarrativeOS 页面默认仅使用简体中文的产品文案规范，并移除当前项目页中与中文标题重复的英文文案。

## 2. Source requirements

- RPD 章节或需求 ID：用户确认页面只保留中文；
- Accepted ADR：ADR-0001、ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0004、TASK-0017。

## 3. Context

当前项目页使用 `PROJECT WORKSPACE`、`CURRENT PROJECT`、`RECENT PROJECTS` 等英文小标题搭配中文标题，形成中英双语展示；隐藏的 Kernel 状态也仍使用英文。用户要求页面只保留中文。

## 4. In scope

- 在 Renderer 规范中明确默认产品语言为简体中文；
- 删除项目总览、空状态、检查器和新建项目对话框中的重复英文小标题；
- 将面向用户和辅助技术的系统状态文案改为中文；
- 调整因删除小标题产生的局部间距并增加回归测试。

## 5. Out of scope

- 国际化框架、语言切换和翻译资源系统；
- 修改代码标识符、协议操作名、品牌名、快捷键或用户输入内容；
- 重做项目页信息架构、配色和交互。

## 6. Architecture constraints

- 只修改展示文案和样式，不改变 Renderer、Preload、Main 与 Kernel 边界；
- 代码和标识符继续使用英文；
- 中文文案必须保留现有语义化结构和可访问名称。

## 7. Acceptance criteria

- [x] 项目页不再显示与中文标题重复的英文小标题；
- [x] loading、empty、creating、ready、error 状态和创建对话框均只使用中文产品文案；
- [x] 隐藏系统状态使用中文，辅助技术不再读出英文状态；
- [x] 前端规范明确中文优先规则及合理例外；
- [x] Renderer 测试、类型检查、静态检查和打包烟测通过；
- [x] 真实 Electron 项目页检查通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、`docs/standards/frontend.md`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Preload、Main、Kernel、数据库、跨进程契约和产品需求原文；
- 不允许引入的依赖或行为：国际化依赖、新 IPC、数据迁移或功能重构。

## 10. Validation

- 单元测试：Renderer 页面文案与关键状态测试；
- 契约/集成测试：None；
- 类型与静态检查：目标文件 Prettier、ESLint、Desktop typecheck；
- 构建或冒烟测试：`pnpm smoke`；
- 人工验收：真实 Electron 检查项目页和新建项目对话框。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务的文案、样式和规范 Commit。

## 12. Open questions

- None。V1 默认仅使用简体中文；国际化能力在有明确需求时另建 Task。

## 13. Completion evidence

- 修改摘要：在 Renderer 规范中确立 V1 页面默认仅使用简体中文；移除项目页、空状态、检查器和创建对话框的 7 处英文小标题；将 Kernel 辅助状态改为中文；删除无用 kicker 样式并收紧标题间距；
- 验收映射：Renderer 回归测试覆盖 ready、empty、dialog 和 error 状态，断言旧英文标题不存在且系统状态为中文；真实 `.app` 的辅助树与截图确认项目页和创建对话框均为中文；
- 执行的验证及结果：全部 tracked 文件 Prettier 检查通过；`pnpm lint`、`pnpm typecheck` 通过；`pnpm test` 通过（10 个测试文件、43 个测试）；`pnpm smoke` 通过并启动 Forge 打包后的 arm64 macOS `.app`；真实 Electron 项目页和新建项目弹窗检查通过；
- 未执行验证和原因：未直接运行完整 `pnpm check` 聚合命令，因为其 `prettier --check .` 会扫描用户未跟踪且不在任务授权范围的 `NarrativeOS_功能需求明细.md`；其所有等价门禁已在 tracked 文件范围分别通过；
- 已知限制：本任务不引入国际化框架；品牌名、系统菜单、快捷键、行业缩写和用户内容按规范可保留原文；
- Commit：`e633ebb`、`ffeff9a`。
