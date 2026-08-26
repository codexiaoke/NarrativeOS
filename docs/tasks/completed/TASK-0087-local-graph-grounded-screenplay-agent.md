# TASK-0087 本地知识图谱约束的剧本 Agent 纵向切片

状态：Completed

## 1. Goal

让普通用户在剧本工作台用自然语言要求 AI 编写首批场景，并确保候选只基于当前项目已锁定的剧本交接、本体、Story Graph 与 PlotPlan；用户显式采用后才创建新的 `StructuredScriptVersion`。

## 2. Source requirements

- RPD 章节或需求 ID：项目 → 故事 → 剧本 → 导演分镜的 AI-first 创作流程；本地知识图谱作为剧情事实边界。
- Accepted ADR：ADR-0006、ADR-0007、ADR-0008、ADR-0009、ADR-0010、ADR-0011、ADR-0013、ADR-0018、ADR-0019。
- 模块文档：`docs/modules/narrative-foundation.md`、`docs/architecture/narrative-design-and-memory.md`、`docs/architecture/generative-iteration-and-review.md`、`docs/architecture/continuous-dialogue-and-performance.md`。
- 关联 Issue/Task：TASK-0047、TASK-0052、TASK-0056、TASK-0068、TASK-0085、TASK-0086。

## 3. Context

当前剧本工作台只能读取和诊断已有 `StructuredScriptVersion`。故事工作台已经能生成当前且通过验证的 `ScriptHandoffVersion`，故事 Agent 也已有隔离 Pi Agent Core、DeepSeek Provider、候选审阅和显式采用链路，但还没有剧本专用 Agent。若直接让模型自由写剧本，会绕过已确认的本体、Story Graph、PlotPlan 和交接锁，产生与本地事实冲突的第二剧情来源。

### 3.1 上游设计就绪检查

- [x] 用户概念已拆成正交维度：故事事实、剧情计划、剧本实现与最终媒体实现相互独立；本任务不增加混合枚举。
- [x] Bounded Context、事实所有者和唯一写入路径明确：Narrative 拥有 Script Agent Candidate 与 `StructuredScriptVersion`，正式写入复用 `saveStructuredScriptVersion` Command。
- [x] 稳定身份、不可变版本和 Schema Release 明确：Candidate/Run 使用稳定 ID；正式剧本沿用 `StructuredScriptVersion`；Agent Preset、Prompt、Tool Policy 和 Output Contract 独立版本化。
- [x] `source / target / current` 隔离已确定：只消费 Target Canon 的当前 Script Handoff，不覆盖 Source Canon，不把候选当 current。
- [x] 迁移、旧值映射、向后兼容和回退策略明确：新增递增 Project migration；旧项目没有 Agent 记录时返回空 Workspace；不修改旧 migration。
- [x] Prompt、AI、记忆/检索、媒体生产和下游影响已评估：上下文锁定 StoryBaseline/PlotPlan/Ontology/Handoff；候选过期时禁止采用；只有新的 StructuredScriptVersion 才能影响未来 ScriptRelease、Storyboard 和 Audio。
- [x] 适用 ADR 已确认；现有 ADR 已覆盖事实所有权、Agent 隔离、候选采用与连续对白，无需新增技术决策。

## 4. In scope

- 新增剧本专用 Agent Contract、Context Compiler、Output Contract、Run/Candidate 持久化与显式采用/拒绝/取消。
- Context Compiler 只读取当前且有效的 Script Handoff、Target Canon、StoryBaseline、Ontology、当前 PlotPlan 和已确认 Story Graph；不使用 Renderer 草稿。
- 首版输出一个完整、严格校验、可审阅的 `StructuredScriptDraft`，范围限制为 PlotPlan 的首批场景；支持 Action、Dialogue、PerformanceBeat、continuation 与非默认 DialogueInteraction。
- 在剧本工作台提供连续自然语言 Q/A、运行/停止、候选预览、采用和拒绝；采用后刷新正式剧本画布。
- 覆盖契约、上下文、Kernel 集成、迁移、Renderer 与真实 Provider 验证。

## 5. Out of scope

- ScriptRelease 发布、FDX/Fountain/PDF 导入导出、协同编辑、自动分镜、配音与口型执行。
- 一次生成完整长篇或全季剧本；首版只保证有界的首批场景，后续任务实现按集/场增量续写与局部重写。
- 通用图数据库、用户可见本体编辑器、模型自动修改正式 Story Graph 或 PlotPlan。

## 6. Architecture constraints

- Agent Host 只获得一个 `submit_screenplay_candidate` Proposal Tool，不获得 SQLite、文件、Shell、任意网络或正式 Command。
- Context Snapshot 必须保存交接、基线、剧情、本体和图谱版本/哈希；模型知识只能改善表达，不能补造项目事实。
- Candidate、Run success、Adoption 和 `StructuredScriptVersion` 是不同状态；拒绝、取消、失败均不得改变正式剧本。
- 采用前重新校验 Handoff、StoryBaseline、PlotPlan 和当前 StructuredScript；任何变化返回 stale/conflict。
- Renderer 只调用具名 Preload API；正式采用必须经过 Kernel Command Bus。

## 7. Acceptance criteria

- [x] Given 当前 `ScriptHandoffVersion` 有效，When 用户输入普通自然语言，Then DeepSeek/本地模型收到锁定的本地上下文并返回严格的结构化剧本候选。
- [x] Context Snapshot 明确包含 Handoff、Target Canon、Ontology、StoryBaseline、PlotPlan 与 accepted Story Graph，且 Prompt 明确禁止外部模型知识成为事实来源。
- [x] 候选中的人物、地点、Scene/Beat/Proposition 引用经过 Schema 与领域校验；非法或越界引用导致 Run 失败，不创建候选。
- [x] 候选生成后正式 `StructuredScriptVersion` 不变化；只有用户点击采用才通过既有 Command 创建新版本。
- [x] 上游 Handoff、Baseline 或 PlotPlan 变化后，旧候选显示过期且不可采用。
- [x] 关闭/重启后消息、Run、候选和审阅状态可恢复；运行中断显示 interrupted。
- [x] 用户可停止运行、拒绝候选或继续用自然语言修订；失败不会显示为 API Key 缺失，稳定错误码不泄露 Provider Body、密钥或绝对路径。
- [x] 剧本工作台能真实显示采用后的场景、动作、对白与表演节拍。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Narrative Kernel 模块、递增 Project migration、Desktop Main/Preload/Renderer、相关测试与文档。
- 允许新增：Script Agent 的契约、服务、仓储、Context Compiler、Output Contract、迁移、测试和 UI 状态模型。

## 9. Forbidden changes

- 不修改任何已提交 migration、旧 ScriptRelease 或 StoryboardRelease 历史。
- 不让 Renderer、Electron Main、Agent Host 或 Provider 直接写领域数据库。
- 不给模型万能 CRUD、通用 IPC、文件、Shell 或任意网络能力。
- 不从模型知识、`dynamic-comic` 等交付值或自由文本暗推正式时代、题材、视觉和故事事实。

## 10. Validation

- 单元测试：Contract、Output Parameters、Context Compiler、上游引用/范围校验、UI model。
- 契约/集成测试：Fake Agent Runtime 完成 start → candidate → adopt/reject/cancel/stale/restart；真实 DeepSeek 生成一份候选并采用到临时测试项目。
- 类型与静态检查：`pnpm typecheck`、`pnpm lint`。
- 构建或冒烟测试：全量测试、Desktop package 与 packaged smoke。
- 人工验收：从有效故事交接进入剧本路由，以自然语言生成、查看、采用并刷新。

## 11. Data, security and migration

- 数据变更：新增 `0038_project_screenplay_agent`，保存有界 Run/Prompt/Context/Candidate/Message/Adoption/Audit/Outbox；不迁移或补造旧项目数据。
- 权限/隐私影响：沿用 Workspace 文本模型设置、Keychain Credential Ref 与项目隐私门禁；Context Snapshot 不写日志，公共错误不回显正文或路径。
- 回退方案：回退代码后新增表保持未使用；正式剧本采用仍是既有不可变版本，可通过后续版本修订而不删除历史。

## 12. Open questions

None。首个切片固定为有界首批场景；增量续写、局部重写和正式发布由后续 Task 拆分。

## 13. Completion evidence

- 修改摘要：新增剧本 Agent 公共契约、`0038_project_screenplay_agent`、锁定 Context Compiler、模型友好 Scene/Beat/Element 输出与严格 StructuredScript 编译、知识图谱引用校验、持久化 Run/Candidate/Message/Adoption Saga、Main/Preload 具名桥接，以及剧本工作台连续 Q/A、候选审阅、采用/拒绝/停止和失败反馈；正式采用复用既有 Structured Script Command。
- 验收映射：Kernel 集成从真实 Story Workflow 的 passing ValidationReport/ScriptHandoff 出发，断言 Prompt 锁定 Handoff、人物与 SceneContract UUID，Candidate 生成时正式剧本为空，显式采用后可读取动作与对白；Contract、编译器与 Renderer 回归覆盖严格 Schema、结构 order 受控创建、普通中文输入、失败提示和采用后刷新。真实 Electron 验收项目 `DeepSeek 推理验收` 使用已配置 `deepseek-chat`，只输入普通中文要求，生成《第一场：验船影取档锁改笔》候选；采用后读取 `StructuredScript v1`，1 个场景、4 行对白、0 个诊断。
- 执行的验证及结果：全部受影响文件 Prettier；ESLint；全部 Workspace typecheck；Vitest 单 worker 112 files / 431 tests 全通过；功能主体完成时 `pnpm package` 与 `pnpm smoke` 均通过；真实 Electron + DeepSeek 完成 start → candidate → adopt → formal script 验收。
- 未执行验证和原因：为提高真实 DeepSeek 结构化输出稳定性，最后加入模型友好输出编译器后，生产 Vite 的 Main/Preload/Kernel/Agent Host/Renderer bundle 均再次构建成功，但 Electron Forge 在本机 `Finalizing package` 阶段无错误输出地持续挂起，做了三次有界重试后停止；该阶段前一次完整 package/smoke 已通过，最终增量由 typecheck、全量测试和真实 Electron 验收覆盖。根级 `pnpm format:check` 仍会读取用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 并因其既有格式失败，因此使用全部本任务文件的 Prettier 检查。
- 已知限制：首个切片每次只生成 PlotPlan 开头最多 2 个场景；暂不支持按任意集/场续写、局部 Patch、ScriptRelease 发布、Fountain/FDX 导出或对白音频执行。模型输出的内部 UUID、order 与兼容字段由 Kernel 受控创建，故事人物/事件/Scene/Beat 引用仍必须严格来自锁定本地上下文。
- Commit：`2794926 docs(task): define grounded screenplay agent slice`；`ce45546 feat(narrative): add grounded screenplay agent`。
