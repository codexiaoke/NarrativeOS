# TASK-0028 导演知识库、规则评估与受治理学习架构设计

状态：Done

## 1. Goal

建立可验证、可解释、可版本化的导演知识体系，使 Narrative 的故事事实能够被稳定转换为场面调度、镜头、剪辑与声音意图，并让项目经验只能通过评估和人工发布改进正式知识。

## 2. Source requirements

- RPD 章节或需求 ID：剧本设计、分镜设计、图片/视频生成、持续学习与系统化生产；
- Accepted ADR：ADR-0004、ADR-0005、ADR-0006、ADR-0009、ADR-0010、ADR-0011、ADR-0012、ADR-0013、ADR-0015；
- 模块文档：`narrative-design-and-memory.md`、`modular-content-production-system.md`、`generative-iteration-and-review.md`、`media-production-and-delivery.md`、`data-and-truth-model.md`；
- 关联 Issue/Task：TASK-0022、TASK-0024、TASK-0025；用户已确认导演规则知识库需从每个作品中进步，并允许后台学习。

## 3. Context

现有架构已明确 Narrative、Production、Execution、Library 与 Distribution & Intelligence 的边界，也规定 AI 和 ComfyUI 只产生候选。但是 Storyboard 尚缺少从戏剧分析到场面调度、覆盖设计、镜头、剪辑和声音意图的正式模型；“导演规则知识库”和“后台学习”也尚未定义事实所有者、版本、证据、评估、发布、回滚及隐私边界。若直接把经验写回 Prompt 或规则，会把创作偏好误当客观规律，并引入反馈偏差、灾难性遗忘和不可追踪变化。

### 3.1 上游设计就绪检查

- [x] 描述性电影术语、规范性规则、项目创作意图、项目事实和观众效果假设已拆成不同概念；
- [x] Narrative、Production Storyboard、Library、Distribution & Intelligence、Execution 的事实所有者和唯一写入边界明确；
- [x] 术语、规则包、评估套件、项目导演方案、经验数据集和学习运行均使用稳定身份与不可变 Release/Version；
- [x] 原作/目标叙事/具体导演实现保持隔离，导演层不能直接改写故事正典；
- [x] 本任务仅设计新架构，不迁移现有运行时数据；未来采用显式绑定、可回滚 Release 和旧版本保留策略；
- [x] 已评估其对 Prompt、上下文编译、本地检索、分镜、媒体、音频、剪辑、ComfyUI 和交付的影响；
- [x] 需要新增 Accepted ADR 固化“版本化知识 + 受治理学习 + 禁止在线自修改”的跨模块决策。

## 4. In scope

- 调研导演、摄影、剪辑、声音、预演、观众认知、电影本体、决策规则和持续学习治理；
- 定义电影术语本体、导演规则包、受限规则 DSL、优先级、冲突、解释和有意偏离机制；
- 定义从剧本场景到调度、覆盖、镜头、剪辑、声音、分镜/预演和 Storyboard Release 的生产链；
- 定义导演评估实验室、测试案例、指标、回放、对照、发布门禁和回滚；
- 定义项目决策记录、项目复盘、经验作用域、数据集 Release、学习运行和规则/偏好提案；
- 定义后台运行、资源预算、隐私、权利、可撤回和本地嵌入模型边界；
- 更新相关架构入口、领域所有权、真源模型、模块表和生成式评审规则。

## 5. Out of scope

- 实现数据库 Schema、领域命令、规则引擎、学习算法、UI 或后台 Worker；
- 训练、微调或自动部署任何模型；
- 规定唯一镜头语言、把艺术偏好固化为全局硬规则，或建立单一“导演质量总分”；
- 让 ComfyUI、Provider、Agent、向量索引或学习任务拥有项目事实；
- 自动采用 AI/学习输出，或直接修改 Narrative、Production、Library Release。

## 6. Architecture constraints

- Narrative 继续拥有故事、场景、Beat、角色认知、剧情契约和高潮义务；导演层只能引用锁定版本或提交 ScriptChangeProposal；
- Production Storyboard 拥有项目导演分析、调度、覆盖、镜头、剪辑/声音规划和规则评估；
- 跨项目正式知识由 Library 以不可变 Release 发布；经验数据和学习/评估由 Distribution & Intelligence 治理；Execution 只执行后台与外部工具任务；
- 规则必须声明适用范围、证据、置信与可覆盖性，采用三值条件和可解释结果，不允许运行任意脚本；
- 后台学习只能生成 Proposal/Candidate，必须经过锁定数据集、评估、人工审核、发布和项目显式绑定；
- `bge-small-zh-v1.5` 仅用于本地文本检索，不充当规则判定器、质量裁判或媒体模型；
- 导入作品、媒体、嵌入、评语和个人偏好默认项目隔离，跨项目学习需要明确作用域和权利依据。

## 7. Acceptance criteria

- [x] 架构文档明确至少五类知识/事实的身份、版本、所有者、引用和发布边界；
- [x] 导演生产链覆盖戏剧分析、场面调度、覆盖、镜头、剪辑、声音、分镜/预演、规则评估和 Release；
- [x] 规则模型覆盖硬约束、领域不变量、诊断、建议与排序特征，并定义冲突、Unknown、解释和有意偏离；
- [x] 学习闭环记录完整候选暴露集和偏差因素，不把采用、点击或保留率直接解释为因果质量；
- [x] 评估实验室支持确定性测试、历史回放、反例、成对评审与受控实验，并禁止用单一总分掩盖失败；
- [x] 后台学习具备资源、隐私、权利、暂停、取消、恢复、回滚和通知边界；
- [x] ADR 明确为何拒绝固定导演公式、在线自修改和默认持续微调；
- [x] `docs/INDEX.md` 及相邻架构文档能导航到新设计且不存在所有权冲突；
- [x] 文档包含可追溯的权威研究来源，并区分证据、推论和项目决策。

## 8. Allowed changes

- 允许修改：`docs/architecture/`、`docs/adr/`、`docs/tasks/`、`docs/INDEX.md`；
- 允许新增：一个导演知识与学习架构文档、一个 ADR 和本 Task Spec。

## 9. Forbidden changes

- 不允许修改：运行时代码、数据库、公共 Contract、现有 migration、`.codegraph/`、`NarrativeOS_功能需求明细.md` 和 TASK-0027；
- 不允许引入：新依赖、RDF/OWL 运行时、任意脚本规则、在线自动训练、自动发布或跨项目默认采集。

## 10. Validation

- 单元测试：不适用，纯设计任务；
- 契约/集成测试：不适用，纯设计任务；
- 类型与静态检查：不适用；执行 Markdown 链接/路径检查与 `git diff --check`；
- 构建或冒烟测试：不适用，未修改代码；
- 人工验收：检查领域所有权、Release 图、规则优先级、学习门禁和研究证据是否闭环。

## 11. Data, security and migration

- 数据变更：None；仅定义未来数据模型和迁移约束；
- 权限/隐私影响：设计中必须覆盖导入作品权利、反馈/偏好同意、项目隔离、跨项目发布、撤回及派生数据处理；
- 回退方案：架构提交可整体回退；已发布知识未来通过旧 Release 重绑定回滚，不覆盖历史版本。

## 12. Open questions

None。具体内置词表规模、规则数量、评估样本与学习算法留给后续实现 Task，必须服从本设计的所有权和发布门禁。

## 13. Completion evidence

- 修改摘要：新增 Accepted 导演知识与学习架构、ADR-0016，并同步文档索引、领域地图、数据真源、模块生产、媒体生产和生成评审边界；
- 验收映射：架构第 3–15 节分别覆盖所有权、本体、规则、导演链、评审、评估实验室、经验、后台学习、隐私、影响、命令与路线；ADR 固化跨模块决策；
- 执行的验证及结果：`git diff --check` 通过；新 ADR 的相对架构路径存在；索引、所有权和相邻文档的关键词/引用检查通过；最终 diff 人工检查未纳入其他任务代码；
- 未执行验证和原因：未运行代码测试、类型检查和构建，因为本任务只修改 Markdown 架构文档；外部来源可用性已在调研时验证；
- 已知限制：首期词表规模、规则内容、评估样本、Schema 和学习算法仍需后续实现 Task；P0/P1 明确不包含模型微调；
- Commit：Task Spec 为 `1ed2d31`；完成设计见本任务完成提交。
