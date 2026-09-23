# 保存与引用

使用宿主实际发现的 NarrativeOS 工具 Schema；工具名可能带服务器前缀。下列规则帮助组合调用，不覆盖运行时 Schema。

本参考只指导**已获写入授权**的轮次。用户说“先讨论”“不改作品”时，即使这里列出 Source、OpenQuestion、断言和提交方法，也不能据此调用 `changes_commit` 或代存调研资料；先以只读项目查询和网页依据回答，等用户明确要求记录或修改后再写入。

如果宿主截断参数 Schema，按 [保存字段参考](contracts.md) 读取本轮所需对象类型。该参考随接入包从 contracts 自动生成，不需要应用源码；不要猜缺失字段或要求用户提供内部参数。

## 正式数据

- StoryPlan 保存标题、核心想法及可选故事概要；premise 描述故事本身，不重复保存当前创作进度。后续写出场次后不必为更新“已写到哪”反复改 premise。
- Character 保存人物身份、设定和动机；会随叙事时间变化的状态放进有范围的断言。
- Plotline 保存故事线；Event 表示实际发生的事件；Scene 表示一场戏，Location 表示地点，不能混用。
- CreativeIntent 保存创作方向；UserDecision 保存有用户原话依据、后续创作需要沿用的选择；OpenQuestion 保存尚未作出的选择与备选，不要用假答案填满。仅约束本轮操作的“先别写下一场”等原话可以留在 Source，不必做成长期有效的 UserDecision。
- UserDecision 写入先走后端的来源与本地规则检查。逐字记录“这轮 / 本轮 / 这次只讨论……。”或无需指代的“我决定……。”，且标题中性、无需上下文时，后端可记本地规则及来源版本，不调用 Jev；不要为了触发规则改写用户原话。其他需要解释或映射的决定、以及 OpenQuestion 改为 resolved 时，当前后端仍通过 Jev 对照原话核对；不表示每轮讨论、所有语义问题都要调用 Jev。遇到“选第二个”等指代，把对应提议原文保存为 Source(kind=inference)，用 UserDecision.contextRefs 引用；不能把 AI 提议改写成用户原话。若只提交指代而缺少所指内容，后端保留为待核对，不向 Jev 发送没有证据的问题。Jev 不确定、不可用或发现描述不符时，新的 UserDecision 可保存为待核对；context_read 的 reviewRefs 和实体 pendingReview 给出状态及判断引用。请求关闭问题未通过时答案会保存为 status=pending，不能称为已解决。继续核对已有原话和上下文，不反复要求用户确认已经说清的内容。
- Scene 可先存 title/body 自由文本草稿；正式分段用 blocks（action/dialogue），两者不能共存。新 blockRef 使用 `new:名称`，保存后复用返回引用。人物、地点、事件分别填 characterRefs、locationRef、eventRefs；对白的 speakerRef 引用人物，说话人未定就留空。已有自由文本转为分段需要 entity_replace，保留已确定内容。
- 只改一句对白用 changes_commit 中的 scene_edit：sceneRef 加 edits；update 只改目标 blockRef 的字段，replace 明确换整段，insert 用 localRef 和 block，remove 删除指定段落，move 调整顺序。afterBlockRef 为 null 表示开头、省略表示末尾。一次提交对同一场次只放一个 scene_edit，多个段落修改合并进 edits。段落引用不能跨场次复用。
- 场次的显式人物/地点/事件引用会生成 origin.kind=scene_structure 的草稿图谱关联，并参与影响查询；它们不是用户已采用的事实。修改这些关联必须改对应场次字段，不直接 claim_replace。正文中的其他语义仍需显式断言和审读，不能声称已自动抽取全文。
- Source 的 kind 分为 web、user、inference。网页来源需 excerpt、url、locator、accessedAt；inference 不能作为采用依据。

`context_read` 返回本项目固定的 ontology。只使用其中注册的类型和谓词；未知关系先保留自然语言草稿，不猜一个谓词写入。事件发生顺序用 precedes，观众获知顺序用 revealed_before，两者不能混写。

读取接续时，区分已保存的内容、用户明确确定的选择与本轮建议。保存成功不代表初稿已定稿；仅复述有依据的创作阶段。已记录的待定项以 OpenQuestion 为准，从正文发现的新讨论方向标明为建议，不混称为用户先前留下的问题。面向用户将状态解释为“未定”“待复核”等自然表达。若决定的原话仍清楚，待核对只表示当前系统未能完成确认；不要因此要求用户重复选择，也不要把状态、置信度或版本号当作用户要解答的问题。只读询问创作状态时，先回答用户实际问的正文和方向，最后只提影响下一步的未知项；不展示完整核对清单。

Claim 的 perspective 区分 world（作品内事实）、belief（需 characterRef 的人物认知）、hypothesis、rumor、dream；narrativeScope 可以限定场次、事件、叙事时间。正文、结构对象、认知者和范围必须表达同一件事。并非关系相连就会互相失效，明确依赖才使用 depends_on。

依赖的对象与证明依赖的来源分别填写：例如剧情线依赖一个尚未解决的选择，depends_on 的 object 指向该 OpenQuestion，用户提出这个要求的 Source 放在 evidenceRefs。evidenceRefs 只接受 Source 或 UserDecision；修正依据类型时，不把合法的业务依赖端点改成来源，否则修改待定选择时将无法沿这条关系找到剧情线。保存后可从被依赖对象调用 impact_assess 核对预期关联。

修改资料时区分“引用它的断言需要复核”和“下游作品需要修改”。impact_assess 的 affected 只列显式依赖传播；evidenceAffected 列直接证据引用，不能据此宣布整个人物或场次失效。两类截断分别看 truncated 和 evidenceTruncated。需要逐条查看时，graph_query 用该资料的 entityRef 与查询返回的 revision 分页读取，再核对 evidenceRefs；服务未返回证据引用字段时也可这样查，不能将缺少字段或 affected 为空解释为无人引用。如果资料说明确实依赖某个 Source 的内容，可显式建立说明到该 Source 的 depends_on；一条断言附多份依据，不等于每份依据都已有传播关系。

## 最小提交方式

`changes_commit` 必需字段：scopeRef、expectedRevision、idempotencyKey、summary、operations。一次逻辑保存的重试复用相同 key；内容发生变化时使用新 key。

- 新对象：`{action: "entity_create", localRef: "new:father", payload: {entityType: "Character", data: {name: "陈禾"}}}`。
- 本批其他对象或断言可引用 `new:father`；成功结果 created 给出稳定 ref。后续必须使用这个 ref，不沿用临时引用，不自己拼造完整 ID。
- 修改：`{action: "entity_update", entityRef: "读取返回的引用", changes: {entityType: "Character", data: {motivation: "本轮已确认的动机"}}}`。增量字段装在 `changes` 中，不能写成 `patch` 或 `payload`；类型不能改变，未提交的字段保留。
- 完整替换：`{action: "entity_replace", entityRef: "读取返回的引用", payload: {entityType: "Character", data: {name: "保留的人名", motivation: "完整的新动机"}}}`。需要保留的字段都必须提供。
- 解决问题：`{action: "entity_update", entityRef: "问题引用", changes: {entityType: "OpenQuestion", data: {status: "resolved", resolution: "对应问题的结论", decisionRef: "本轮或已保存的用户决定引用"}}}`；decisionRef 可引用同批创建的 `new:decision`。不能只填 resolved 和结论而漏掉依据。保存后读取实际 status；若返回 pending，答案已保留但问题尚未关闭。
- 新断言：claim_create；修改断言：claim_replace。断言完整字段以工具 Schema 为准；claim_replace 是全断言替换，先读取旧记录再局部调整。
- draft/proposed 可以不完整但必须满足引用类型。adopted 要有实际依据；当前服务端仍将断言和来源送 Jev 判断证据支持，再对相关已采用断言做连续性核对。结构、表述和范围完全相同的断言无需再次核对彼此冲突；同一叙事范围内已采用的世界事实，其故事事件先后和观众获知顺序各自不能成环，图谱会在 Jev 前拦截。客户端传来的“已通过”标志无效。

有限批量提交不代表可以绕过用户的创作范围。每次保存用户已明确的内容和需要保留的草稿，不把一次自然语言回复扩展成整条生产流水线。

## 失败与恢复

- INVALID_INPUT：根据返回字段路径及工具 Schema 修正本次输入；`context_read.limit` 省略即使用默认值，范围为 1–20。不要猜字段名或改用宿主未提供的接口，也不要原样重复无效请求。

- REVISION_CONFLICT：读最新 project/context，比较本轮目标与新内容；能无歧义合并时只提交必要增量，涉及冲突决定时问用户。不要把旧稿全文盖回去。
- IDEMPOTENCY_CONFLICT：同一 key 曾对应不同内容。读取结果或现状确认后，为真正的新修改使用新 key；不要随机换 key 重试不明状态的写入。
- SEMANTIC_REVIEW_REQUIRED：这通常是正式采用未通过，或新描述明显不符、会覆盖已有确认决定。查看返回的 decisionRef，保留已有确认内容；新描述可另存为待核对提案。用户已经说清的因果或指代优先从真实对话 Source/contextRefs 补齐，不重复追问。
- OpenQuestion 只记录创作中真实未定的问题。工具错误、检查状态、接口字段不写进问题正文、人物设定或故事；未关闭的问题保持原题，不能改成“核验未通过”这样的工程事项。对用户用创作语言说明已保存范围和具体仍欠缺的内容，不让用户处理接口诊断。
- DECISION_UNAVAILABLE：说明检查暂未完成，保留草稿或继续无依赖工作。不要把不可用记录当作通过，不反复消耗请求。
- NOT_FOUND：重新读取所选项目与对象，确认范围。不要向用户索要 UUID，也不要编造或截短工具返回的引用。

断言 evidenceVersions 固定其来源和端点版本，reviewRefs 标记关联内容已变化或判断尚未通过。pendingReview.reason 区分不确定、暂时不可用、表述不符和依据待核对；decisionRef 可用于读取实际判断，不要把内部编号展示给用户。新修改不能抹去旧来源，也不能宣称旧的采用记录等于新版核验通过。保存失败时未发生的变更不能报告为已完成。


## 比较与恢复保存版本

用户要找回旧稿时，用 `versions_list` 读保存摘要与 revision；翻页固定列表返回的 revision，并把 nextCursor 作为 before。用 `versions_compare` 的 fromRevision/toRevision 看同一分支前后内容，差异多时按 nextCursor 继续读取。不要仅凭摘要猜是哪一稿，也不要悄悄撤销另一客户端的新修改。

用户已明确选择恢复整份旧稿时，通过 changes_commit 单独提交 `operations: [{action: "restore_revision", revision: "已选历史版本"}]`，expectedRevision 仍为当前版本。恢复会新增修订、保留旧历史；Jev 可重新核对决定和问题，暂时无法确认的内容仍恢复但标为待核对。旧版采用断言也标为需复核，不沿用历史通过标志；后续再次正式采用时须重新检查。只改一句话时仍用局部编辑，不恢复整份作品。如果用户的“用上一版”对象不明确，先用实际差异缩小范围。

版本比较展示两个已保存快照，并不模拟恢复后的检查结果。向用户说明正文和创作选择会怎么变、哪些后续记录会退出当前版本，以及历史仍可找回；只有来源版本或检查元数据不同，不应说成故事关系发生变化。恢复会生成新修订，待核对范围以 changes_commit 的 reviewRefs 与随后读取为准。不要把恢复成功说成旧设定已重新验收。恢复后不要根据 expectedRevision 或历史判断记录臆测新一轮核对的原因；查看当前实体的 pendingReview 和对应 decision_read 后再解释。若只是读取现状，通常只需说“这条选择已保存，系统仍待核对，不影响你已经表达的方向”，不主动要求用户重新确认。

采用新事实时，服务还会核对与共享人物或关系对象的已采用断言是否冲突。遇到连续性疑点，读取返回的判断记录，按实际原话区分同一时间的矛盾、认知差异与状态变化；未知时间保持未知，可以先保存 proposed。用户明确要改变原设定时修订原断言，不新增一条相反事实并继续保留两条 adopted。不通过篡改时间或视角绕开检查，也不将部分断言对通过说成整场或全剧已经审读。

如果保存返回 SEMANTIC_REVIEW_REQUIRED 且 retryable=false，先读取其 decisionRef，核对实际候选与已有原话；原样重复提交不会补足依据。优先使用已有对话解释指代，不重问已回答的问题，也不修改历史原话来换取通过。无法修复时说明具体哪项尚未保存和当前稿仍是什么；不要让用户面对技能条款或抽象技术状态，不把局部改写冒充整份恢复。

核对不确定是系统尚不能确认，不能据此编造“用户只是偏好、没有明确决定”等理由，也不能说正式决定以后无法修改。若保留为草稿，明确区分内容已保存与正式确认未记录成功，沿用已经清楚的选择继续其余工作。
