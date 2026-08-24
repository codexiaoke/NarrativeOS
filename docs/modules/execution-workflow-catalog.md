# Execution Workflow Catalog

状态：Accepted

本模块记录 TASK-0043 实现的 Workflow Import Candidate、Capability、依赖审批、Runtime 验证、不可变 WorkflowProfileVersion、撤销和可解释硬匹配。它是生成闭环的 Execution 注册边界，不执行 ComfyUI 图，也不创建 Production Candidate、Adoption 或 Release。

## 1. 当前事实与边界

Execution 是以下项目范围事实的唯一所有者：

```text
Workflow JSON Artifact
  -> WorkflowImportCandidate
  -> WorkflowValidationReport
  -> WorkflowDependencyReview[]
  -> WorkflowProfileVersion (published / revoked)

Shot CapabilityRequirement + Scope
  -> WorkflowSelectionPlan (read-only, reproducible explanation)
```

- 作者图和 API 图是不可变 Artifact；数据库只保存 Artifact ID/哈希、结构化 Manifest、图摘要、槽位、依赖、权限和验证结果；
- Candidate、Validation、Dependency Review、Profile 发布和撤销分别是独立事实；导入不等于验证，验证不等于发布，发布不等于执行；
- Profile 使用稳定 `profileId` 和不可变 `profileVersionId/version`。撤销只阻止新选择，不删除 Artifact、旧 Profile 或 Provenance；
- Production ShotPlan 仍只保存 CapabilityRequirement，不保存 Workflow、Provider、模型或节点 ID；Library 跨项目 Release 和 Production ShotWorkflowBinding 尚未实现。

首期 Profile 与其 Artifact 使用 Project Scope，避免在 Workspace Artifact Store 尚未设计完成时建立跨库引用。未来跨项目 Library Catalog 只能引用显式发布且可归档的不可变 Profile/Artifact，不能直接复用项目私有路径。

## 2. 安全注册

`.json` 文件通过既有 FileGrant/Artifact 接纳链作为经 UTF-8 校验的文本 Artifact 保存。Workflow Catalog 只使用 ArtifactService 的 Kernel 内部受控读取：重新检查项目归属、active 状态、2 MiB 上限、受控相对路径、普通文件、大小、SHA-256 和 JSON 对象根；绝对路径和原始 JSON 不进入公共返回值或日志。

静态注册门禁包括：

- 作者/API 图必须是受限 JSON 对象，最大深度 32、最多 2,000 个 API 节点；
- 每个 API 节点必须有有限长度的 `class_type` 和对象 `inputs`；
- 每个逻辑输入/输出槽必须解析到存在的节点和输入；公共槽只允许固定类型、范围和枚举，不接受表达式、脚本、路径、SQL 或 Shell；
- 每个节点类型必须由锁定 Dependency 声明；Custom Node 必须有 Registry ID、精确版本、SHA-256 和许可；
- 网络、外部 API、项目文件读写和自定义 Endpoint 都是显式权限位，不从备注或模型卡推断；
- 导入和静态验证不连接网络、不安装/升级依赖、不执行图。

运行时验证通过 `WorkflowRuntimeInspector` Port 完成，返回锁定 Runtime Snapshot、Adapter Contract、版本、兼容状态、dry-run 结果和脱敏 Finding。默认实现是安全的 `unavailable` 阻断器；TASK-0044 才会接入真实本地 ComfyUI Inspector/Adapter。未通过 Runtime/dry-run、存在 blocking Finding 或任何依赖没有最新人工 `approved` Review 时，发布稳定失败。

## 3. Capability 与匹配

Profile Capability 声明生成 Scope、目标媒体、控制能力、最大宽高、最大参考数、隐私模式和取消能力。`execution.matchWorkflowProfiles` 对以下条件逐项硬过滤：

- Profile 是否已撤销；
- Scope 与目标媒体；
- `local_only/cloud_allowed` 隐私；
- 宽高和参考数量；
- 全部必需控制能力；
- required cancellation 是否达到 reliable。

结果保存每个 Profile 的稳定 reason code，不静默移除参考、控制、隐私或取消约束。无合格项时返回 `status=unavailable` 和 `WORKFLOW_CAPABILITY_UNAVAILABLE`；当前不做历史学习、质量/费用软排序或自动 Fallback。

## 4. 存储与协议

Project migration `0022_project_workflow_catalog` 新增 Candidate、Validation Report、Dependency Review、Profile identity/version、Command receipt、Audit 和 Outbox 表。Artifact 外键、项目外键、唯一 profile version、candidate 单次发布和状态 CHECK 由 SQLite 保护；所有写命令把业务事实、幂等回执、Audit 与 Outbox 放在同一短事务。迁移进入既有项目外备份流程，历史 migration 不修改。

公共 Kernel Protocol v19 新增具名操作：

- `execution.importWorkflowCandidate`；
- `execution.validateWorkflowCandidate`；
- `execution.reviewWorkflowDependency`；
- `execution.publishWorkflowProfile`；
- `execution.revokeWorkflowProfile`；
- `execution.getWorkflowCatalog`（有界 limit、稳定排序和截断标记）；
- `execution.matchWorkflowProfiles`。

这些操作当前未暴露为 Renderer/Preload UI 能力，避免在桌面交互方案重做前形成节点编辑器或通用 JSON IPC。Kernel Contract 仍严格校验，Renderer 也不能访问 SQLite、Artifact 路径或 ComfyUI Endpoint。

## 5. 验证与后续

契约、领域和真实 SQLite/文件系统测试覆盖：严格 Manifest、非法字段/路径、JSON 深度、节点/槽/依赖校验、Runtime 默认阻断、可信 Inspector 通过、审批前发布失败、幂等冲突、发布/撤销历史、全部 Capability hard-filter reason、Kernel Command/Query、迁移前备份、Audit/Outbox 和 foreign-key integrity。

TASK-0044 将实现 Durable Operation、Attempt/Lease/Reconcile 和真实 ComfyUI RuntimeInspector/Adapter；TASK-0045～0046 再实现生成输出、Production Candidate、QA、比较、采用和重生。外部执行成功仍不能自动创建业务 Candidate 或 Adoption。
