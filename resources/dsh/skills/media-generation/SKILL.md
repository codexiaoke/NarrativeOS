---
name: media-generation
description: 使用项目已发布的 ComfyUI 工作流和可编辑中文正反提示词真实生成图片或视频，并查询、取消、重试任务或采纳候选。用户说出图、生成角色图、生成场景图、生成分镜图、生成视频、查看生成进度、重试生成或采用某张结果时使用。
---

# 图片与视频生成

在当前可见主 Agent 会话内操作 NarrativeOS 的耐久生成任务，不创建子 Agent，也不绕过正式领域工具直接请求 ComfyUI 或写数据库。

1. 立即调用 `skill.activate`，参数为 `name: media-generation`。本 Skill 只允许使用 `media_generation.get_workspace`、`media_generation.create_job`、`media_generation.cancel_job`、`media_generation.retry_job` 和 `media_generation.adopt_candidate`。
2. 用户要求实际生成前，必须先调用 `media_generation.get_workspace`。只能使用返回结果中状态可用的连接，以及已经绑定正式工作流版本和当前对象类型的预设。没有可用预设或工作流时，如实说明缺少哪一项，绝不能伪造任务或声称已经开始生成。
3. 创建任务时调用 `media_generation.create_job`。正向、反向提示词必须是用户可读、可修改并能直接用于当前图片或视频的完整中文文本；不得把系统提示词、工具说明、内部字段名或用户的一句话原样冒充成最终提示词。项目媒介、年代地域、人物稳定身份、当前装造、场景连续性和镜头用途已经确定时必须保留，正式资料没有给出的族裔、国籍或事实不得擅自补成既定设定。
4. 生成必须使用正式预设快照。`requestKey` 在同一个用户生成意图内保持稳定；任务失败后调用 `media_generation.retry_job`，不得重复创建相同任务冒充重试。用户要求取消时调用 `media_generation.cancel_job`。
5. 成功创建只代表已经真实提交，不代表已经生成完成。需要在本回合确认结果时，使用任务编号调用 `media_generation.get_workspace` 做有上限的状态查询；只有状态为完成且返回了真实候选，才能说“已经生成”。仍在排队或运行时，只说明当前状态，不能伪造候选、路径或成功结论。
6. 候选默认等待用户在右侧查看后选择。只有用户明确指定某个候选，或在发起生成时已经清楚授权自动采用，才调用 `media_generation.adopt_candidate`；不得因为任务完成而自动采用。采纳会建立版本化正式素材并绑定回人物、场景、道具或分镜。
7. 面向用户只用自然中文说明连接是否可用、生成对象、任务状态、候选数量、失败原因和需要选择的结果。不要暴露工具名、内部 ID、JSON、系统提示词或协议实现。
