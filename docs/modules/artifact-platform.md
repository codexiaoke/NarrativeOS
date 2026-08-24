# Artifact 平台

状态：Accepted

本页记录项目内 Artifact 平台的首个可运行纵向切片。Artifact 只描述文件完整性、受控位置和技术生命周期，不等同于 Production 的 Asset、AssetVersion、AssetCandidate 或 Adoption。

## 1. 当前职责

- 通过系统文件选择器签发五分钟有效、绑定发起页面的单文件 FileGrant；
- 流式复制并校验普通文件、大小、修改时间、媒体签名和 SHA-256；
- 将文件原子接纳到项目内容寻址 Artifact Store，并在 Project DB 建立无路径 ArtifactRecord；
- 在同一项目内按内容哈希复用对象，同一幂等键返回同一 Artifact；
- 列出活动/已移除 Artifact，并展示名称、媒体类型、大小、导入时间和 SHA-256；
- 使用显式 tombstone 移除和恢复 Artifact，不在本切片执行物理删除；
- 对未完成导入保留项目级操作记录，重启时继续接纳完整 Staging，失败或不完整 Staging 标记失败并安全清理。

当前不包含业务资产语义、缩略图或媒体播放、批量/拖拽导入、代理文件、标签、评分、引用影响分析、共享 Store 和物理 GC。

## 2. 信任与调用边界

```text
Renderer 素材页面
  -> Preload artifacts.selectFile/import/list/trash/restore
  -> Main 系统文件选择 + 页面绑定 FileGrant
  -> 内部 Main→Kernel TrustedFileGrant（唯一包含绝对源路径的边界）
  -> Kernel Artifact Command/Query
  -> ArtifactService
  -> Project DB + project-local Artifact Store
```

- Renderer 只接收 `grantId/displayName/byteSize/expiresAt` 和无路径 Artifact DTO；
- Main 内存保存 Grant 对应的绝对路径、源文件大小、修改时间和 `webContentsId`，不持久化、不记录日志；
- Preload 不暴露通用 IPC、文件路径、文件句柄或 Node API；
- Kernel 重新校验 Grant ID、有效期、项目、普通文件类型、符号链接、大小和修改时间，不能只信任 Main；
- `@narrativeos/contracts/internal` 只供 Main、Kernel 和 KernelClient 使用；Renderer 能力使用根公开契约。

## 3. 接纳与恢复流程

1. Main 选择文件并签发短期 FileGrant；
2. Kernel 在 `artifact_import_operations` 中按项目和幂等意图预留操作；
3. 文件以受控操作 ID 写入 `artifacts/staging/<operation-id>.part`，复制过程流式计算 SHA-256；
4. Kernel 在打开前后检查源文件大小与修改时间，拒绝选择后被替换的输入；
5. 校验媒体签名后，以硬链接的排他创建语义把 Staging 原子接纳到 `artifacts/objects/sha256/<prefix>/<sha256>`；
6. Project DB 短事务创建或复用 ArtifactRecord，完成导入操作，并同时写 Audit 与 Outbox；
7. 数据库提交后清理 Staging 硬链接；若进程在第 5–7 步中断，重启仍可通过保留的 Staging 对账并完成；
8. 不完整或校验失败的 Staging 不创建正式 ArtifactRecord，操作进入 `failed` 并允许同意图重试。

对象路径完全由 SHA-256 构造，用户文件名只作为经校验的显示元数据。首版单文件上限为 64 MiB，支持 PNG、JPEG、GIF、WebP、MP4、MOV、MP3、WAV、PDF、UTF-8 TXT、JSON 和 Markdown；JSON 以 UTF-8 文本 Artifact 接纳，业务 Schema 由拥有模块在受控读取后验证。

## 4. 数据模型与契约

Project DB 迁移 `0004_project_artifact_store` 新增：

- `artifacts`：项目 ArtifactRecord、内容哈希、大小、媒体类型、受控相对路径和 `active/trashed` 状态；
- `artifact_import_operations`：幂等意图、受控 Staging 名、恢复状态和失败码，不保存绝对源路径；
- `artifact_mutations`：移除/恢复命令幂等记录；
- `artifact_audit_log` 与 `artifact_outbox`：导入、移除和恢复事件，与正式状态在同一事务提交。

公开 `ArtifactRecord` 包含 `artifactId/storeId/sha256/byteSize/mediaType/displayName/importedAt/state/trashedAt`。受控相对路径只存在于 Kernel 内部记录，不跨越 Renderer 边界。

Workflow 等需要解析 JSON 的 Kernel 模块只能调用 ArtifactService 的内部受控读取：限定 active 文本、最大字节、项目根内相对路径并重新校验普通文件、大小、SHA-256、UTF-8 和 JSON 对象根；不向 Renderer 暴露通用文件读取能力。

公开操作：

- `artifact.list`：有界、稳定排序的项目 Query；
- `artifact.import`：Main 注入 TrustedFileGrant 的幂等 Command；
- `artifact.trash`：写 tombstone，不删除对象；
- `artifact.restore`：恢复活动状态。

文件选择属于桌面壳能力 `artifact.selectFile`，不是领域 Command。

## 5. 移除、恢复与后续演进

- `trash` 只把记录变为 `trashed` 并写入时间；内容寻址对象继续存在；
- `restore` 清除 tombstone；相同内容再次导入也会复用并重新激活对象；
- 当前没有物理 GC，因此不会因引用分析尚未建立而丢失文件；
- 后续 Production 切片通过 ArtifactRef 创建 AssetCandidate/AssetVersion，不能向 Artifact 表添加业务采用字段；
- 物理 GC 必须等待跨上下文引用检查、保留期、备份与对账能力落地。

## 6. 验证入口

- Contract 测试证明公开 Payload/DTO 不接受路径，绝对路径只存在于内部 Kernel 契约；
- Main 测试证明 FileGrant 绑定发起页面，伪造页面不能复用；
- 真实 SQLite/文件系统集成测试覆盖导入、哈希对象、幂等、重启恢复、非法媒体、变化输入、过期 Grant、符号链接、移除和恢复；
- Renderer 测试覆盖素材空状态、选择/导入、技术元数据、已移除和恢复；
- Packaging smoke 在隔离 Workspace 中创建项目、导入 TXT Artifact，并重新列出。
