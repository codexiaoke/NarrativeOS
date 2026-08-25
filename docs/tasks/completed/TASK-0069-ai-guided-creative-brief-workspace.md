# TASK-0069 AI-guided Creative Brief Workspace

状态：Completed

## 1. Goal

把故事工作流的 `creative_brief` 从只读占位页升级为可验证的正式阶段：用户按创作模式、正典边界、故事分类和本体约束逐项检查；可手工创建 Target Narrative Classification Version，也可让 Brief Analyst 生成结构化候选并显式采用；确认完成后进入故事核心。

## 2. Source requirements

- 用户确认的理想交互：左侧使用固定章节导航，中间编辑/评审正式设定，右侧直接呈现当前阶段 AI 协作内容，不保留空 Tab；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0015、ADR-0019；
- 架构：`creative-classification-system.md`、`generative-iteration-and-review.md`、`narrative-design-and-memory.md`；
- 关联任务：TASK-0026、TASK-0058、TASK-0060、TASK-0065～TASK-0068。

## 3. Context

当前创作设定只展示 Narrative mode、Target Canon 和 Ontology Release。左侧三个按钮没有真实选择行为，时代/世界类型/题材/场域/基调编辑器仍停留在未路由的旧工作区，`creative_brief` 也没有阶段 Agent。工作流门禁因此允许在尚无 Target Narrative Classification Version 时完成创作设定。

### 3.1 上游设计就绪检查

- [x] Delivery、Source/Target Narrative、Visual Classification 是正交聚合，不建立混合枚举；
- [x] Narrative 拥有 Canon 与 Narrative Classification Version；Workflow 只保存输出引用/指纹；Agent 只拥有 Run/Candidate/Adoption；
- [x] Canon Scope、Vocabulary Release、Classification Version、Run 和 Candidate 均使用稳定身份；
- [x] 原作 Source 与目标 Target 分类保持隔离，本切片只采用到 Target Canon；
- [x] 新增递增 `0030` Project migration，不修改旧 migration；已有未配置项目通过门禁显示待确认，不静默补写版本；
- [x] 分类变化对 Prompt、检索、故事设计、人物、场景和视觉开发的影响继续由既有 ChangeSet + ImpactAssessment 计算；
- [x] ADR-0019 已接受 Brief Analyst、Brief Proposal 与显式采用边界，不需新增 ADR。

## 4. In scope

- Creative Brief 四章节导航：创作模式、正典边界、故事分类、本体约束；
- 复用现有 Creative Classification Snapshot 和 `narrative.setClassification`，只编辑当前 Target Canon；
- 分类正式版本、确认理由、影响评估和修订版本展示；
- Brief Analyst 专用 Prompt/Context/Output Contract、Run/Candidate/Adopt/Reject/Cancel；
- AI 候选包含 Target Narrative Classification Selection、理由、摘要和待确认问题；采用时调用既有分类命令语义，不直接写 Story Graph；
- `creative_brief` 门禁要求 Target Classification Version，并把其版本 ID 纳入完成指纹；
- 创作设定隐藏图谱/时间线/剧情板切换；顶部提供“确认设定并进入故事核心”的显式组合操作；
- Contracts、Kernel、migration、Main/Preload、Renderer、测试和模块文档。

## 5. Out of scope

- 自动抽取 Source Canon、自动生成正式 Story Bible 事实；
- 编辑项目 Delivery Classification 或 Production Visual Classification；
- 改变初始化后的原创/改编模式或 Canon 身份；
- Prompt Studio、子智能体、自由工具发现和长期自主循环；
- 重做后续七个故事阶段的 Agent 与画布。

## 6. Architecture constraints

- Brief Candidate 不是正式分类，模型成功和 Tool success 都不能自动采用或完成阶段；
- 正式采用必须复用 Narrative Classification 的版本、ChangeSet、ImpactAssessment、乐观并发和审计语义；
- Agent Context 只含项目 Delivery 摘要、Narrative mode、Source/Target Canon、当前 Target 分类和发布词汇，不读取项目文件或密钥；
- UI、Main、Agent Host 不直接访问 SQLite；跨进程输入必须运行时校验；
- Creative Brief 不能向 Story Bible 写人物、事件、关系、世界规则或其他事实。

## 7. Acceptance criteria

- [x] 创作设定左侧四个章节能切换对应主画布，且不显示无效新建和搜索控件；
- [x] 用户能为 Target Canon 手工创建/修订正式 Narrative Classification Version，并看到版本与影响；
- [x] 没有 Target Classification Version 时 `creative_brief` 不能完成；创建或采用后门禁刷新；
- [x] Brief Analyst 只在激活的 `creative_brief` 阶段运行，输出结构化候选和待确认问题；
- [x] 候选采用创建正式 Target Classification Version，拒绝/取消/失败不改变正式分类或工作流完成状态；
- [x] 分类版本变化使已完成的 `creative_brief` 及下游阶段按现有规则 stale；
- [x] 创作设定不显示图谱/时间线/剧情板；顶部确认操作完成当前阶段并显式激活故事核心；
- [x] Renderer 刷新、项目切换、Provider 隐私门禁、IPC/Preload 和真实 SQLite migration 有自动测试。

## 8. Allowed changes

- `packages/contracts` Creative Brief Agent 与 Workflow 引用契约；
- `apps/kernel` Narrative brief-agent、分类采用、Workflow facts/gates 和 Project migration；
- `apps/desktop` Main/Preload/Renderer 与测试；
- 相关模块文档、本 Task Spec。

## 9. Forbidden changes

- 不修改已提交 migration；
- 不复制 Classification Version 或 Story Graph 为自由 JSON 正式文档；
- 不让 AI 自动 Adopt、Complete 或跨阶段写入；
- 不提交密钥、用户项目、备份、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- Contract：Schema、候选 Source/Target 隔离和协议路由；
- Kernel：migration、Context/Output、Run/Candidate 生命周期、采用复用分类版本、门禁与 stale；
- Desktop：桥接、四章节、分类编辑、AI 候选评审、确认进入故事核心；
- 全仓：tracked Prettier、lint、typecheck、tests、Electron package 与 packaged smoke；
- 人工：使用已保存 DeepSeek 凭据在 `cloud-allowed` 测试项目运行一次真实 Brief 候选，明确不自动采用。

## 11. Data, security and migration

- 数据变更：新增 `0030_project_creative_brief_agent`，只保存 Brief Run、Prompt/Context 引用、Candidate、Adoption、Command、Audit 和 Outbox；
- 安全：数据库只保存 CredentialRef；DeepSeek 继续受项目 privacy 与逐 Run `dataOutboundApproved` 限制；
- 回退：隐藏 Brief Agent 入口；正式 Narrative Classification 与历史候选保留，不影响 Story Graph/Plot/Script。

## 12. Open questions

None。

## 13. Completion evidence

- Contracts/Kernel：Protocol v22、Creative Brief Run/Candidate/Adoption 契约、`0030_project_creative_brief_agent`、Brief Analyst P0–P6 Context/Prompt/Output Contract、Target-only Adoption 与 Workflow 硬门槛已实现；
- Desktop：Main/Preload 具名桥接、四章节主画布、Target 分类编辑、中央候选 Diff、显式采用/拒绝和“确认设定并进入故事核心”已实现；
- 回归：历史 Completion 缺少新的 Target Classification 时，当前阶段为 `blocked`、下游为 `stale`；候选采用/拒绝状态在 UI 明确显示；
- 自动验证：tracked Prettier、全仓 lint/typecheck、82 个 Test Files / 326 个 Tests、Electron package 与 packaged smoke 全部通过，smoke 报告 Protocol v22 `status=ready`；
- 人工验证：在桌面端完成四章节/项目切换/候选评审视觉检查；使用已保存 CredentialRef 对 `https://api.deepseek.com` 的 `deepseek-chat` 发起真实推理，生成当代、现实世界、悬疑、犯罪、乡村、克制/压抑/慢热的结构化 Target 分类候选，并显式拒绝，正式分类未改变；
- 默认 `pnpm format:check` 会扫描用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 并报告其格式；为避免修改用户文件，本任务使用 `git ls-files -z | xargs -0 pnpm exec prettier --check --ignore-unknown` 验证全部 tracked 文件；
- Commits：`cf5e9d0`、`bdf516f`、`1a5fdce`、`e24156e`、`36b7ee7`、`7f96b94`。
