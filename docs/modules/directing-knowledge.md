# Directing Knowledge

状态：Accepted

本模块记录 TASK-0038 实现的版本化电影术语、受限导演规则和项目知识绑定。Library 拥有知识 Release；Workspace & Project 只拥有项目选择。导演方案、ShotPlan 与正式评估报告仍由后续 Production Storyboard 任务拥有。

## 1. 事实与版本边界

- `CinematicVocabularyRelease` 发布稳定 Concept ID、Concept Scheme、中文标签、定义、关系与来源。首期 `nos.cinematic.core:v1` 包含 8 个 Scheme、16 个 Concept，并以固定内容哈希拒绝静默修改；
- `DirectingRulePackRelease` 发布已校验的字段注册表与不可变规则集合。`nos.directing.foundation:v1` 和 `v2` 同时可读，v2 通过明确父 Release 表达演进；
- `DirectingKnowledgeBindingVersion` 锁定一个确切 Vocabulary Release 和 RulePack Release。升级、降级与回滚都追加 Version；不覆盖历史，也不自动跟随 latest；
- Vocabulary 只解释术语，Rule 只表达检查逻辑，Binding 只记录项目选择。三者均不写 Narrative 正典、Visual Bible 或 Storyboard 事实。

## 2. 受限 Rule DSL

规则条件是经过运行时校验的纯 AST，只允许读取注册字段并执行布尔组合、存在性和类型匹配的比较运算。发布/加载边界拒绝未知字段、类型不匹配、循环依赖、非法 Concept 关系及任意脚本、SQL、网络或文件系统能力。

Evaluator 对同一规范化输入、RulePack 与 Evaluator Version 生成相同输入哈希、顺序和逐条结果。逻辑保留 `true / false / unknown`，输出 `matched / not_applicable / insufficient_evidence / conflict / error`；Unknown 不折叠为 False，软建议不能抵消硬约束，也不合成为误导性的单一总分。

规则分为 `hard_constraint`、`domain_invariant`、`diagnostic`、`recommendation` 和 `ranking_feature`。结果携带解释、缺失字段、冲突规则、优先级和类型，供后续计划、检索、Prompt 与诊断消费。当前工作台仅执行无副作用预览；正式 `RuleEvaluationReport` 属于 TASK-0042。

## 3. 存储与命令

Workspace migration `0004_workspace_directing_knowledge_library` 规范化保存 Vocabulary、Concept、字段、Rule、RulePack 与成员，并在启动时核验固定哈希和血缘。Project migration `0016_project_directing_knowledge` 保存 Binding identity/version/current、命令回执、Audit 与 Outbox；两项迁移都纳入项目包外的迁移前完整性备份。

公共能力如下：

- `library.getDirectingKnowledgeCatalog`：读取字段注册表、Vocabulary 与所有可用 RulePack Release；
- `project.bindDirectingKnowledgeRelease`：以 expected current 和幂等键创建初始或新 Binding Version；
- `project.rollbackDirectingKnowledgeBinding`：引用历史 Binding 创建新的 rollback Version；
- `project.getDirectingKnowledgeBinding`：读取 current、历史或指定 Binding Version；
- `library.evaluateDirectingRules`：以项目中确切 Binding 和白名单事实执行确定性预览。

Protocol v13 在 Kernel、Main、Preload 与 Renderer 两侧严格校验。Renderer 仅获得具名能力，不接触数据库、路径、任意规则源码或通用 IPC。

## 4. 工作台与验证

Narrative 工作台中的“导演术语与规则”面板显示词汇、规则类型、确切 Release 和 Binding 历史。用户可填写理由后显式绑定/升级，或从历史记录显式回滚；三个结构化示例场景可预览 Unknown、硬阻断、诊断与建议，预览不产生业务写入。

契约/领域测试覆盖固定哈希、术语关系、DSL 类型与循环检查、三值逻辑、冲突和稳定排序；真实 SQLite 集成测试覆盖绑定幂等、乐观并发、伪造 Release、升级与回滚、Audit/Outbox 和迁移备份；Main/Preload/UI 测试覆盖可信边界和显式操作。打包态 smoke 通过公开协议完成 Catalog 查询、v1 → v2 绑定、规则评估和创建 v3 回滚到 v1。
