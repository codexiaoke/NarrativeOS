# TASK-0024 设计模块化内容生产系统

状态：Done

## 1. Goal

形成一套可扩展、可维护且可被后续纵向切片直接采用的 Accepted 架构，定义从立项、故事与剧本、视觉开发、分镜、素材、音频、剪辑到质检交付的模块边界、版本交接、生成迭代和影响分析规则。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 中工作室、故事、制作、资产、执行、交付与发布范围；
- Accepted ADR：ADR-0004、ADR-0005、ADR-0006、ADR-0007、ADR-0008、ADR-0009、ADR-0010、ADR-0011；
- 模块文档：`docs/architecture/system-overview.md`、`domain-map.md`、`data-and-truth-model.md`、`process-model.md`、`narrative-design-and-memory.md`；
- 关联 Issue/Task：TASK-0016、TASK-0022、TASK-0023。

## 3. Context

现有架构已经确定八个 Bounded Context、格式中立 Narrative、时态/认知记忆、Prompt Library、Agent 隔离和耐久执行。现在需要避免把剧本、妆造、分镜、生成、配音和剪辑堆成一个万能模块，同时保证用户可以在统一系统内连续创作、反复生成、比较候选、局部采用并追踪下游影响。

## 4. In scope

- 产品工作区到既有 Bounded Context 的映射和内部模块所有权；
- Story Bible 首期实体、关系、时态事实、角色认知、戏剧义务和剧情契约；
- DeliveryBrief、Script、VisualBible、Storyboard、ProductionAsset、Audio、MasterTimeline 与 Deliverable Release 契约；
- 工作对象、候选、Release 和依赖新鲜度的状态机；
- 版本依赖、ChangeSet、ImpactAssessment、stale 与局部重做规则；
- 分层 Prompt、GenerationRun/Attempt、CandidateVariant、RevisionDirective、比较与局部采用；
- 视觉开发、镜头/Take/Clip、角色声音、配音、字幕、时间线和质检边界；
- 模型/工作流执行、资产复用、协作审批、归档恢复和反馈闭环的架构约束；
- 分阶段实施顺序、测试指标和重新评估条件。

## 5. Out of scope

- TypeScript、数据库迁移、IPC、UI 或 Worker 实现；
- 引入模型、媒体、时间线、图或队列依赖；
- 下载模型、执行生成或建立质量数据集；
- 修改 RPD、当前已提交迁移或其他会话的未跟踪文件；
- 把内部模块立即拆成独立进程、数据库或服务。

## 6. Architecture constraints

- 保持 ADR-0004 的八个 Bounded Context；产品工作区和内部模块不自动成为新上下文；
- 正式写入经过 Kernel Command Bus；跨上下文不共享可变实体或直接访问表；
- 下游只锁定不可变 Version、Snapshot 或 Release，不在长任务中读取“最新”；
- AI、检索、生成和执行结果只形成 Proposal/Candidate，显式采用后才进入业务版本；
- 大文件进入 Artifact Store；图、FTS、向量、影响图和缓存均为可重建投影；
- 外部生成、FFmpeg、索引和导出复用 DurableOperation，不在 Renderer/Main/领域事务中执行。

## 7. Acceptance criteria

- [x] 每个产品工作区具有唯一事实拥有者、输入 Release、输出 Release 和禁止事项；
- [x] Story Bible P0 对象、关系、Assertion、事件、认知、披露、义务和剧情契约具有稳定语义；
- [x] Release 是不可变类型化清单，与内容 Version、工作状态和派生 stale 状态明确分离；
- [x] 上游变更可通过版本依赖和 ImpactAssessment 精确定位下游影响，不全量级联重做；
- [x] 技术重试与创意重新生成、候选与正式版本、整体与局部采用具有稳定语义；
- [x] 剧本、视觉、Scene/Shot/Take/Clip、对白/配音、字幕/时间线身份不会重复或混淆；
- [x] 权限、权利、隐私、资源预算、审批、归档和故障恢复贯穿生产链；
- [x] 架构提供 P0/P1/P2 交付顺序和可度量验证指标；
- [x] 现有架构入口、领域地图、数据真源和进程模型同步且无冲突。

## 8. Allowed changes

- 允许修改的目录、包或契约：`docs/`；
- 允许新增的文件类型：Markdown 架构、ADR 和 Task 文档。

## 9. Forbidden changes

- 不允许修改的区域：应用代码、测试、Schema、依赖、RPD 和未跟踪的其他会话文件；
- 不允许引入的依赖或行为：微服务拆分、跨模块共享表、通用 CRUD/IPC、第二事实真源、自动采用模型输出。

## 10. Validation

- 单元测试：Not applicable，纯架构文档；
- 契约/集成测试：Not applicable，未改变运行时契约；
- 类型与静态检查：目标文档 Prettier、相对链接和 `git diff --check`；
- 构建或冒烟测试：Not applicable，未改变构建输入；
- 人工验收：逐模块检查所有权、交付、状态、故障、扩展点和现有 ADR 一致性。

## 11. Data, security and migration

- 数据变更：None；后续实现必须按模块建立独立迁移和兼容策略；
- 权限/隐私影响：设计必须锁定 Rights/Policy Snapshot，保持项目隐私模式和本地优先；
- 回退方案：Task Spec Commit 和架构 Commit 可独立回退，不涉及业务数据。

## 12. Open questions

- 首期 UI 组件、媒体 Runtime 和模型 Provider 的具体选择不在本设计中决定；
- 质量阈值由后续中文叙事与媒体基准 Task 校准；
- 多设备实时协作达到真实需求前不拆远端服务。

## 13. Completion evidence

- 修改摘要：新增首期 Narrative 本体/剧情契约、模块化内容生产、生成迭代/评审、媒体生产/交付四份架构文档和 ADR-0012/0013；同步文档索引、系统总览、领域地图、数据真源和进程模型；
- 验收映射：本体文档覆盖 Story Bible P0；模块化生产文档覆盖所有权、Release、状态和影响；生成文档覆盖 Prompt、Run/Attempt/Candidate/Revision/Adoption；媒体文档覆盖视觉、Shot/Take/Clip、Voice/Subtitle/Timeline、QC、执行、协作和归档；
- 执行的验证及结果：12 份目标文档 Prettier 检查通过；12 份目标文档中的 107 个 Markdown 文档引用唯一解析通过；`pnpm lint` 通过；`git diff --check` 通过；人工核对 ADR-0004/0005/0006/0007/0008/0009/0010/0011 的所有权、真源、进程和版本约束无冲突；
- 未执行验证和原因：未运行类型检查、单元测试、构建或桌面冒烟，因为本任务只修改 Markdown，不改变 TypeScript、Schema、契约、依赖或构建输入；未运行模型/媒体质量基准，因为阈值与 Runtime Spike 属于后续实现任务；
- 已知限制：具体 UI 组件、媒体 Runtime/Provider、质量阈值、多设备协作协议和行业交换格式仍需相应纵向切片在既定 Port/Release 边界内决定；
- Commit：`2f24be2`（Task Spec）；架构完成 Commit 以 Git 历史为准。
