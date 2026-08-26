# TASK-0086 普通用户自然语言故事入口

状态：Completed

## 1. Goal

把尚未初始化的故事入口改为普通创作者可直接使用的 AI-first 流程：用户只输入一段自然语言想法，系统自动建立内部故事起点、启动作品设定 Agent，并进入可讨论、可调研、可选择方向的作品设定工作区。

## 2. Source requirements

- 用户需求：普通用户不需要理解 JSON、本体、知识图谱、ID、正典、基线或 Prompt 技术；系统应从自然语言理解意图并自动使用既有结构与 Agent 能力；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019、ADR-0020；
- 架构：`generative-iteration-and-review.md`、`process-model.md`；
- 模块：`narrative-foundation.md`；
- 关联任务：TASK-0069、TASK-0070、TASK-0073～TASK-0075、TASK-0079、TASK-0085。

## 3. Context

当前尚未初始化的故事页面要求用户先选择原创/改编、填写工作标题和一句话故事，再点击“建立故事基线”。这些字段和术语暴露了内部领域结构，而且初始化完成后不会自动启动已经实现的 Creative Setting Agent。普通用户因此需要先理解产品模型、再重复向右侧 AI 发消息，现有自动调研、创作决策和结构化候选能力没有形成自然的首次创作路径。

### 3.1 上游设计就绪检查

- [x] 本任务不新增混合枚举或核心领域概念，只重组现有初始化与 Agent 能力；
- [x] Narrative 继续拥有故事基线，Creative Brief Agent 只拥有 Run/Candidate，正式采用仍走原有 Command；
- [x] 既有 Project、Canon、Baseline、Run、Candidate 与 Vocabulary 身份和版本语义不变；
- [x] 原创/改编边界不改变；首个简化入口仅默认原创，改编导入保留给独立导入流程；
- [x] 不变更 Schema、migration 或公共 Contract；失败后可基于当前正式状态安全重试；
- [x] Prompt、Agent、自动调研和下游采用继续使用既有锁定上下文与显式确认边界；
- [x] 现有 Accepted ADR 足以约束本次交互编排，无需新增 ADR。

## 4. In scope

- 用单一自然语言输入替换故事初始化页的模式、标题和 Logline 表单；
- 以确定性、非语义承诺的临时工作标题调用既有 `narrative.initialize`，原始输入完整保存为初始创作描述；
- 初始化成功后自动调用既有 Creative Brief Agent，并导航到作品设定工作区；
- 明确展示 AI 正在分析、自动调研会后台进行、高影响方向会给出选择；
- 初始化成功但 Agent 启动失败时保留正式初始化结果和原始输入，进入作品设定并提供可理解的继续/重试路径；
- 隐藏首次路径中的内部术语，并为关键行为增加 Renderer 回归测试；
- 使用已配置 DeepSeek 以普通自然语言完成一次真实首次生成验收。

## 5. Out of scope

- 重做项目创建与 Delivery Classification 流程；
- 新增改编文件导入、自动识别来源作品或 Source Canon 抽取；
- 自动采用候选、自动完成 Workflow Stage 或自动写入 Story Bible；
- 修改 Creative Brief 输出 Schema、Ontology、Story Graph、数据库或 IPC Contract；
- 重设计故事核心及后续阶段工作台。

## 6. Architecture constraints

- Renderer 只组合现有具名 Preload 能力，不访问数据库、文件系统、凭据或 Provider；
- 正式初始化继续通过 Production Kernel Command Bus；Agent 结果继续只是 Candidate；
- Agent 只能消费 Kernel 编译的上下文并通过现有 Proposal Tool 提交候选；
- 用户原始表达不得被 UI 预处理为 JSON、分类值或虚构事实；
- 自动调用失败不得回滚已经提交的正式初始化，也不得重复初始化产生第二份事实。

## 7. Acceptance criteria

- [x] Given 未初始化故事，When 页面打开，Then 只显示一个自然语言创作输入和一个开始按钮，不要求模式、标题、Logline 或任何技术字段；
- [x] Given 用户输入普通中文故事想法，When 点击开始，Then UI 先调用一次 `narrative.initialize`，再把同一原始想法提交给 Creative Brief Agent；
- [x] Given 初始化与 Agent 启动成功，Then 页面进入作品设定，显示连续 Q/A、AI 作品设定候选、后台调研状态和高影响创作选项；
- [x] Given Agent 配置缺失或启动失败，Then 已初始化故事仍可打开，原始输入仍存在，页面给出面向普通用户的可重试说明；
- [x] 首次入口和等待文案不出现 JSON、本体、知识图谱、termId、UUID、Canon、Baseline、ChangeSet 等内部术语；
- [x] 真实 DeepSeek 验收只输入自然语言，不输入 JSON 或领域 ID，并产生通过运行时校验的作品设定 Candidate。

## 8. Allowed changes

- `apps/desktop/src/renderer/features/narrative/`；
- `apps/desktop/src/renderer/styles.css`；
- 对应 Renderer 测试、模块文档和本 Task Spec。

## 9. Forbidden changes

- 不修改既有 migration、Ontology Release、Agent 输出 Contract 或正式采用语义；
- 不向 Renderer 暴露 Provider Key、项目路径或通用 IPC；
- 不提交 `.codegraph/`、项目数据库、凭据或 `NarrativeOS_功能需求明细.md`；
- 不自动采用 AI 候选或完成故事阶段。

## 10. Validation

- 单元/Renderer 测试：首次渲染、空输入、初始化顺序、自动 Agent 启动、失败保留与导航；
- 集成：现有 Creative Brief Agent 集成测试；
- 类型与静态检查：受影响包 typecheck、lint、tracked-file format check；
- 构建或冒烟测试：Desktop build/package 与 smoke；
- 人工验收：真实 Electron + DeepSeek，自然语言首次创作生成作品设定候选。

## 11. Data, security and migration

- 数据变更：None；复用现有 `narrative.initialize`、Agent Run、Candidate 和 Message；
- 权限/隐私影响：沿用项目 Delivery privacy 与全局文本模型配置；Renderer 不接触密钥；
- 回退方案：回退 Renderer 提交即可恢复旧入口，已产生的正式初始化和候选历史保持有效。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：未初始化故事改为单一自然语言输入；正式初始化成功后自动提交同一原文给 Creative Setting Author，并进入作品设定；入口、工具栏、状态栏和空状态隐藏内部术语；分类标签使用稳定 `termId` 作为 React key，避免不同维度同名标签冲突；
- 验收映射：Renderer 回归覆盖单输入、初始化与 Agent 调用顺序、原文不改写、自动导航及 Agent 失败后保留初始化结果；真实 Electron 验收项目 `普通用户入口验收` 仅输入一段普通中文故事想法，DeepSeek 生成题为《机器人记得她》的完整结构化作品设定、两项后台调研任务和带推荐/影响的创作决策，Candidate 保持待确认；
- 执行的验证及结果：定向 Vitest 16/16；受影响 Desktop typecheck；全部已跟踪文件 Prettier；ESLint；全部 Workspace typecheck；Vitest 单 worker 110 files / 423 tests 全通过；`pnpm package`；`pnpm smoke`；真实 Electron + DeepSeek 人工验收；
- 未执行验证和原因：根级 `pnpm format:check` 会读取用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 并因其既有格式失败，因此改用全部 Git 已跟踪文件等价检查；默认并行全量 Vitest 的三个无关 Kernel 集成用例受本机资源争抢超过固定 5 秒，定向复跑及单 worker 全量均通过；
- 已知限制：简化入口默认原创；改编来源导入与项目创建体验不在本任务范围。真实 Bing 调研任务在本次验收中没有取得可用来源，系统按设计标记为需要处理并反馈，没有用模型记忆伪造来源；
- Commit：`393f0d2 feat(narrative): start stories from natural language`。
