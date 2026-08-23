# ADR-0011 角色认知记忆与本地混合检索

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0022
- 替代：None
- 被替代：None

## Context

长篇生成仅把更多文本塞入模型上下文，无法稳定回答“角色此刻知道什么”“观众已经看到什么”“当前分支有哪些未兑现承诺”。单独使用向量相似度也无法保证时间、因果、权限和正典范围正确。

ADR-0006 已规定 StoryAssertion、时态图和版本化本体；ADR-0007 已规定 Context Compiler 和不可变 ContextSnapshot；ADR-0008 已隔离 Agent Host。现在需要决定角色认知、记忆层、本地嵌入和向量索引如何落在这些边界内。

## Decision drivers

- 正确性：防止未来知识泄漏、错误信念丢失和正典/分支混用；
- 安全与隐私：原稿和嵌入默认不离开本机，检索遵守权限；
- 可靠性与恢复：索引可删可重建，不能成为事实真源；
- 开发与维护成本：复用 SQLite 运维能力并隔离不稳定扩展；
- 性能与资源：小型中文模型可在普通本地设备运行；
- 兼容性与演进：模型、分块和向量引擎可以版本化替换。

## Options considered

### Option A：只使用长上下文

实现最简单，但成本和延迟随文本增长，相关事实容易被淹没，也没有角色/观众信息边界。

### Option B：只使用本地向量数据库

语义召回有效，但相似度不等于事实有效性，无法可靠处理时间、因果、精确状态、权限和否定条件。

### Option C：独立“记忆数据库”作为 AI 真源

查询方便，但会与 Story Bible 形成双真源；摘要和嵌入漂移后难以审计。

### Option D：正式事实之上的认知模型 + 本地混合派生检索

保留单一真源，精确查询、FTS、图和向量各自解决擅长问题；代价是需要 Context Compiler、融合策略、版本和评测集。

## Decision

采用 Option D：

1. World Truth、Character Epistemic State、Audience Disclosure State 和 Information Release Plan 分层保存；
2. 角色认知使用版本化命题立场和导致变化的事件，不从当前世界状态临时猜测；P0 支持一阶认知，P1 支持高阶信念；
3. 记忆层是查询/组合门面，不是新的事实上下文；Canonical、Episodic、Prospective、Decision Memory 均引用正式记录；
4. 每次检索必须携带 `NarrativeCursor`，至少包含正典范围、baseline、分支、世界时间、话语位置、输出形式、POV 和观众知识范围；
5. Context Compiler 按 T0 硬约束、T1 当前因果/义务、T2 最近文本、T3 远距语义回忆构造不可变 `ContextSnapshot`；
6. 检索组合精确状态、SQLite FTS/BM25、Graph/Causal Query 和本地向量召回，融合后再执行时间、分支、权限、审核状态和预算过滤；
7. 默认 EmbeddingProfile 使用 `BAAI/bge-small-zh-v1.5`，CLS pooling、L2 normalization 和模型建议的中文 query instruction；
8. 首选 `sqlite-vec`，但仅作为 `VectorIndexPort` 后的可替换 Adapter，向量保存在项目 `indexes/` 的独立派生数据库；
9. 嵌入和索引构建运行于受监督 `IndexerWorker` Utility Process；扩展仅从应用可信打包路径加载；
10. 生成后回检实际披露信息和状态变化，模型输出仍只形成 Proposal。

不采用统一绝对相似度阈值，不允许向量命中绕过正式事实、权限或审核过滤。

## Consequences

### Positive

- 能明确检查角色越权知识、提前泄密和错误信念一致性；
- 本地离线工作，原稿、嵌入和查询无需外发；
- 索引损坏或过期不影响正式事实写入与精确读取；
- 可独立替换嵌入模型、向量引擎、分块和融合策略。

### Negative

- 需要维护认知命题、披露契约和生成后抽取；
- 本地首次建索引会消耗 CPU/内存/磁盘并增加模型分发体积；
- 混合检索的质量依赖中文代表性评测，不能仅靠默认参数。

### Risks and mitigations

- `sqlite-vec` pre-v1 变更 → 通过 `VectorIndexPort`、独立 Schema 和重建机制隔离；
- Node 与模型参考实现向量不一致 → 固定 revision/tokenizer/pooling，建立金样本余弦误差测试；
- 不同配置向量混用 → `EmbeddingProfile` 进入索引身份，变化时建立新索引；
- 语义召回泄漏未来剧情 → 融合后强制 NarrativeCursor、时间和披露过滤；
- 索引构建拖慢 Kernel → 独立 Worker、限流、检查点和可取消 DurableOperation；
- 小模型召回不足 → 以 Recall@K/MRR 和剧情任务准确率评估后再决定升级模型。

## Implementation constraints

- `project.sqlite` 保存正式认知、披露、索引清单与 source version；向量值只存在可重建索引；
- 每条索引记录保存 source ID/version、内容哈希、正典、分支、时态、审核、权限、OntologyVersion、EmbeddingProfile 和 ChunkerVersion；
- T0/T1 由结构化 Query 提供，不得仅依靠向量相似度召回；
- `ContextSnapshot` 记录证据、过滤条件、权限、模型/索引版本、预算、截断原因和哈希；
- Renderer、Main 和 Agent Host 不直接加载 SQLite 扩展或模型文件；
- 模型缓存可以清理，重建必须可恢复；日志不得记录原始私密文本或完整 embedding；
- 详细契约与初始参数见 `../architecture/narrative-design-and-memory.md`。

## Validation

建立原创和小说改编的中文金样本，至少比较：

- A：仅长上下文；B：向量；C：混合检索 + 时态/因果约束；D：再加入角色/观众认知；
- 检索 Recall@K、MRR、证据覆盖、延迟、峰值内存和索引体积；
- 连续性冲突率、未来泄漏率、错误信念保持和“某场谁知道什么”准确率；
- 因果前置条件、伏笔兑现、高潮主动性与人工一致性/趣味性评价；
- 同一文本在参考实现与本地 Runtime 中的向量维度、归一化和相似度容差；
- 索引删除、损坏、模型升级、取消和重启后的降级与重建。

公开研究只作为方向证据，不能替代项目评测。研究与参考实现列表见架构文档第 10 节。

## Revisit conditions

- `bge-small-zh-v1.5` 在代表性数据上无法达到既定 Recall@K 或认知任务准确率；
- 本地资源消耗超过支持设备预算；
- `sqlite-vec` 稳定性或打包兼容性无法满足发布要求；
- 高阶角色认知需要专用推理引擎，现有 StoryAssertion 投影无法经济表达；
- 隐私策略允许并且用户明确选择云端检索，此时仍需保持本地默认与同等事实过滤。
