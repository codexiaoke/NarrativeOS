# 图谱与影响

使用 `context_read` 返回的项目本体注册类型和谓词。StoryPlan 存稳定的核心想法与概要；Character 存身份与动机；Plotline、Event、Scene、Location 各自表示剧情线、事件、场次和地点。未知内容可留自然语言草稿，不为填字段制造事实。

Claim 的 perspective 区分作品世界事实、人物认知、假设、传言和梦境；人物认知需要对应人物引用。narrativeScope 限定场次、事件或叙事时间，未知时间保持未知。事件先后用 precedes，观众获知顺序用 revealed_before；二者不能混写。

场次显式引用人物、地点和事件，会生成 origin.kind=scene_structure 的草稿关联；它们参与影响查询，但不是已采用事实，也不是自动抽取全文语义。改变这类关联要修改场次字段，不直接替换派生断言。

depends_on 只表示明确依赖。object 指向被依赖对象，evidenceRefs 指向支持这项关系的 Source 或 UserDecision，不能把业务端点改成证明它的来源。一项结论引用多个来源，不等于这些来源之间有依赖。

`impact_assess` 的 affected 是显式依赖传播，evidenceAffected 是直接证据引用；分别查看 truncated / evidenceTruncated。需要补齐时用 `graph_query` 的 entityRef 与固定 revision 分页，核对 evidenceRefs。空列表不证明全部正文不受影响，非空列表也不证明相关内容必须重写；结合原文判断直接影响、条件影响和建议检查范围。

断言内容、来源支持程度、是否采用及连续性由当前客户端 LLM 结合真实上下文决定。软件校验显式端点与类型、跟踪来源版本；严格先后关系的环属于结构不一致，不能伪造图谱来保存。相关断言可以并列交给 LLM 审读，不以改时间或视角掩盖真实冲突。
