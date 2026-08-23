# TASK-0029 分镜工作台、镜头连续性与工作流编排架构设计

状态：Done

## 1. Goal

建立以镜头生产合同为核心的分镜架构，使导演方案能够被拆解、连续性校验、局部迭代、多工作流执行、评审采用并稳定交接给素材、音频和剪辑模块。

## 2. Source requirements

- RPD 章节或需求 ID：分镜设计、图片/视频生成、ComfyUI 多工作流、反复生成、配音剪辑交接；
- Accepted ADR：ADR-0004、ADR-0005、ADR-0007、ADR-0009、ADR-0010、ADR-0012、ADR-0013、ADR-0015、ADR-0016；
- 模块文档：`directing-knowledge-and-learning.md`、`media-production-and-delivery.md`、`modular-content-production-system.md`、`generative-iteration-and-review.md`、`process-model.md`、`data-and-truth-model.md`；
- 关联 Issue/Task：TASK-0024、TASK-0028；用户要求在深度调研后基于 NarrativeOS 形成正式方案。

## 3. Context

当前架构已建立从戏剧分析、场面调度和 Coverage 到 ShotPlan 的导演链，也明确 ComfyUI 只是 Execution 工具。但是尚缺少可实施的镜头卡生产合同、镜头/序列/版本身份、连续性输入输出状态、跨镜头检查、分镜工作台交互、多工作流能力路由、批量生成与局部重生、镜头级评审采用、Timeline 交接和故障恢复模型。若直接把外部 Workflow JSON 当镜头模型，将导致镜头语义依赖节点图，连续性无法解释，工作流升级会破坏项目历史。

### 3.1 上游设计就绪检查

- [x] Narrative Scene/Beat、Production Shot/ShotPlan、Storyboard/Previs Candidate、ShotAsset 和 TimelineClip 身份保持分离；
- [x] Production Storyboard、Media、Audio、Post、Execution 和 Library 的事实所有者与唯一写入路径明确；
- [x] Shot、ShotSequence、ShotPlan、Continuity、Workflow Profile/Binding、Candidate、Adoption 与 StoryboardRelease 的身份/版本边界需在本任务固化；
- [x] 原作/目标叙事与镜头实现隔离；ShotPlan 只能引用锁定 ScriptSceneVersion，不能创建第二剧情真源；
- [x] 不修改现有运行时 Schema；未来通过不可变版本、显式 Binding、适配器升级和旧 Workflow Snapshot 保留兼容；
- [x] 已纳入 Prompt、上下文、本地检索、视觉圣经、媒体生产、Audio、Post、ComfyUI 与影响传播；
- [x] 需要新增 ADR 固化镜头生产合同、连续性账本和能力驱动工作流路由。

## 4. In scope

- 调研专业分镜、Shot/Coverage、预演、场记连续性、编辑时间线交换、制作资产版本和 ComfyUI 工作流/API；
- 定义 Shot、ShotPlanVersion、ShotSequenceVersion 与序列条目的稳定身份、时间和版本语义；
- 定义镜头卡字段组、锁定维度、依赖、状态机、排序/重排和局部采用；
- 定义连续性维度、输入/输出 State、Obligation、Transition、Ledger 投影、Finding 和有意偏离；
- 定义 StoryboardFrame、Blocking/Camera Previs、Animatic、Techvis、Take 与 TimelineClip 的边界；
- 定义 GenerationIntent 到 CapabilityRequirement、Workflow Profile/Binding、参数编译、执行、输出槽位、Candidate 与 Adoption 的链路；
- 定义多工作流筛选/排序/回退、批量/跨镜头生成、幂等、种子、模型/节点版本和不可复现声明；
- 定义分镜工作台的场景/镜头导航、镜头卡、连续性面板、候选比较、批注、局部重生、发布门禁与恢复；
- 同步索引、领域所有权、数据真源、导演知识、媒体生产、过程与模块架构。

## 5. Out of scope

- 实现数据库、领域命令、IPC、UI、ComfyUI Adapter、规则或测试代码；
- 规定具体前端视觉稿、节点图、模型下载方式或内置工作流内容；
- 让 Storyboard 拥有最终媒体、Voice/Audio、EditTimeline、Provider Job 或模型缓存；
- 自动修复 Narrative 正典、自动采用生成结果或根据评分自动发布；
- 构建通用节点编辑器、完整 NLE、3D DCC 或 ComfyUI 替代品。

## 6. Architecture constraints

- ShotPlan 是面向业务的不可变生产合同；ComfyUI Workflow JSON 是 Execution 的可执行实现，两者通过版本化映射隔离；
- 连续性账本是从锁定 Narrative、Look、Staging、ShotPlan 和采用结果构建的可解释投影，不创建第二套人物/场景真源；
- 所有长任务读取不可变 OperationInputSnapshot，Execution success 只产生已技术校验输出；
- 镜头候选必须关联合同、输入槽、输出槽、Prompt、Workflow/模型、Seed/参数、Attempt 和 Artifact Provenance；
- 硬能力过滤与软排序分离；无兼容工作流时返回可操作缺口，不猜参数或静默降级；
- 批量生成只共享锁定上下文/参考，不共享可变正式对象；单镜头失败、取消和重生不能覆盖其他已采用镜头；
- 通过稳定 ID、Version、Release 和时间 Anchor 与 Audio/Post 交接，不依赖 UI 顺序或自由文本引用。

## 7. Acceptance criteria

- [x] 架构明确 Scene、Shot、ShotPlan、SequenceItem、Storyboard/Previs、Take、ShotAsset 和 TimelineClip 的身份关系；
- [x] 镜头生产合同覆盖叙事、调度、摄影、连续性、时间、声音、视觉、生成、权利和锁定字段；
- [x] 连续性系统定义来源、维度、入/出状态、跨镜头 Obligations、Unknown、Finding、偏离和影响传播；
- [x] ComfyUI/Provider 路由定义 Capability、Profile、Binding、参数编译、输出槽、硬筛选、排序、回退和 Provenance；
- [x] 支持单镜头、选择集、场景批量和跨镜头一致性生成，同时保持独立 Candidate/Adoption；
- [x] 工作台定义可恢复草稿、镜头重排、锁定/重生、候选对比、批注、规则/连续性面板和 Release 门禁；
- [x] Timeline/OTIO 等交换格式只作为导入导出/派生交换，不成为项目真源；
- [x] ADR 明确拒绝 Workflow JSON 领域化、万能 Shot Asset 和覆盖式再生成；
- [x] 文档包含权威研究来源，并区分标准能力、制作实践与 NarrativeOS 决策；
- [x] 相邻架构和索引不存在所有权、状态或 Release 冲突。

## 8. Allowed changes

- 允许修改：`docs/architecture/`、`docs/adr/`、`docs/tasks/`、`docs/INDEX.md`；
- 允许新增：一个分镜/连续性/工作流架构文档、一个 ADR 和本 Task Spec。

## 9. Forbidden changes

- 不允许修改：运行时代码、数据库、公共 Contract、migration、TASK-0027、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新依赖、外部写入、ComfyUI 节点直达领域写入、通用 CRUD/IPC、自动采用或不可回滚历史覆盖。

## 10. Validation

- 单元测试：不适用，纯设计任务；
- 契约/集成测试：不适用，纯设计任务；
- 类型与静态检查：不适用；执行文档路径检查和 `git diff --check`；
- 构建或冒烟测试：不适用，未修改代码；
- 人工验收：逐项检查身份、所有权、镜头状态、连续性、工作流路由、故障恢复、交接和研究证据。

## 11. Data, security and migration

- 数据变更：None；仅定义未来 Schema、版本与迁移约束；
- 权限/隐私影响：Workflow/Provider 必须遵守锁定 Policy，参考图、原作、人物/声音和 Prompt 不得越过批准的数据作用域；
- 回退方案：文档提交可整体回退；未来项目通过旧 ShotPlan/Workflow/Profile/Release 重绑定与历史保留恢复。

## 12. Open questions

None。具体首期 Workflow 数量、节点映射、UI 视觉稿和 Schema 字段拆分留给后续实现 Task，但必须遵守本设计合同。

## 13. Completion evidence

- 修改摘要：新增 Accepted 分镜/镜头连续性/工作流架构与 ADR-0017，并同步索引、导演知识、领域地图、数据真源、模块生产、生成评审、媒体生产和过程模型；
- 验收映射：架构第 3–18 节分别覆盖身份、镜头合同、状态、连续性、Panel/预演、Workflow Profile/路由、批量/一体化、评审、工作台、NLE 交接、故障、安全、命令、Release 与路线；
- 执行的验证及结果：`git diff --check` 通过；新 ADR 相对架构路径存在；索引、相邻架构关键词和所有权引用检查通过；最终暂存文件清单人工检查未纳入 TASK-0027 或其他运行时代码；
- 未执行验证和原因：未运行代码测试、类型检查和构建，因为本任务只修改 Markdown 架构文档；外部权威来源在调研中打开或由搜索结果验证；
- 已知限制：首期 Workflow 数量、逻辑槽 Schema、连续性规则集、数据库表和 UI 视觉稿留给后续实现 Task；OTIO/AAF/XML 往返可能有损；不承诺生成位级复现；
- Commit：Task Spec 为 `52c9387`；完成设计见本任务完成提交。
