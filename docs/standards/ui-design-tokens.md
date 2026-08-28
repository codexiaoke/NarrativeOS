# UI Design Tokens 规范

状态：Accepted

## 1. 目标

NarrativeOS 采用“夜航手稿”深色专业创作工作台风格。冷黑蓝中性色构成深夜剪辑室般的空间层级，低饱和米白承担长时间阅读，温暖石墨色区分用户输入，荧光黄绿只用于关键操作、当前选中和焦点；AI 活动使用航迹蓝，创作分支使用低频紫色。

Token 的唯一代码真源是 `@narrativeos/ui/tokens.css`。设计文档、原型和业务样式不得另外维护一套生产 Token。

## 2. 分层

### 2.1 Reference Tokens

`--nos-ref-*` 保存原始视觉值，例如 `--nos-ref-color-neutral-925` 和 `--nos-ref-color-lime-400`。

- 只在 Token 系统内部建立映射时使用；
- 业务页面和 React 组件禁止直接使用；
- 名称表达色相和色阶，不表达业务用途。

### 2.2 System Tokens

`--nos-sys-*` 表达语义角色，例如 `--nos-sys-color-text-primary`、`--nos-sys-color-surface-raised` 和 `--nos-sys-color-status-danger`。

- 是页面布局和通用组件的默认选择；
- 名称回答“这个值承担什么界面职责”；
- 未来主题变更只替换 System 到 Reference 的映射。

### 2.3 Foundation Tokens

`--nos-font-*`、`--nos-space-*`、`--nos-radius-*`、`--nos-shadow-*`、`--nos-duration-*`、`--nos-ease-*`、`--nos-control-*` 和 `--nos-z-*` 定义全局尺度。

业务组件应组合这些尺度，不应因为单个页面新增相邻的任意值。只有反复出现且跨组件稳定的尺度才能上升为 Token。

## 3. 命名格式

```text
--nos-{layer}-{category}-{role}-{state}
```

示例：

```css
color: var(--nos-sys-color-text-primary);
background: var(--nos-sys-color-action-primary);
border-color: var(--nos-sys-color-status-warning-border);
padding: var(--nos-space-3) var(--nos-space-4);
transition: background var(--nos-duration-fast) var(--nos-ease-standard);
```

要求：

- 使用英文小写 kebab-case，统一 `--nos-` 前缀；
- 颜色 System Token 必须带角色，不得使用 `dark-gray`、`green-1` 等视觉描述；
- 交互状态使用 `hover`、`pressed`、`selected`、`disabled` 等稳定后缀；
- 数值尺度遵循现有刻度，不用 `smallish`、`almost-large` 等主观命名。

## 4. 颜色使用

| 职责 | 应使用 | 说明 |
|---|---|---|
| 应用最底层 | `background-canvas` | 窗口和工作台背景 |
| 应用壳与导航 | `background-shell` | 标题栏、侧边栏 |
| 卡片与输入 | `surface-base` | 默认内容容器 |
| 浮层与强调卡片 | `surface-raised` / `surface-overlay` | 通过层级而非高饱和色分隔 |
| 主文字 | `text-primary` | 标题和重要内容 |
| 次文字 | `text-secondary` | 正文和辅助信息 |
| 弱化信息 | `text-muted` | 时间、元数据和次级标签 |
| 主操作/选中/焦点 | `action-primary` / `text-accent` / `border-focus` | 荧光黄绿，禁止大面积填充 |
| 用户消息 | `surface-user-message` | 温暖石墨色，只用于用户输入和直接引用 |
| AI 思考与工具活动 | `text-ai` / `surface-ai-soft` / `border-ai` | 航迹蓝，与主操作黄绿保持职责分离 |
| 候选与创作分支 | `creative-branch-*` / `text-creative` | 紫色，只用于平行候选、剧情分支等创作语义 |
| 成功、警告、错误、信息 | `status-*` | 必须同时有文字或图标语义 |

界面中黄绿高饱和面积应保持克制，原则上只出现在交互焦点、当前选择、主操作和小型品牌标记中。背景层级不得通过随意增加纯黑色实现；应按 `background-canvas`、`background-shell`、`surface-base`、`surface-raised`、`surface-overlay` 顺序表达空间。

禁止页面直接复制 `#d7ff64`、`#0b0e14` 等色值。仅允许在以下场景使用局部原始值：影像/视频内容、用户创作素材、平台或品牌官方色、需要表达真实颜色的业务数据。

## 5. 密度与形状

- 正文与界面标题默认使用以 `-apple-system`、`BlinkMacSystemFont`、`Segoe UI` 和中文系统字体组成的原生无衬线字体栈，不加载或指定独立 Web Font；
- 工作台标题以 `medium` 或 `semibold` 为主，只有品牌展示和确有必要的强强调才使用 `bold`；
- 桌面界面优先使用 `font-ui-title-lg`、`font-ui-title`、`font-ui-subtitle`、`font-ui-body`、`font-ui-label`、`font-ui-caption` 和 `font-ui-micro` 角色，不在业务样式中直接写字号或数值字重；
- Renderer 的未指定正文使用 `font-ui-body`，标题和 `strong` 的默认字重为 `medium`，具体组件只在确有层级差异时覆盖；
- 桌面工作台优先使用 4px 倍数的紧凑尺度；
- 常规操作控件高度为 `control-height-md`，工具栏密集操作可使用 `control-height-sm`；
- 卡片默认使用 `radius-lg`，按钮与输入使用 `radius-sm` 或 `radius-md`；
- 标签、状态胶囊和头像使用 `radius-full`；
- 阴影仅表达真实层级，常驻平面优先用边框区分。

## 6. 动效与可访问性

- hover 与小型状态变化使用 `duration-fast`；
- 面板进出和布局变化使用 `duration-normal` 或 `duration-slow`；
- 动效必须使用已定义的 easing，不在组件中创建随意曲线；
- `prefers-reduced-motion: reduce` 下全局动效时长 Token 自动变为 `0ms`；
- 键盘焦点使用 `--nos-shadow-focus`，不得仅依赖浏览器默认 outline；
- 状态色不能是唯一信息载体。

## 7. 导入与拥有权

Renderer 入口必须在应用样式之前导入 Token：

```ts
import '@narrativeos/ui/tokens.css';
import './styles.css';
```

- `packages/ui/src/tokens.css` 是代码真源；
- `packages/ui/src/dsh.css` 是 DSH 兼容变量到 NarrativeOS System Tokens 的映射层，不得在其中维护另一套原始颜色值；
- `packages/ui` 负责评审全局 Token 的新增、删除和语义变更；
- 业务专用布局值保留在对应 Feature，不上升为全局 Token；
- 删除或重命名已公开 Token 视为破坏性变更，需要迁移说明。

## 8. 主题边界

V1 只提供已确认的深色主题。当浅色主题成为明确产品需求时，只允许扩展 System Token 映射，不得让业务组件分支判断颜色主题。
