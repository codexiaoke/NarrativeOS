# TASK-0084 验证 Finding 受控修复闭环

状态：Completed

## 1. Goal

把验证锁定阶段从只读 Finding 列表升级为可执行的 AI-first 验证工作台：Kernel 为每条 Finding 指明事实所有者与修复阶段，用户可一键发起受限 Agent 修订，经过既有 Candidate 评审和显式采用后使旧报告过期，再重新运行确定性验证。

## 2. Source requirements

- RPD：ST-002、ST-005、ST-007；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019；
- 架构：`generative-iteration-and-review.md`、`narrative-design-and-memory.md`、`process-model.md`；
- 模块：`narrative-foundation.md`；
- 关联任务：TASK-0068、TASK-0079～TASK-0083。

## 3. Context

当前 StoryFinalizationService 已能针对锁定的 StoryBaseline 与 PlotPlan 发布不可变验证报告，Story Workflow Gate 也要求当前且通过的报告；但 Finding 只包含 code、severity、ownerKind、ownerId 和 message。Renderer 只能列出结果，不能把问题交给正确的专业 Agent。用户必须自行理解内部阶段、复制问题并切换页面，验证与修订之间没有闭环。

### 3.1 上游设计就绪检查

- [x] 确定性 Finding、AI 修复指令、修复 Candidate 和正式版本是正交概念，不合并为一个状态枚举；
- [x] Finalization Aggregate 拥有不可变 ValidationReport；Story Graph 与 Plot Aggregate 继续拥有正式事实；各 Stage Agent 只拥有 Run、Message、Candidate 与 Review；
- [x] Finding 绑定报告中的 ownerKind/ownerId，修复 Candidate 继续绑定现有 StoryBaseline/PlotPlan base Version；报告、候选和正式版本均使用稳定身份与独立版本；
- [x] 当前报告、历史报告、待采用修复候选与采用后的正式版本明确隔离；本任务只修订 Target Canon，不覆盖 Source Canon；
- [x] 不新增事实表、不修改旧 migration；旧报告 JSON 按读取边界补全可重建修复元数据，正式历史不被改写；
- [x] 修复指令只进入对应 Agent 的既有 ContextPolicy 与 ProposalTool；采用后通过正式版本坐标使旧报告 stale，不直接影响剧本、分镜或媒体资产；
- [x] ADR-0013 与 ADR-0019 已明确 Finding/Repair Proposal、显式采用和阶段复访语义，不需要新增 ADR。

## 4. In scope

- 为 StoryValidationFinding 增加由 Kernel 生成的受控 remediation，包含目标专业阶段和明确修复指令；
- 所有当前 Finding 都映射到既有事实所有者：Story Graph 冲突进入人物与世界，剧情结构问题进入剧情结构，场景/节拍问题进入场景规划；
- 验证主画布显示报告当前性、硬/软 Finding、归属、影响和修复入口，而不是只显示 Workflow 门禁摘要；
- 用户点击“交给 AI 修复”后显式重访对应阶段、导航到对应工作台并启动既有 Stage Agent Run；
- AI 只能产生现有 Story/Plot Stage Candidate；用户仍须在目标工作台审阅、采用或拒绝；
- 正式版本变化后旧验证报告显示历史/已过期，用户返回验证阶段重新生成报告；
- 公共 Contract、Protocol、Kernel、Renderer、测试、模块文档与 Task Spec 同步更新。

## 5. Out of scope

- AI 自动采用修复、自动完成阶段或自动重跑验证；
- 新建第二套 Repair Candidate、万能 CRUD、直接更新 ValidationReport 或覆盖正式事实；
- 改写 Plot 领域诊断规则、增加新的连续性算法；
- 剧本正文生成、导演分镜或媒体生产；
- TASK-0085 的 8/8、Script Handoff、重启和全仓最终验收。

## 6. Architecture constraints

- ValidationReport 是确定性且不可变的检查快照；remediation 是报告内容的一部分，不是执行状态或第二事实真源；
- 修复路由由 Kernel 根据 Finding code/ownerKind 生成，Renderer 不复制领域映射规则；
- 点击修复只能组合既有 Workflow Activate 与 Stage Agent Start 能力；Agent Host 不获得 Finalization Command 或正式写权限；
- 修复指令必须包含报告、Finding code、owner 与保持范围，禁止模型借修复扩大到未要求变化的内容；
- Candidate 采用仍由拥有模块复验 base Version、Schema 与领域约束；旧 ValidationReport 通过正式坐标自然变 stale；
- 历史报告读取必须兼容没有 remediation 字段的旧 JSON，并在可信 Kernel 边界确定性补全。

## 7. Acceptance criteria

- [x] Given 当前验证报告包含任意 Finding，Then 每条 Finding 都有 Kernel 生成的目标修复阶段、可执行指令和事实归属；
- [x] Given 用户在验证工作台点击修复，Then 应用重访并打开正确的专业工作台，自动提交一次受限自然语言修订；
- [x] Given 修复 Agent 成功，Then 只产生既有类型的 pending Candidate，不改变正式 Story Graph、PlotPlan、ValidationReport 或 Workflow Completion；
- [x] Given 用户采用修复 Candidate，Then 拥有模块创建新正式版本，旧报告显示为已过期且不能用于 Script Handoff；
- [x] Given 用户重新进入验证并运行检查，Then 发布新不可变报告，旧报告仍保留且新报告基于当前 StoryBaseline/PlotPlan；
- [x] Given 旧项目报告 JSON 没有 remediation，Then Query 仍可读取并确定性生成修复入口，不修改旧行；
- [x] Contract、Protocol、类型、Lint、定向测试与桌面真实 DeepSeek 修复验证通过。

## 8. Allowed changes

- `packages/contracts` 的 Story Finalization 公共契约与 Protocol；
- Kernel Narrative Finalization 服务、兼容读取和相关测试；
- Plot Stage Context 的有界 Narrative 投影与“首版/修订”提示规则，确保成熟项目的修复请求不超过 Agent Runtime 上限且不删除既有 Scene/Beat；
- Desktop Main/Preload 既有具名能力的类型同步、Renderer 验证工作台、导航与样式；
- Narrative 模块文档、本 Task Spec。

## 9. Forbidden changes

- 不修改旧 migration、历史报告行、正式 PlotPlan/Story Graph 历史；
- 不向 Renderer 暴露数据库、密钥、通用 IPC、Shell 或文件系统；
- 不让 Agent 自动 Adopt、Complete Stage、重跑验证或创建 Script Handoff；
- 不提交项目数据库、凭据、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：Finding 到 remediation 的 Kernel 路由、稳定指令、旧报告兼容补全；
- 契约/集成测试：报告发布/读取、修复 Run 仍受 Stage Gate 约束、采用后报告 stale、重新验证形成新版本；
- Renderer 测试：Finding 展示、修复回调、目标阶段导航和失败提示；
- 类型与静态检查：受影响文件格式化、`pnpm lint`、`pnpm typecheck`；
- 人工验收：在《雾灯》运行真实验证，至少将一条 Finding 交给 DeepSeek，审阅采用并重新验证。

## 11. Data, security and migration

- 数据变更：无新表；新报告 `findings_json` 保存 remediation；旧 JSON 在 Repository 读取边界按 code/owner 确定性补全；
- 权限/隐私影响：修复仍遵守项目隐私、全局 Provider 设置与既有最小 ContextPolicy；不记录 API Key；
- 回退方案：旧应用会忽略新 JSON 的额外字段风险取决于严格 Schema，因此 Protocol 与应用需同步发布；正式故事与剧情版本不受影响。

## 12. Open questions

None。

## 13. Completion evidence

- Protocol 升级至 v35；每条 Finding 保存稳定的 `remediation.stageId` 与受限自然语言指令，旧报告在 Repository 读取边界确定性补全。
- 验证主画布支持当前性、严重度、事实归属、修复位置、一键交给对应 Agent、重新验证与 Script Handoff 门禁。
- 《雾灯》真实 DeepSeek 验收：从报告 v1 的 `related_to` 与 `possesses` 硬阻塞进入人物与世界 Agent；拒绝会保留冲突的候选，分别采用 2 条与 1 条 assertion termination 的最小修复；Story Baseline 从 v36 更新至 v38，旧报告均显示过期，新报告不再包含两条 Story Graph 冲突。
- 真实运行暴露 Plot Stage 用户提示达到 62,907 字符、超过 Runtime 60,000 上限；改为对剧情所需实体/事实/事件/冲突做有界投影，并明确已有 PlotPlan 修订不得套用首版 1 Scene/Beat 限制。
- 自动验证：`pnpm lint`、`pnpm typecheck`、Finalization Contract/Unit/Integration 与 Renderer 定向测试、Plot Context Compiler 回归测试均通过。
