# TASK-0022 固化格式中立叙事、角色认知与本地记忆架构

状态：Done

## 1. Goal

形成一套可被后续实现会话直接采用的 Accepted 架构，覆盖原创/改编共用叙事核心、正典范围、剧情合理性、角色认知、观众披露、本地混合检索和角色妆造边界。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 中 Narrative、知识图谱、剧本与角色资产相关范围；
- Accepted ADR：ADR-0004、ADR-0005、ADR-0006、ADR-0007、ADR-0008、ADR-0009；
- 模块文档：`docs/architecture/domain-map.md`、`data-and-truth-model.md`、`process-model.md`；
- 关联 Issue/Task：None。

## 3. Context

设计会话需要把讨论结果保存为仓库权威文档，供另一实现会话按顺序落地。当前文档已决定时态图、本体、Context Compiler 和 Agent 隔离，但没有完整表达小说导入与原创剧本的统一模型，也没有固定认知记忆和本地向量方案。

## 4. In scope

- 格式中立叙事核心和 Source/Target Canon；
- 世界时间、话语顺序、分支与认知/披露模型；
- 场景、节拍、弧线和高潮契约；
- 本地 `bge-small-zh-v1.5` + 混合检索 + 可重建向量索引；
- Narrative 与 Production 之间的角色妆造边界；
- 公开研究、参考实现、评测指标和交付优先级；
- 相关架构入口与领域所有权同步。

## 5. Out of scope

- 数据库 Schema、迁移、Command/Query 和 UI 实现；
- 下载或打包嵌入模型；
- 引入 `sqlite-vec` 或任何生产依赖；
- 构建剧情评测数据集和运行模型基准；
- 修改当前项目创建向导。

## 6. Architecture constraints

- SQLite 正式领域记录是事实真源，图、FTS 和向量是派生索引；
- 所有正式写入经过 Kernel Command Bus；
- Agent 和索引 Worker 不得直写 Narrative 事实；
- 领域包不依赖 Electron、SQLite 或具体模型 Runtime；
- 来源、改编、生成、审核和采用保留不可变版本与 Provenance。

## 7. Acceptance criteria

- [x] 原创剧本与小说改编可由同一叙事核心表达，且来源正典与目标正典分离；
- [x] 角色认知、观众披露和生成可见信息有明确分层；
- [x] 剧情连续性硬约束与高潮/节奏软诊断有明确边界；
- [x] 本地嵌入模型、向量存储、进程隔离、版本和降级策略已决定；
- [x] 角色语义外观与实际妆造资产的领域所有权已决定；
- [x] 设计结论包含可测量指标、公开来源和重新评估条件；
- [x] 文档索引与现有 Accepted 架构保持一致。

## 8. Allowed changes

- 允许修改的目录、包或契约：`docs/`；
- 允许新增的文件类型：Markdown 架构、ADR 和 Task 文档。

## 9. Forbidden changes

- 不允许修改的区域：应用代码、测试、Schema、依赖和 RPD；
- 不允许引入的依赖或行为：任何 Runtime 或数据库依赖、外部写入、模型下载。

## 10. Validation

- 单元测试：Not applicable，纯文档变更；
- 契约/集成测试：Not applicable，未改变运行时契约；
- 类型与静态检查：执行仓库现有文档适用静态检查；
- 构建或冒烟测试：Not applicable，未改变构建输入；
- 人工验收：检查链接、文档状态、ADR 编号、架构交叉引用和最终 diff。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：架构要求原稿、嵌入和索引默认本地处理，并继承正式记录权限；
- 回退方案：回退本任务单一文档 Commit，不涉及数据迁移。

## 12. Open questions

- 首期中文评测集的规模、题材配比和通过阈值由独立 Task Spec 决定；
- `sqlite-vec` 的 Electron 打包兼容性需在引入依赖前完成 Spike；
- 视觉连续性进入哪个产品里程碑由 Production 路线图决定。

## 13. Completion evidence

- 修改摘要：新增叙事架构文档、ADR-0010、ADR-0011，并同步现有架构入口和所有权；
- 验收映射：见第 7 节；
- 执行的验证及结果：8 份目标文档 Prettier 检查通过；`git diff --check` 通过；8 份目标文档的相对 Markdown 链接解析检查通过；人工核对 ADR 编号、状态、交叉引用和领域所有权通过；
- 未执行验证和原因：未运行单元测试、类型检查、构建或桌面冒烟测试，因为本任务只修改 Markdown，不改变代码、契约、依赖或构建输入；模型效果基准和 Runtime Spike 属于后续实现任务；
- 已知限制：公开研究结果不能直接外推到 NarrativeOS 的中文本地模型；
- Commit：提交后回填会改变提交内容，最终 Commit ID 以 Git 历史为准。
