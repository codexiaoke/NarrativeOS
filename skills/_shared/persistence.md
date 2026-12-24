# 提交与恢复

仅用于已经授权的写入。运行时 MCP Schema 是字段依据；被宿主截断时读本技能发行包中的 contracts.md 和本轮用到的具体操作文件，不猜字段或向用户索要参数。

## 保存必要增量

`changes_commit` 需要 scopeRef、expectedRevision、idempotencyKey、summary、operations。一次逻辑写入重试复用同一 key，真正的新改动使用新 key。正文、显式关联和来源在必要范围内同批提交，不把一次保存扩大成整条创作流程。

一次提交中，同一个对象只能出现一次修改操作。只改结构化段落可用 scene_edit；既改段落又改该 Scene 的人物、地点或事件引用时，先读完整当前场次，用一次 entity_update 合并必要字段与保留原 blockRef 的完整 blocks，不叠加该场次的 scene_edit。body/blocks 互转仍需 entity_replace。不同对象的相关变更在同批提交，不能为绕过重复对象校验将应当一致的正文和引用拆开保存。

- 创建：`{action: "entity_create", localRef: "new:role", payload: {entityType: "Character", data: {name: "暂定角色"}}}`。同批可引用临时名称，成功后只用 created 返回的稳定 ref，不自己拼接或截短 ID。
- 增量：`{action: "entity_update", entityRef: "读取返回的引用", changes: {entityType: "Character", data: {motivation: "本轮确认的动机"}}}`。增量放 changes，不能写成 patch/payload；不提交的字段保留。
- 全量：只有确实需要完整替换时用 entity_replace，payload 包含所有需要保留的内容。Scene 的 body 与 blocks 互斥，格式转换需显式替换。
- 场次局部编辑：一个 Scene 用一个 scene_edit，edits 合并本轮段落改动。update 修改目标 blockRef，insert 使用 localRef 和 block；afterBlockRef=null 表示开头、省略表示末尾。段落引用不可跨场次。移动、删除和整段替换按实际操作 Schema。
- 问题结论：entity_update 的 changes.data 包含 status=resolved、resolution、decisionRef；成功后按本次保存的状态说明结果，不追加例行全量回读。
- 图谱：claim_create 新增，claim_replace 全断言替换。先读旧记录并保留未改部分；各状态均须满足引用、类型与版本检查。正文意义、依据是否支持断言及是否采用由当前客户端判断，不能将后端保存成功说成语义通过。派生结构关系通过对应实体字段更新，不手工改派生断言。
- 整份恢复：单独提交 `operations: [{action: "restore_revision", revision: "已选历史版本"}]`，expectedRevision 为当前版本；局部找回仍使用局部编辑。

## 遇到失败

- 参数错误：依据字段路径和实际 Schema 修正；例如 context_read.limit 为 1–20，省略用默认值。不原样重发或改用未提供的接口。
- 版本冲突：读最新正文与修订，只合并没有歧义的必要改动；不能用旧稿全文覆盖另一客户端的新内容。
- 幂等冲突或提交结果未知：先读取现状核对是否已完成；必要重试仍用原 key。未弄清结果前，不换随机 key 再提交同一逻辑修改。
- 对象不存在：重读正确项目和对象，不让用户处理 UUID。能力暂不可用时不声称已经写入或确认。

## 核对结果

成功写入回执及已提交内容足以说明保存范围，返回的新 revision 可直接接续写入。只有结果未知、版本冲突、引用不清或需要查看未返回字段时才回读，并限定到目标对象。reviewRefs 仅提示关联版本变化，由当前客户端 LLM 审读后决定是否修改。pendingReview 和 confirmation 仅为旧记录保留，不用于新内容判断。整份恢复形成新修订，恢复目标正文快照中的实体、断言及其状态，包括其中的决定、问题和剧情候选；独立素材／制作记录及其采用不随正文回退，旧记录也不产生新的用户授权。失败的变更不能报为成功，草稿入库不等于用户采用、正式确认或文学质量通过。
