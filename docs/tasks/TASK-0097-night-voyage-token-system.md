# TASK-0097 夜航手稿 Token 系统

状态：Completed

## Goal

将 NarrativeOS 深色主题重构为“夜航手稿”视觉体系：使用有层级的冷黑蓝工作台、低饱和米白文字、温暖用户消息表面，以及克制的黄绿航标与蓝色 AI 状态；同时让 DSH Web UI 通过兼容映射复用 NarrativeOS 的唯一语义 Token 真源。

## Acceptance criteria

- [x] `@narrativeos/ui/tokens.css` 提供完整的夜航手稿参考色与语义角色，不依赖业务组件中的原始色值。
- [x] DSH 兼容主题从 NarrativeOS System Tokens 映射，不再由 DeepSeek 灰阶决定应用配色。
- [x] 窗口底层、侧栏、主工作区、输入框、菜单和用户消息形成可辨认的表面层级。
- [x] 黄绿只承担主操作、焦点和当前选择；AI 思考与工具活动使用独立蓝色语义。
- [x] 错误、警告、成功等状态保持文字或图标语义，不只依赖颜色。
- [x] 样式契约测试、类型检查、静态检查、全量测试与真实 Electron 视觉验证通过。

## Non-goals

- 不新增浅色主题或主题切换设置。
- 不改动会话、模型、Agent 或 Kernel 业务行为。
- 不在本任务中重排工作台布局或重做组件交互。

## Implementation notes

- `packages/ui/src/tokens.css` 继续作为生产 Token 的唯一代码真源。
- `packages/ui/src/dsh.css` 只承担 DSH 变量到 NarrativeOS 语义角色的兼容映射，不复制原始颜色值。
- 保留 Vendor CSS 以兼容现有组件字体、尺寸与未迁移变量；NarrativeOS 映射必须在其后覆盖颜色语义。

## Validation

- 本次修改文件的 Prettier 检查通过。
- `pnpm lint` 通过。
- `pnpm typecheck` 通过。
- `pnpm test` 通过：99 个测试文件、376 个测试。
- `pnpm package` 通过：macOS arm64 生产包构建完成。
- 核心文字与表面的对比度检查通过：正文 15.36:1、次级文字 8.65:1、弱化文字 4.60:1、操作黄绿 15.45:1、AI 蓝 7.61:1。
- 在真实 Electron 开发窗口中验证了会话恢复、输入框聚焦、模型与推理强度级联菜单的打开和关闭。
- 全仓 `pnpm check` 的格式阶段仅被用户已有、未跟踪的 `NarrativeOS_功能需求明细.md` 阻断；未修改该文件，并分别完成了本次文件格式检查及其余全量门禁。
