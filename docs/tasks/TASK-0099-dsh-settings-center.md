# TASK-0099 DSH 设置中心

状态：Completed

## Goal

以 DSH 官方两栏设置外壳替换当前单一 API Key 弹窗，为 NarrativeOS 提供面向 C 端用户的“通用、模型、Agent 与工具、关于”设置中心，并明确移除“数据与隐私”分区。

## Acceptance criteria

- [x] 设置中心采用固定尺寸的两栏布局，左侧导航、右侧独立滚动内容，支持遮罩、关闭按钮和 Escape 关闭。
- [x] 设置导航仅包含“通用、模型、Agent 与工具、关于”，不出现“数据与隐私”。
- [x] “通用”可持久化输入框发送快捷键；语言与深色外观只展示当前真实能力，不提供无效切换。
- [x] “模型”可读取 DeepSeek 配置状态，支持单向保存、连接测试和二次确认删除凭据，并可读写 Kernel 默认文本模型设置。
- [x] “Agent 与工具”展示 DSH 真实运行状态与当前会话实际可用命令，不提供未接入运行时的假开关。
- [x] “关于”展示 Kernel 与 DSH 的真实健康信息。
- [x] 未配置 DeepSeek 时发送消息会直接打开设置中心的“模型”分区。
- [x] 所有异步读取和写入均有加载、成功或失败反馈；密钥不会回显。
- [x] 回归测试、类型检查、静态检查和真实 Electron 验证通过。

## Non-goals

- 不实现“数据与隐私”页面。
- 不迁移 DSH Cordis 插件设置总线、插件安装器或 Agent Preset 编辑器。
- 不新增浅色主题、多语言切换或未经运行时支持的 Agent/工具开关。
- 不统一 DSH 会话模型与 Kernel 结构化生成模型的领域含义。

## Implementation notes

- 设置外壳保留 DSH 官方交互结构，但所有样式继续使用 NarrativeOS System Tokens。
- Renderer 只通过 Preload 白名单能力访问凭据、Kernel 健康状态和 DSH Runtime；凭据只允许单向写入和删除。
- 输入快捷键属于本地 UI 偏好，使用版本化、运行时校验后的本地存储；业务事实仍由 Kernel 管理。
- “默认生成模型”明确指 Kernel 结构化生成，不冒充当前 DSH 对话模型；当前对话模型仍在输入框中选择。

## Validation

- 本次修改文件 Prettier 检查通过。
- `pnpm lint` 通过。
- `pnpm typecheck` 通过。
- `pnpm test` 通过：100 个测试文件、383 项测试。
- `pnpm package` 通过，macOS arm64 Electron 应用完成生产打包。
- 真实 Electron 验证通过：四分区导航、凭据与默认模型页面、Agent 能力状态、Kernel 健康信息和 Escape 关闭均正常。
- 真实运行验证发现当前 DSH SDK 未开放 `session/commands/list`；已将该失败隔离为 Agent 页内的中文提示，不再阻断模型、凭据或关于页面。
