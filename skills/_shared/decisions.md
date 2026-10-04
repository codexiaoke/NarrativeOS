# 决定与未知项

仅在本轮已授权写入时记录。用户原话保存为 Source(kind=user)，UserDecision 引用 sourceRef；转述不能冒充原话。遇到“选第二个”，把所指提议原文保存为 Source(kind=inference)，由 contextRefs 引用，不要求用户重说已明确的答案。

AI 自拟方向和备选情节仍是建议，即使作为草稿保存，也不能接续成用户已确定的限制。CreativeIntent 保存创作方向；OpenQuestion 保存真实未定选择。仅约束本轮操作的指令可留在来源，不自动变成永久作品设定。

当前客户端 LLM 对照用户原话、所指提议与已有授权理解决定，提交相应 UserDecision 和 OpenQuestion 状态。软件按提交内容保存，不用关键词、置信度或外部判断服务改变状态。不要填写通过标志；关联版本由软件记录。

解决问题记录 resolution 和对应 UserDecision 的 decisionRef，按真实结论提交 resolved 或 pending。未知可以继续保持 open。只有实际 status=resolved 才称已解决，工具故障不能写成新的创作问题。

来源或上下文改变后，reviewRefs 提示关联版本变化。由当前客户端 LLM 对照最新原话和原决定判断是否修改；这个提示本身不撤销已有决定。历史判断记录仅供追溯，不能作为新内容的批准。复用用户已明确的答案，不重复追问。
