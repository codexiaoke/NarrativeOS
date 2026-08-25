# TASK-0072 Creative Setting Workbench Redesign

状态：Completed

## 1. Goal

把现有“创作设定”从模式、正典、分类和本体四张孤立说明页，重构为可理解、可操作的阶段工作台：左侧定位阶段成果，中间集中展示原始创作描述、AI 分析、真实交付约束、研究计划、待确认问题和分类候选，右侧继续使用持久化自然语言 Q&A。

## 2. Scope

- 只修改 `creative_brief` 阶段；不调整后续故事阶段名称、顺序或领域行为；
- 复用现有 Delivery Classification、Narrative Classification、Ontology、Creative Brief Conversation 与 Candidate/Adoption 真源；
- 扩展 Creative Brief Candidate 的可选结构化分析，包含创作体验、受众描述、创作优先级、保留项、排除项、生产约束和待调研问题；
- 新 Agent Run 必须输出结构化分析；历史 Candidate 仍可读取并使用降级展示；
- 调研问题只表示需要进一步研究的计划，不伪造来源、研究结论或完成状态；
- 候选仍需用户显式采用，且采用只创建正式 Target Narrative Classification Version，不写入 Story Bible。

## 3. User workflow

1. 用户在右侧用自然语言描述创作想法；
2. AI 分析意图，生成结构化创作简报、待调研问题、待确认问题和 Target Narrative Classification 候选；
3. 中间主区域同时展示原始用户表达、AI 理解、交付事实、约束、研究计划和候选差异；
4. 用户继续对话修订，或显式采用/拒绝候选；
5. 只有正式 Target Narrative Classification 满足现有门禁后，用户才能确认创作设定并进入故事核心。

## 4. Acceptance criteria

- [x] 创作设定左侧使用“创作简报、交付目标、调研与澄清、故事分类、事实边界”导航，不再要求用户理解四个底层概念后才能开始；
- [x] 中间默认页展示项目真实数据，不包含示例故事、伪造研究来源或静态成功状态；
- [x] 第一条用户消息作为原始创作描述展示，并明确不会被 AI 回复覆盖；
- [x] 新 Candidate 能携带结构化创作分析和研究问题，历史 Candidate 缺少新字段时安全降级；
- [x] 交付形态与 Target Narrative Classification 分开展示，不从 Delivery 值暗推时代、题材、场域或视觉风格；
- [x] 待调研问题明确显示为“待调研”，不能伪装成已完成研究；
- [x] Pending Candidate 在中间可查看、采用或拒绝；右侧聊天不自动采用；
- [x] 模式、Source/Target Canon 与 Ontology 约束合并到“事实边界”页，架构边界保持不变；
- [x] Renderer、Contracts 和 Creative Brief Agent 回归测试通过。

## 5. Out of scope

- 外部搜索 Provider、网页抓取、来源快照、Research Dossier 与引用验证；
- 新建正式 Creative Brief Version 聚合或改变 Story Workflow 完成门禁；
- 背景与世界、故事核心、人物关系、故事大纲、剧情与场景的重新设计；
- AI 自动采用候选、自动完成阶段或写入 Story Bible。

## 6. Architecture and compatibility

- Candidate 新字段在跨进程 Schema 中保持可选，以读取 TASK-0069/0070 已保存的历史 Candidate；
- 新版 Output Tool 和 Prompt 要求新 Run 产生完整结构化分析；
- Candidate JSON 继续使用现有持久化表，不新增或修改 migration；
- 公共跨进程契约升级 Protocol 版本，Main/Preload/Kernel 同步编译；
- Renderer 只展示 Query 返回的数据，不访问 SQLite、密钥或外部网络。

## 7. Validation

- Contracts：新结构上限、严格字段和历史 Candidate 降级；
- Kernel：Output Tool、Prompt 与格式化消息包含新的分析语义；
- Renderer：真实原始消息、交付事实、研究计划、待确认问题、候选评审和事实边界；
- 运行受影响测试、tracked Prettier、lint、typecheck 和 Desktop build/package 中适用的检查。

## 8. Completion evidence

- 完成日期：2026-08-25；
- 修改摘要：重构 `creative_brief` 左侧导航与中间主区域；新增结构化 Creative Brief Analysis 和待调研计划；新版 Output Tool 强制新 Run 返回完整分析，历史 Candidate 使用可选字段安全降级；Prompt/Preset 升级到 v2，公共 Protocol 升级到 v25；
- 自动验证：受影响测试 16/16 通过；`pnpm lint`、`pnpm typecheck`、全量 `pnpm test`（84 files / 335 tests）、`pnpm package`、`pnpm smoke` 与本次受控文件 Prettier 检查通过；
- 桌面验证：在正在运行的 Electron 开发窗口只读检查创作简报、交付目标、调研与澄清、故事分类、事实边界五个页面，历史 v1 Candidate 降级展示与真实项目数据均正常；未执行发送、采用、保存或工作流完成操作；
- 说明：全仓 `pnpm format:check` 仅因用户保留的未跟踪文件 `NarrativeOS_功能需求明细.md` 未格式化而失败，该文件不属于本任务且未修改。
