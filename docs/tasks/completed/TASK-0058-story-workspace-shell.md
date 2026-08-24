# TASK-0058 故事工作台基础布局与图谱视图

状态：Done

## 1. Goal

把当前纵向堆叠 Story Bible、剧情、剧本和制作面板的旧 Narrative 页面，收敛为项目内独立的“故事工作台”第一版：以故事阶段为主导航，以编辑、图谱、时间线和剧情板为可切换视图，并直接投影现有 Story Graph 与 PlotPlan 数据。

## 2. Source requirements

- 用户确认的主流程：项目 → 故事 → 剧情 → 剧本 → 导演/分镜；
- 用户确认人物、世界、关系和规则属于故事内部，不作为项目级“设定”工作台；
- Accepted ADR：ADR-0006、ADR-0010、ADR-0011、ADR-0012、ADR-0013；
- 模块文档：`narrative-foundation.md`；
- 关联任务：TASK-0031、TASK-0032、TASK-0033、TASK-0056。

## 3. Context

现有侧栏虽已有“故事”入口，但页面仍是多个研发期面板的长列表，且项目侧栏重复提供“设定”。用户需要的是一个持续停留在当前项目上下文中的创作工作台：故事核心、人物与世界、故事线、剧情结构、场景规划属于同一个工作台；知识图谱是同一批正式故事数据的另一种视图，而不是第二套数据。

### 3.1 上游设计就绪检查

- [x] 故事阶段按职责拆分，不把人物、世界、剧情和视觉混入单一枚举；
- [x] Narrative 继续拥有 StoryDesign、Story Graph、Cognition 与 PlotPlan，Renderer 只投影并持有局部选中状态；
- [x] 稳定实体、事件、断言、Baseline、Ontology Release 与 PlotPlan Version 沿用既有实现；
- [x] Source / Target Canon 不改变，第一版只读取当前 Target Story Baseline；
- [x] 无 Schema、Migration 或公共 Contract 变化，旧数据不迁移；
- [x] AI 区只展示未接入状态，不生成、采用或写入 Story Bible；
- [x] 适用 ADR 已覆盖本任务，不新增核心概念，无需新增 ADR。

## 4. In scope

- 新增沉浸式故事工作台，包含上下文工具栏、五阶段导航、左侧内容导航、中央画布、右侧创作辅助区和状态栏；
- 提供“编辑 / 图谱 / 时间线 / 剧情板”视图切换，所有视图都明确属于同一 Story Baseline；
- 通过现有 Preload Query 读取 Narrative Overview、WorldStateSnapshot 和 PlotPlanSnapshot；
- 图谱视图展示真实 Story Entity、Event 与 Relation Assertion；无数据时显示完整空状态，不伪造节点；
- 剧情结构和场景规划投影当前 PlotPlan 的真实主题、故事线、场景与节拍；
- 未初始化 Narrative 时保留完整工作台骨架，并提供现有初始化命令的紧凑入口；
- 移除项目侧栏重复的“设定”一级入口；故事页隐藏通用项目工具栏、检查器和生成队列；
- 添加 Renderer 行为测试和必要文档记录。

## 5. Out of scope

- Story Entity、Event、Assertion、PlotPlan 的新增、编辑、拖拽和批量写入交互；
- Agent Host、模型 Provider、流式生成、Prompt/Context Compiler 或候选采用；
- 自动布局引擎、图数据库、图谱持久化副本或新增前端依赖；
- Source Canon 解析、改编对照、Cognition 编辑和历史版本差异；
- 剧本、导演、分镜工作台的后续视觉重做；
- IPC、Kernel、Contracts、SQLite migration 或领域模型变更。

## 6. Architecture constraints

- Renderer 只能调用 `window.narrativeOS` 的具名能力，不访问 Node、SQLite、文件系统或内部包路径；
- 图谱是当前 StoryBaseline 的只读可视化，不建立独立 current、节点真源或前端持久化；
- 普通顺序信息不伪造成关系；只有现有 Relation Assertion 才显示为图谱连线；
- 初始化以外不提供伪写入按钮；未接入能力必须明确显示不可用；
- 不暴露稳定 ID、哈希、绝对路径或内部错误详情给普通用户；
- 复用现有设计 Token，不引入新的 UI/图形依赖。

## 7. Acceptance criteria

- [x] 点击项目内“故事”直接进入沉浸式故事工作台，不再显示通用项目工具栏、检查器或生成队列；
- [x] 项目侧栏不再重复显示“设定”，人物与世界可在故事工作台阶段导航中进入；
- [x] 故事工作台提供故事核心、人物与世界、故事线、剧情结构、场景规划五阶段，以及编辑、图谱、时间线、剧情板四种视图；
- [x] 已初始化项目展示真实标题、梗概、Baseline 版本、Story Entity/Event/Relation 与 PlotPlan 投影；
- [x] 图谱只展示 Query 返回的真实节点和关系；无故事数据时有清晰空状态；
- [x] 未初始化项目仍展示完整布局，可通过现有命令初始化原创或改编故事；
- [x] 加载失败可重试，项目切换不残留上一项目的局部状态，原始错误详情不泄露；
- [x] Renderer 定向测试、格式、类型检查、lint 和桌面构建通过。

## 8. Allowed changes

- 允许修改：`apps/desktop/src/renderer`、本 Task Spec；
- 允许新增：故事工作台 React/CSS/测试文件。

## 9. Forbidden changes

- 不允许修改 Kernel、Preload、Contracts、SQLite migration、Story Graph 正式事实或旧 Release；
- 不允许引入编辑器、图谱、路由、状态管理或其他 npm 依赖；
- 不允许删除旧 Narrative 面板代码、伪造 AI 输出或示例故事节点；
- 不允许提交 `.codegraph/`、`NarrativeOS_功能需求明细.md` 或生成缓存。

## 10. Validation

- 单元测试：初始化空态、真实图谱投影、阶段/视图切换、失败/重试；
- 类型与静态检查：受影响文件 Prettier、全仓 `pnpm typecheck` 与 `pnpm lint`；
- 构建：桌面端 package/build；
- 人工验收：开发态打开真实项目，检查沉浸布局、空图谱和响应式降级。

## 11. Data, security and migration

- 数据变更：None；初始化操作复用既有 Narrative Command；
- 权限/隐私影响：None；仅展示 Kernel 已返回的项目数据，不记录原始私密内容；
- 回退方案：恢复旧 `NarrativeWorkspace` 路由和侧栏项即可，无数据迁移。

## 12. Open questions

编辑模型、图谱拖拽语义、Agent 候选采用和故事到剧情的生成闭环，等待用户验收第一版布局后分别立 Task，不在本切片预判。

## 13. Completion evidence

- 修改摘要：新增沉浸式故事工作台，完成五阶段导航、编辑/图谱/时间线/剧情板视图、阶段内容导航、真实 Story Graph/PlotPlan 投影、初始化入口、AI 未接入边界、诊断/上下文/版本辅助区和状态栏；项目侧栏移除重复“设定”，故事页隐藏通用项目工具栏、检查器与生成队列；
- 兼容处理：旧 `NarrativeWorkspace` 与既有写入面板未删除，现有回归测试改为直接验证旧组件；新用户入口只组合既有具名 Query 与初始化 Command，没有 IPC、Contract、数据库或领域事实变化；
- 验收映射：组件测试覆盖真实实体、事件和关系图谱、阶段/视图切换、未初始化完整外壳与初始化命令、失败重试和内部路径不泄露；App 测试覆盖导航移除“设定”和故事沉浸模式；真实 Electron 窗口检查五阶段、三栏、空图谱、右侧辅助区、状态栏和无溢出；
- 执行的验证及结果：受影响文件 Prettier 通过；Renderer 定向测试 2 files / 19 tests 通过；全仓 `pnpm typecheck` 通过；`pnpm lint` 无 warning/error；`pnpm --filter @narrativeos/desktop package` 通过；`git diff --check` 通过；
- 未执行验证和原因：未运行全仓完整测试与 packaged smoke；本切片未改 Kernel、Preload、Contract、Migration 或打包配置，已运行受影响 Renderer 测试、生产打包和真实开发态窗口验收；
- 已知限制：第一版除 Narrative 初始化外为只读投影；实体/事件/剧情编辑、图谱拖拽、Agent/Provider、候选采用、版本差异和基线锁定操作尚未接入；图谱当前采用轻量确定性布局，最多展示前 18 个节点，后续在交互模型确认后再引入缩放、聚类和大图布局；
- Commit：`e2af2ff`、`7a27856`。
