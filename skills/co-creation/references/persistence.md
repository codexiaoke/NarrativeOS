# 保存与引用

使用宿主实际发现的 NarrativeOS 工具 Schema；工具名可能带服务器前缀。下列规则帮助组合调用，不覆盖运行时 Schema。

## 正式数据

- StoryPlan 保存标题、核心想法及可选故事概要。
- Character 保存人物身份、设定和动机；会随叙事时间变化的状态放进有范围的断言。
- Plotline 保存故事线；Event 表示实际发生的事件；Scene 表示一场戏，Location 表示地点，不能混用。Scene.body 目前是保留换行的正文。
- CreativeIntent 保存创作方向；UserDecision 保存有用户原话依据的决定；OpenQuestion 保存尚未作出的选择与备选，不要用假答案填满。
- UserDecision 写入和 OpenQuestion 改为 resolved 时，后端会通过 Jev 对照用户原话核对。遇到“选第二个”等指代，把对应提议原文保存为 Source(kind=inference)，用 UserDecision.contextRefs 引用；不能把 AI 提议改写成用户原话。context_read 的 reviewRefs 也可能包含决定和问题：先核对最新来源，不把这些记录当成当前有效确认。判断失败时收窄决定、补充已有对话或保持待定，不反复要求用户确认已经说清的内容。
- Source 的 kind 分为 web、user、inference。网页来源需 excerpt、url、locator、accessedAt；inference 不能作为采用依据。

`context_read` 返回本项目固定的 ontology。只使用其中注册的类型和谓词；未知关系先保留自然语言草稿，不猜一个谓词写入。事件发生顺序用 precedes，观众获知顺序用 revealed_before，两者不能混写。

Claim 的 perspective 区分 world（作品内事实）、belief（需 characterRef 的人物认知）、hypothesis、rumor、dream；narrativeScope 可以限定场次、事件、叙事时间。正文、结构对象、认知者和范围必须表达同一件事。并非关系相连就会互相失效，明确依赖才使用 depends_on。

## 最小提交方式

`changes_commit` 必需字段：scopeRef、expectedRevision、idempotencyKey、summary、operations。一次逻辑保存的重试复用相同 key；内容发生变化时使用新 key。

- 新对象：`{action: "entity_create", localRef: "new:father", payload: {entityType: "Character", data: {name: "陈禾"}}}`。
- 本批其他对象或断言可引用 `new:father`；成功结果 created 给出稳定 ref。后续必须使用这个 ref，不沿用临时引用，不自己拼造完整 ID。
- 修改：`entity_update` 携带读取到的 entityRef 和 `{entityType, data: {仅修改字段}}`；类型不能改变。数据中未提交的字段保留。
- 新断言：claim_create；修改断言：claim_replace。断言完整字段以工具 Schema 为准；claim_replace 是全断言替换，先读取旧记录再局部调整。
- draft/proposed 可以不完整但必须满足引用类型。adopted 要有实际依据，服务端将实际断言和来源送 Jev；客户端传来的“已通过”标志无效。

有限批量提交不代表可以绕过用户的创作范围。每次保存用户已明确的内容和需要保留的草稿，不把一次自然语言回复扩展成整条生产流水线。

## 失败与恢复

- REVISION_CONFLICT：读最新 project/context，比较本轮目标与新内容；能无歧义合并时只提交必要增量，涉及冲突决定时问用户。不要把旧稿全文盖回去。
- IDEMPOTENCY_CONFLICT：同一 key 曾对应不同内容。读取结果或现状确认后，为真正的新修改使用新 key；不要随机换 key 重试不明状态的写入。
- SEMANTIC_REVIEW_REQUIRED：查看返回的 decisionRef 判断记录，核对来源与断言。不改写用户目标来凑通过；可保存为 proposed，说明具体需要的依据。
- DECISION_UNAVAILABLE：说明检查暂未完成，保留草稿或继续无依赖工作。不要把不可用记录当作通过，不反复消耗请求。
- NOT_FOUND：重新读取所选项目与对象，确认范围。不要向用户索要 UUID，也不要编造或截短工具返回的引用。

断言 evidenceVersions 固定其来源和端点版本，reviewRefs 标记关联内容已变化。新修改不能抹去旧来源，也不能宣称旧的采用记录等于新版核验通过。保存失败时未发生的变更不能报告为已完成。
