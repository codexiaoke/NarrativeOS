# TASK-0078 Character/world text dossiers and atomic ChangeSet

状态：Completed

## 1. Goal

把“人物与世界”补全为真正可阅读、可由 AI 修订、可一次安全采用的文字档案工作台，并修复正式 Story Graph 已有内容却只在图谱视图可见的投影错误。

## 2. Source requirements

- RPD：项目 → 故事 → 剧情 → 剧本 → 导演分镜；AI-first 故事创作工流；
- Accepted ADR：ADR-0006、ADR-0008、ADR-0010、ADR-0011、ADR-0013、ADR-0019；
- 架构与模块：`narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`generative-iteration-and-review.md`、`narrative-foundation.md`；
- 关联 Task：TASK-0030、TASK-0031、TASK-0066、TASK-0077。

## 3. Context

TASK-0077 跑通了 DeepSeek 生成、决策、候选和 Story Graph 采用，但过早标记为完成。当最近 Candidate 已采用时，Renderer 仍把它当成当前候选，用候选的增量 `entities` 覆盖正式 World State；因此实测项目明明有 12 个正式实体和 15 条关系，编辑视图却显示 0 人物、1 地点、0 关系。

现有 `StoryEntityVersion` 只保存名称、别名和一段描述，不足以承载人物核心、关系、地点/组织戏剧功能以及文字妆造。World Candidate 也只能创建实体和新增断言，无法修订已有实体；逐条 Adoption Saga 还会在后续步骤失败时留下部分正式变更，与 ADR-0019 的批量采用约束不一致。

### 3.1 上游设计就绪检查

- [x] 人物核心、文字外观/妆造、地点、组织、道具、概念、世界规则和时态关系分属正交结构，不新增混合枚举；
- [x] Narrative 拥有 `StoryEntityVersion`、文字档案、`StoryAssertion`、`StoryBaseline` 和候选 ChangeSet；Production Visual 只消费文字造型约束并拥有最终视觉实现；
- [x] 继续使用稳定 StoryEntity ID + 不可变 StoryEntityVersion；档案是 Entity Version 的类型化子结构，不创建第二人物真源；
- [x] Source Canon、Target Canon、当前正式 StoryBaseline 和待审 Candidate 继续隔离；文字妆造是 Target Narrative 事实，不是最终 Visual Bible Look；
- [x] 新增 Project migration 扩展 Entity Version，不修改旧 migration；旧实体档案为 `null` 并使用现有描述兼容展示；
- [x] World Agent 读取正式档案/断言并输出 create/revise/end/assert ChangeSet；人物文字外观作为后续视觉、分镜和连续性约束；
- [x] ADR-0006 允许高频核心概念使用明确领域结构，ADR-0013/0019 已规定 Candidate ChangeSet、Diff、显式采用和原子批量语义；无需新 ADR。

## 4. In scope

- 修复正式/待审/已采用候选投影：待审显示正式基线 + Candidate overlay，已采用/已放弃只显示当前正式基线；
- 为 Character/Location/Organization/Prop/Concept/WorldRule 增加类型化文字档案；Character 包含文字体貌、日常风格、身份标志、妆发、剧情造型状态和连续性/禁止项；
- World Proposal 增加对已有实体的版本化 Revision，并在主画布展示新增/修订/Diff；
- 新增 Kernel 拥有的原子 World ChangeSet Adopt Command，在一个 SQLite 事务中完成实体创建/修订、断言新增/结束、单一 StoryBaseline、Audit 和 Outbox；
- 人物主区展示完整文字档案与文字妆造；地点/组织、关系/规则展示本体中文标签和可阅读内容；
- 左侧数量、版本历史和阶段门禁基于正式投影与档案完整度，不把候选增量当成正式全量；
- 更新 Agent Prompt/Output Tool、Contracts、migration、Kernel、Renderer、测试和模块文档，并完成真实 DeepSeek 桌面验收。

## 5. Out of scope

- 人物图片、参考图、三视图、生成 Prompt、Seed、LoRA、材质或精确色号；
- Production Visual 的最终妆造 Look、媒体生成和素材采用；
- 用户直接填写大量表单，Renderer 仍不建立第二套 CRUD；
- 本体 v2/项目本体编辑器；本任务使用明确 `StoryEntityVersion` 子结构表达高频文字档案；
- 图像连续性分析或生产级视觉比对。

## 6. Architecture constraints

- StoryEntityVersion/StoryAssertion/StoryBaseline 继续是唯一正式真源；Renderer 只消费投影；
- 文字妆造只表达叙事要求与状态，不侵入 Production Visual 的最终实现所有权；
- 所有修订引用稳定 StoryEntity ID 和 expected StoryEntityVersion ID；旧版不原地覆盖；
- Candidate 采用前完整预检，一个 ChangeSet 只创建一个 StoryBaseline，任一步失败整体回滚；
- Agent 只提交当前阶段 Proposal，不直接执行正式 Command；
- 不修改已提交 migration，不提交密钥、项目数据或无关未跟踪文件。

## 7. Acceptance criteria

- [x] 已采用 Candidate 不再覆盖正式投影；实测项目的编辑视图与图谱视图显示一致的正式实体/关系数量；
- [x] 待审候选以正式基线为底显示新增与修订，并不把已有实体误认为丢失；
- [x] 人物文字档案可展示故事功能、外在目标、内在需求、核心矛盾、弧光、性格/语言特征和秘密；
- [x] 人物文字妆造可展示稳定体貌、日常造型、身份标志、妆发、剧情造型状态、触发点、连续性和禁止项，且不含图像/生产参数；
- [x] 地点、组织、道具、概念和世界规则具有各自的可阅读文字档案，关系使用本体中文标签；
- [x] 用户用自然语言要求深化已有人物时，AI 生成带 expected Version 的 Revision Candidate，采用后创建新 Entity Version 而不覆盖历史；
- [x] 候选批量采用只形成一个 StoryBaseline，故意构造后续步骤失败时不留下任何部分正式变更；
- [x] 阶段硬门禁至少要求一名具有完整人物核心和文字外观的正式人物，软门禁报告地点、关系和世界规则缺口；
- [x] 刷新/重启后档案、候选 overlay、版本历史和正式投影保持一致；
- [x] Contract、migration、Kernel、Renderer、typecheck、lint、package、smoke 与真实 DeepSeek 桌面全流程验证通过。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Kernel Narrative Graph/Stage Agent/Workflow、Project migration、Desktop Renderer、相关测试与文档；
- 允许新增：TypeScript、TSX、CSS、SQL migration 字符串与 Markdown；不新增第三方依赖。

## 9. Forbidden changes

- 不修改 migration 0008、0009、27、34 或其他旧 migration；
- 不把文字档案放入 Visual Bible，不把图像或生产 Prompt 放入 Narrative；
- 不让 Renderer/Agent Host 直接访问 SQLite 或正式写命令；
- 不自动采用、不自动完成阶段、不物理删除历史。

## 10. Validation

- 单元测试：档案 Schema、候选 overlay/Diff、门禁、Ontology 标签投影；
- 契约/集成测试：新 migration、旧实体兼容、实体 Revision、原子 ChangeSet 回滚、Candidate Adoption 和重启恢复；
- Renderer：已采用正式投影回归、待审 overlay、人物文字档案/妆造、地点/组织和关系/规则；
- 质量门禁：变更文件 Prettier、`pnpm test`、`pnpm typecheck`、`pnpm lint`、`pnpm package`、打包 Smoke；
- 人工验收：使用当前《雾灯》项目和全局 DeepSeek，让 AI 深化一名已有人物的文字档案/妆造，预览 Diff、采用，确认编辑视图与图谱数量一致。

## 11. Data, security and migration

- 数据变更：新增递增 Project migration，为 `story_entity_versions` 扩展受 Schema 校验的类型化档案 JSON，并增加批量 ChangeSet 必要的幂等/Audit/Outbox 记录；
- 权限/隐私：不新增数据出站范围，仍使用全局 CredentialRef 和项目隐私门禁；日志不记录档案正文和模型原始响应；
- 回退：旧实体继续以 `null` 档案读取；停止新候选采用即可停止新写入，既有不可变版本和基线保留，不执行破坏性回滚。

## 12. Open questions

None。

## 13. Completion evidence

- 实现提交：`9be59d9 feat(narrative): complete character world dossiers`；协议升级至 v30，新增 Project migration `0035_project_character_world_dossiers`。
- `StoryEntityVersion` 新增按实体类型校验的文字档案；人物档案覆盖核心驱动、语言、稳定体貌、日常衣着、发妆、身份标志、剧情状态、触发、连续性和禁止项，并保持 Narrative/Production Visual 所有权边界。
- World Proposal 支持稳定实体 Revision、Assertion End/Supersede；采用通过 Kernel 原子 ChangeSet 在一个 SQLite 事务中创建不可变 Entity Version、事实变更、一个 StoryBaseline、Audit、Outbox 和幂等回执，冲突测试确认整批回滚。
- Renderer 以正式 Story Baseline 为底，只叠加 pending Candidate；已采用/已拒绝 Candidate 不再隐藏正式实体。主区可阅读展示六类档案、修改 Diff、本体中文关系标签、正式数量和版本历史。
- 真实《雾灯》项目验收：正式投影从错误的 0 人/1 地点恢复为 12 实体、5 人、4 地点与组织、15 关系；DeepSeek 真实生成“顾鸣”稳定 ID Revision Candidate，采用后基线 v30 → v31、Entity Version 1 → 2，实体/关系数量不变，两个剧情造型状态在应用重启后仍可见。
- 首次真实调用暴露旧候选全文重复进入 Prompt、导致 60,000 字符运行时边界失败；已改为候选摘要上下文、只携带 pending 完整候选并动态收缩对话，新增回归测试后真实调用通过。
- 验证：变更文件 Prettier 与 `git diff --check` 通过；`pnpm lint`、`pnpm typecheck`、`pnpm test`（99 个测试文件 / 387 项测试）、`pnpm package`、`pnpm smoke` 全部通过；Smoke 以 Protocol 30 输出 `smoke.ready`。
- 保留且未提交用户无关未跟踪项：`.codegraph/`、`NarrativeOS_功能需求明细.md`。
