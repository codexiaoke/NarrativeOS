# TASK-0077 AI-first character and world workbench

状态：Completed

## 1. Goal

把“人物与世界”升级为由 AI 基于正式故事核心和锁定本体生成、可连续对话修订、可选择关键创作决策，并在用户显式采用后写入版本化 Story Graph 的完整工作台。

## 2. Source requirements

- RPD 章节或需求 ID：项目 → 故事 → 剧情 → 剧本 → 导演分镜；AI-first 故事创作工作流；
- Accepted ADR：ADR-0006、ADR-0007、ADR-0008、ADR-0010、ADR-0011、ADR-0013、ADR-0019、ADR-0020；
- 架构与模块文档：`narrative-ontology-and-contracts.md`、`generative-iteration-and-review.md`、`narrative-foundation.md`；
- 关联 Issue/Task：TASK-0030、TASK-0031、TASK-0065、TASK-0066、TASK-0076。

## 3. Context

现有 World Architect 已能提交类型化 Entity/Assertion Candidate，并通过可恢复 Adoption Saga 调用正式 `createStoryEntity` 与 `assertStoryFact` Command。但桌面端仍是一次性指令表单和摘要列表：没有连续对话、候选历史、默认决策选项或按人物/地点/组织/关系/规则组织的主工作区，用户无法把它当成真实创作流程使用。

本任务复用现有 Narrative Graph 与 Ontology，不创建第二份 World Bible 文档。主画布展示的是当前候选和正式图谱的只读投影；只有显式采用 Candidate 才会形成新的 StoryBaseline。

### 3.1 上游设计就绪检查

- [x] 人物、地点、组织、道具、概念与世界规则是正交本体类型；关系与字段通过 Predicate/Assertion 表达，不引入混合枚举；
- [x] Narrative Graph 拥有正式 Entity、Assertion 与 StoryBaseline；Agent Candidate、Conversation、Decision 与 Workflow 只拥有生成和协调血缘；
- [x] Entity、Assertion、Candidate、Run、Message 和 StoryBaseline 均使用稳定身份；本体由锁定 Ontology Release 提供稳定 Type/Predicate ID；
- [x] Source Canon、Target Canon、当前正式图谱与待审 Candidate 继续隔离；改编项目不覆盖原作事实；
- [x] 通过新 Project migration 增加阶段消息记录；不修改 migration 0027，不从旧 Prompt 或 Candidate 伪造对话；旧 Candidate 通过可选字段兼容读取；
- [x] World Architect Prompt 消费正式 Story Core、Target Classification、Ontology、当前 World State 和有界对话；采用会推进 StoryBaseline 并使依赖它的下游完成记录失效；
- [x] ADR-0006、0008、0013、0019 已覆盖本体、Pi Agent、候选采用与工作流归属，无需新增 ADR。

## 4. In scope

- 扩展 World Proposal：保留类型化 Entity/Assertion，增加可选开放问题和 2–4 个互斥决策方案、推荐项、理由与影响；
- World Architect 编译当前正式 Story Core、分类、本体、World State、最近候选和有界多轮对话；
- World Workspace 返回消息、完整候选历史和从历史确定性重建的 pending/resolved 决策；
- 右侧改为连续 Q/A 消息流以及固定底部输入、发送和停止；
- 左侧改为“世界总览 / 人物 / 地点与组织 / 关系与规则 / 创作决策 / 版本历史”；
- 中间以可读投影展示完整候选或正式图谱，并提供显式采用/拒绝；
- 用户点击决策方案后，通过同一 World Architect 生成新的完整 Candidate，保留旧版本和解决血缘；
- 采用 Candidate 继续复用既有可恢复 Saga 和正式 Graph Command；不自动完成 `world_building` 阶段；
- 更新公共协议、迁移、Kernel、Renderer、测试和模块文档，并完成真实 DeepSeek 桌面验收。

## 5. Out of scope

- 通用人物/世界 CRUD 表单或让 Renderer 直接修改 Story Graph；
- 自动采用 Candidate、自动完成阶段或静默覆盖正式实体与事实；
- 修改或删除现有实体、结束既有 Assertion；本切片继续以增量创建实体和事实为主；
- 自动联网调研的新 Dossier；世界阶段消费已确认上游和用户对话，后续外部事实研究另行建 Task；
- 多 Agent、子 Agent、角色扮演聊天、图片生成或人物视觉设定；
- 修改任何既有 migration。

## 6. Architecture constraints

- Story Graph/StoryBaseline 是唯一正式真源；World Proposal 是可丢弃、可追溯的审阅候选；
- Proposal 中所有类型和谓词必须来自锁定 Ontology Release，Kernel 在写入前再次校验；
- 决策选择只生成新 Candidate，不在 Renderer 拼装或直接改正式事实；
- Main/Preload/Renderer 不接触 SQLite、密钥、Pi、Provider 原始响应或通用 Command Bus；
- 项目隐私门禁、CredentialRef、输出 Tool 强制调用和双边运行时校验保持不变；
- 上下文、消息和候选历史有明确数量/字符预算。

## 7. Acceptance criteria

- [x] Given 已确认完整故事核心并进入人物与世界，When 用户启动默认生成，Then DeepSeek 基于锁定上游和本体生成包含人物、地点/组织、规则与必要关系的完整 World Candidate；
- [x] Given Candidate 存在高影响方向分叉，Then 默认提供 2–4 个互斥方案、推荐项、推荐理由和每项影响；
- [x] Given 用户连续对话或点击方案，Then 创建新 Run 和完整 Candidate，并保留消息、旧候选与决策解决血缘；
- [x] Given 用户刷新或重启，Then World 消息、候选历史、当前候选和决策状态稳定恢复，Storyline 历史不被混入；
- [x] Given 用户采用 Candidate，Then 复用正式 Graph Command 创建 Entity/Assertion 与新 StoryBaseline，旧候选和旧基线不覆盖；
- [x] Given 当前已有正式人物与世界，Then 新生成上下文包含它们，主画布能区分待审候选与正式图谱；
- [x] Given 旧 Candidate 没有消息/决策字段，Then 项目仍可加载并显示兼容状态；
- [x] Contract、migration、Kernel、Renderer、typecheck、lint、package、smoke 与真实 DeepSeek 桌面全流程验证通过。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Kernel Narrative Stage Agent、Project migration、Desktop Renderer、相关测试与文档；
- 允许新增：TypeScript、TSX、CSS、Markdown；不新增第三方依赖。

## 9. Forbidden changes

- 不修改 migration 0027 或其他既有 migration；
- 不新建第二套 Entity/Assertion/World Document 正式存储；
- 不让 Agent Host、Main 或 Renderer 获得数据库、文件、Shell、任意网络或通用 CRUD 能力；
- 不自动采用、自动完成阶段或把模型输出直接视为 Story Bible 事实；
- 不提交 `.codegraph/`、`NarrativeOS_功能需求明细.md`、项目数据、密钥或生成缓存。

## 10. Validation

- 单元测试：扩展 Proposal Schema/Output Tool、上下文历史预算、World 决策投影；
- 契约/集成测试：migration、消息恢复、Run/Candidate、决策选择后新 Candidate、Adoption Saga/StoryBaseline 血缘和旧数据兼容；
- Renderer：六段左侧导航、完整候选/正式投影、聊天发送/停止、决策选择、候选采用和错误状态；
- 类型与静态检查：变更文件 format、`pnpm typecheck`、`pnpm lint`、`pnpm test`；
- 构建或冒烟测试：`pnpm package`、打包产物 Smoke；
- 人工验收：现有《雾灯》项目进入人物与世界，以全局 DeepSeek 真实生成、选择一个决策、再次生成并采用候选。

## 11. Data, security and migration

- 数据变更：新增 Project migration `0034_project_world_workbench`，新增按 Project/Stage/Run 绑定的 Stage Agent Message 表和必要索引；不修改 0027；
- 权限/隐私影响：不新增 Provider 或数据出站范围；沿用项目隐私门禁和全局 CredentialRef，日志不保存消息正文、密钥或 Provider 原始响应；
- 回退方案：停止新 World Workbench 写入；既有 Graph、Candidate、Run 和 Adoption 保持可读，新消息表保留，不执行破坏性回滚。

## 12. Open questions

None。

## 13. Completion evidence

- 实现提交：`b42e3f3 feat(story): build AI-first character world workbench`；
- 协议升级至 v29，Project migration 新增 `0034_project_world_workbench`，持久化 World 阶段的用户/AI 消息、Run 和 Candidate 绑定；
- World Architect 能消费已确认 Story Core、分类、锁定 Ontology、正式 World State、最近候选和有界对话，并输出完整类型化 Candidate、开放问题和创作决策；
- Kernel 在保存候选及正式采用前均执行 Ontology domain/range/value-kind 预检，真实模型生成的非法 `located_at` 关系已被精确拒绝；
- 桌面实测使用全局 DeepSeek `deepseek-chat`：生成 6 个核心实体和带推荐的二选一决策，点击推荐项后由 AI 生成新完整候选，最终成功采用为 StoryBaseline v30；正式 Story Graph 展示 12 个实体、15 条关系；
- 验证：`pnpm test` 97 个测试文件 / 383 项测试通过；`pnpm typecheck`、`pnpm lint`、`pnpm package` 通过；变更文件 Prettier 检查通过；打包桌面端 Smoke 以 Protocol 29 输出 `smoke.ready` 并正常退出；
- 全仓 `pnpm format:check` 仍仅报告本任务范围外已存在的 `apps/agent-host/src/runtime/pi-agent-runner.ts` 和未跟踪 `NarrativeOS_功能需求明细.md`，本任务未修改它们。
