# TASK-0002 制作 Narrative Workbench 静态 UI 原型

状态：Done

## 1. Goal

使用无依赖的 HTML 与 CSS 制作可在浏览器直接查看的 NarrativeOS 专业创作工作台视觉原型。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 的桌面工作台、剧本、分镜、素材与生成任务相关章节；
- Accepted ADR：ADR-0001；
- 模块文档：`docs/architecture/system-overview.md`；
- 关联 Issue/Task：TASK-0001。

## 3. Context

桌面端基础运行架构已经完成，需要先通过低成本静态原型确认 UI 视觉方向，再决定生产 UI 组件、布局与交互规范。

## 4. In scope

- 单页桌面工作台原型；
- 标题栏、侧边导航、故事板工作区、镜头卡、属性检查器和生成队列；
- 深色专业创作软件风格、品牌色、状态色和响应式降级；
- 浏览器视觉检查。

## 5. Out of scope

- React、JavaScript 和真实业务交互；
- UI 组件库、CSS 框架、图标包、字体和图片网络资源；
- 将原型接入 Electron Renderer；
- 最终设计系统和生产组件 API。

## 6. Architecture constraints

- 原型只能包含原生 HTML 与 CSS；
- 不修改 `apps/` 和 `packages/` 的生产代码；
- 不访问网络资源；
- 原型目录必须明确标识为非生产代码。

## 7. Acceptance criteria

- [x] 1440×900 视口完整展示工作台主要区域且无非预期页面级滚动；
- [x] 1024px 宽度下隐藏次要 Inspector，主工作区仍可用；
- [x] HTML 具备语义标签、可见焦点和基本可访问名称；
- [x] 页面不包含 script、外部 stylesheet、第三方依赖或远程资源；
- [x] 浏览器真实打开后无白屏、主要文本裁切和明显布局错位。

## 8. Allowed changes

- 允许修改的目录、包或契约：`prototypes/narrative-workbench/`、本 Task、README 的原型入口；
- 允许新增的文件类型：HTML、CSS、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：`apps/`、`packages/`、生产契约和工具链；
- 不允许引入的依赖或行为：JavaScript、npm 依赖、CDN、外部字体、图片和插件。

## 10. Validation

- 单元测试：None；
- 契约/集成测试：检查无 script、远程资源和外部依赖；
- 类型与静态检查：Prettier、HTML 解析；
- 构建或冒烟测试：本地静态服务器打开；
- 人工验收：1440×900 与 1024px 视觉检查。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None，全部为虚构示例内容且不联网；
- 回退方案：回退本任务提交。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增无依赖的 Narrative Workbench 静态原型，包含标题栏、项目导航、分镜卡、Inspector、生成队列和响应式布局，并在 README 中增加原型入口；
- 验收映射：1440×900 下完整展示且无页面级滚动；1024×768 下自动隐藏 Inspector，主区仍展示 3 列分镜卡；语义 DOM、焦点样式、可访问名称和无外部资源约束均已落实；
- 执行的验证及结果：HTMLParser 解析通过；静态扫描未发现 script、URL、`@import` 或外部资源；`pnpm check` 通过，共 4 个测试文件、12 个测试；浏览器在 1440×900 和 1024×768 两档实测无警告或错误；
- 未执行验证和原因：未测试真实交互和 Electron 集成，两者不在本静态视觉原型范围内；
- 已知限制：按钮与页签不可交互，影像区均为 CSS 示意图，尚未固化为最终设计系统或生产组件；
- Commit：`4bf5520`。
