# TASK-0076 AI-first story core workbench

状态：Completed

## 1. Goal

把“故事核心”升级为由 AI 基于已确认作品设定真实生成、可连续对话修订、可选择结构化决策并显式采用为完整 StoryDesignVersion 的工作台。

## 2. Source requirements

- RPD 章节或需求 ID：项目 → 故事 → 剧情 → 剧本 → 导演分镜；AI-first 故事创作工作流；
- Accepted ADR：ADR-0006、ADR-0007、ADR-0008、ADR-0010、ADR-0011、ADR-0013、ADR-0019、ADR-0020；
- 架构与模块文档：`generative-iteration-and-review.md`、`process-model.md`、`narrative-foundation.md`；
- 关联 Issue/Task：TASK-0060、TASK-0065、TASK-0073～TASK-0075。

## 3. Context

当前 Story Architect 已证明 Pi Agent Core、DeepSeek、Candidate 与显式 Adoption 的技术闭环，但 Story Core 只包含标题、Logline、主题方向和理由；右侧仍是一次性表单，主画布只展示一句话故事，不能承载真实创作迭代。作品设定阶段已经形成完整候选、自动调研、连续对话和结构化决策，故事核心应消费这些已确认上游输入并形成更聚焦的故事北极星，而不是复制作品设定或提前创建人物、事件与剧情事实。

### 3.1 上游设计就绪检查

- [x] 故事设计方向、正式 Story Graph 事实、剧情结构和剧本文本保持正交；故事核心不提前拥有角色实体、事件或场景；
- [x] Narrative 的 StoryDesignVersion 是故事核心唯一正式所有者；Candidate、Conversation、Decision 和 Workflow 只保存生成/协调血缘；
- [x] StoryDesignVersion、StoryBaseline、Candidate、Run、Message 使用稳定身份和不可变版本；故事核心文档使用版本化严格 Schema；
- [x] 原作 Source Canon、目标 Target Canon、当前正式设计与生成候选继续隔离，改编时不覆盖来源；
- [x] 新增严格递增 Project migration，为 StoryDesignVersion 扩展可空类型化文档并增加消息记录；旧版本与旧 Candidate 通过空文档/兼容解析继续读取；
- [x] Story Core Prompt 只消费已确认 Creative Setting、分类、调研证据摘要、当前 StoryDesign 和锁定 Narrative Context；采用会使依赖 StoryBaseline 的下游阶段 stale；
- [x] ADR-0007、0008、0013、0019 已覆盖 Prompt、Pi、候选采用和工作流归属，无需新增 ADR。

## 4. In scope

- 定义类型化 StoryCoreDocument：核心前提、戏剧问题、主角驱动力、核心冲突、风险、主题论证、故事引擎、情感承诺与结局方向；
- 扩展 Story Core Candidate：完整文档、待澄清问题、2–4 个互斥决策方案、推荐理由与影响；
- Story Architect Context 锁定当前正式 Creative Setting、Target Classification 与可用调研证据摘要，并支持有界多轮对话；
- Story Core Workspace 返回候选历史、消息和可重建 pending/resolved 决策；
- 右侧改为连续 Q/A 消息流与固定底部输入/发送/停止；
- 左侧改为“故事核心稿 / 创作决策 / 版本历史”，中间显示完整候选、选项、影响、历史与显式采用；
- 用户选择方案或输入自然语言后通过同一 Story Agent Run 生成新完整 Candidate；
- 采用完整候选时写入新的 StoryDesignVersion 和 StoryBaseline；旧 Candidate/正式版本保持可读；
- 更新 Workflow Gate、公共协议、迁移、测试、模块文档和真实 DeepSeek 验收。

## 5. Out of scope

- 自动采用候选或自动完成 `story_core` 阶段；
- 把故事核心文本直接写成 StoryEntity、StoryEvent、Assertion、PlotPlan、Scene 或 Script；
- 新建第二套研究任务/Dossier；故事核心只消费作品设定阶段已存在的可信证据摘要；
- 多 Agent/子 Run、Prompt Studio、候选分支图或局部字段合并；
- 修改任何既有 migration 或删除旧故事版本。

## 6. Architecture constraints

- StoryDesignVersion 是完整故事核心正式真源，Workflow 只引用版本和指纹；
- Agent 输出只能形成 Candidate，选择决策也必须启动新 Run，不能在 Renderer 原地改正式内容；
- Main/Preload/Renderer 不接触 SQLite、密钥、Pi 或 Provider 原始响应；
- P0/P6、Target/Source Canon、外部研究不可信数据边界和全局模型隐私策略保持不变；
- 新输出工具必须被 Pi/Provider 显式强制调用，结构化结果在 Agent Host 与 Kernel 两侧校验；
- 上下文和消息历史必须有数量/字符预算，不能随版本迭代无限增长。

## 7. Acceptance criteria

- [x] Given 已确认作品设定并进入故事核心，When 用户启动默认生成，Then DeepSeek 基于锁定上游内容产出完整 Story Core Candidate，而非只有四个摘要字段；
- [x] Given Candidate 存在高影响未决方向，Then 默认包含 2–4 个互斥方案、推荐项、推荐理由和每项影响；
- [x] Given 用户在右侧连续对话或点击方案，Then 创建新的 Story Agent Run 和完整 Candidate，并保留消息、旧候选和决策解决血缘；
- [x] Given 用户刷新或重启应用，Then 消息、当前候选、候选历史和决策状态可恢复且顺序稳定；
- [x] Given 用户采用 Candidate，Then 创建携带完整 StoryCoreDocument 的新 StoryDesignVersion/StoryBaseline，旧版本不覆盖，且不会创建 Story Graph 事实；
- [x] Given 旧 StoryDesignVersion 或旧 Candidate 没有完整文档/消息/决策，Then 项目仍可加载并显示兼容状态；
- [x] Given Agent 正在生成、配置不可用、输出非法、取消或失败，Then UI 禁止重复发送并显示安全、可理解的状态；
- [x] Contract、migration、Kernel、Renderer、typecheck、lint、package、smoke 与真实 DeepSeek 桌面端全流程验证通过。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Kernel Narrative/Story Agent/Workflow、Project migration、Desktop Main/Preload/Renderer、相关测试与文档；
- 允许新增：TypeScript、TSX、CSS、Markdown；不新增第三方依赖。

## 9. Forbidden changes

- 不修改既有 migration、Source Canon、正式 Story Graph/Plot/Script 写入语义；
- 不让 Agent Host、Main 或 Renderer 获得通用 CRUD、数据库、文件、Shell 或任意网络能力；
- 不自动采用、自动完成阶段或把模型输出当正式事实；
- 不提交 `.codegraph/`、`NarrativeOS_功能需求明细.md`、用户项目数据、密钥或生成缓存。

## 10. Validation

- 单元测试：StoryCoreDocument/Decision Schema、Output Tool、Context/历史预算、决策投影；
- 契约/集成测试：旧数据迁移、消息恢复、Run/Candidate、选择后新候选、Adoption/StoryBaseline 血缘、Workflow Gate/stale；
- Renderer：三段左侧导航、完整主画布、聊天发送/停止、决策选择、候选采用、错误状态；
- 类型与静态检查：tracked format、`pnpm typecheck`、`pnpm lint`、`pnpm test`；
- 构建或冒烟测试：`pnpm package`、`pnpm smoke`；
- 人工验收：现有《雾灯》项目进入故事核心，以全局 DeepSeek 真实生成、选择一个决策、再次生成并采用候选。

## 11. Data, security and migration

- 数据变更：新增 Project migration `0033_project_story_core_workbench`；为 `story_design_versions` 增加可空、严格解析的 Story Core 文档字段，新增项目级 Story Core Message 表和必要索引；
- 权限/隐私影响：不新增 Provider 或出站范围；沿用项目 `local-only/cloud-allowed` 门禁和全局 CredentialRef，日志不保存正文、密钥或 Provider 原始响应；
- 回退方案：停止新 Story Core UI/Agent 写入；旧标题/Logline/主题与所有历史版本仍可读，新列/消息保留，不执行破坏性回滚。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增严格 `StoryCoreDocument`、Story Core 消息与候选历史、可重建的选择决策、Protocol 28 与 migration 0033；Story Architect 读取已确认作品设定、分类、调研证据和正式 Narrative Context；桌面端改为完整故事核心稿、创作决策、版本历史与连续 Q/A 三段工作台。
- 验收映射：默认生成、自然语言修订、选项驱动重写、重启恢复、显式采用、完整 StoryDesign/StoryBaseline 血缘、旧数据兼容与 Workflow Gate 均由契约/集成/Renderer 测试覆盖；决策页只显示带互斥选项的高影响决策，并只关闭用户明确选择的一项。
- 执行的验证及结果：变更文件 Prettier 通过；`pnpm lint`、`pnpm typecheck`、`pnpm test`（94 files / 377 tests）、`pnpm package` 通过；正式打包产物手工 Smoke 通过并输出 `smoke.ready` / Protocol 28；桌面真实 DeepSeek 验收生成《雾灯》完整核心，选择推荐方案后生成 v2，采用为正式 StoryDesign v3，并完成故事核心门禁至流程 2/8。
- 未执行验证和原因：仓库级 `pnpm format:check` 仍被本任务未修改的 `apps/agent-host/src/runtime/pi-agent-runner.ts` 和明确禁止提交的未跟踪 `NarrativeOS_功能需求明细.md` 阻断；已对全部本次变更文件执行等价 Prettier 检查。`pnpm smoke` 的第二次内部打包在开发进程占用输出目录时未退出，随后直接对本次 `pnpm package` 产物执行同一 Smoke 环境并以退出码 0 完成。
- 已知限制：Story Core 不新建第二套调研任务，只消费创作设定阶段的证据摘要；普通开放问题保留在连续对话中，不伪装成没有选项的“创作决策”。
- Commit：`3e1df5f feat(story): build AI-first story core workbench`。
