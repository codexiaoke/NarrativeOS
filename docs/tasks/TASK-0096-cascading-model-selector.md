# TASK-0096 分级模型选择器

状态：Completed

## Goal

将输入框内的模型选择重构为 Codex 风格的单入口分级菜单，降低模型与推理强度混排造成的选择负担。

## Acceptance criteria

- [x] 触发器只展示当前模型与推理强度。
- [x] 一级菜单展示“模型”和“推理强度”及当前值。
- [x] 鼠标经过、点击或键盘进入一级选项时，在空间允许的一侧展开二级菜单。
- [x] 模型与推理强度保持现有 Runtime 契约和切换行为。
- [x] 当前选项有勾选状态，Escape、方向键和焦点退出行为可用。
- [x] 定向测试、类型检查与真实 Electron 交互验证通过。

## Non-goals

- 不新增 Runtime 尚未支持的速度、高级参数或模型 Provider。
- 不修改模型凭据与持久化策略。

## Validation

- `pnpm exec eslint packages/dsh-webui/src/conversation/composer/DshInputBar.tsx apps/desktop/src/renderer/app.test.tsx`
- `pnpm --filter @narrativeos/dsh-webui typecheck`
- `pnpm --filter @narrativeos/desktop typecheck`
- `pnpm test`：99 个测试文件、374 项测试全部通过。
- 真实 Electron 验证：一级菜单、模型与推理强度二级菜单、选中勾选、选择后触发器同步更新均通过；验证后恢复为 DeepSeek V4 Flash / 深度思考。
