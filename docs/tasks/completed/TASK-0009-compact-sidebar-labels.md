# TASK-0009 精简侧栏导航文案

状态：Done

## 1. Goal

将左侧主导航的可见文案统一压缩为 2 个字，并继续收紧侧栏宽度。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与创作体验；
- Accepted ADR：ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0006、TASK-0008。

## 3. Context

用户指出需要保持 2–4 个字的是左侧菜单区域，而不是顶部品牌区。当前部分导航名称达到 5–6 个字，且侧栏仍可进一步收紧。

## 4. In scope

- 将七个主导航可见名称精简为 2 个字；
- 将项目切换器的辅助文案精简至 2–3 个字；
- 保留完整的无障碍导航名称；
- 根据短文案收紧默认与中等窗口侧栏宽度；
- 在真实 Electron 窗口检查可读性与裁切。

## 5. Out of scope

- 修改工作区卡片、标题或面包屑文案；
- 增加侧栏折叠或拖拽能力；
- 修改导航行为和路由。

## 6. Architecture constraints

- 不改变 Renderer 数据边界和导航语义；
- 使用现有 Design Tokens，不引入新依赖。

## 7. Acceptance criteria

- [x] 七个主导航的可见名称均为 2–4 个字；
- [x] 导航按钮保留完整、明确的无障碍名称；
- [x] 默认侧栏宽度不超过 144px；
- [x] 导航选中态、文字和项目切换器在真实 Electron 窗口无裁切。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库；
- 不允许引入的依赖或行为：新依赖、隐藏核心导航、改变导航目标。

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

- 修改摘要：将七个主导航可见名称统一精简为“项目、剧本、分镜、设定、素材、生成、版本”，项目切换器精简为“未命名、本地”，并将默认侧栏由 176px 收紧至 144px；
- 验收映射：所有可见导航名称均为 2 个字；按钮通过 `aria-label` 保留完整名称；1040px 以下侧栏为 136px；真实窗口中的选中态、项目切换器和导航内容完整可见；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；最终修改后 `pnpm package` 通过；真实 Electron 开发版视觉验收通过，短文案、项目切换器与选中态均无非预期裁切；
- 未执行验证和原因：None；
- 已知限制：短名称仅用于左侧导航显示，工作区标题和完整无障碍名称保持原语义；
- Commit：`12353f2 refactor(desktop): compact sidebar labels`。
