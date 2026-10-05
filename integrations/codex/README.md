# Codex 接入

`connect --client codex` 从已安装版本生成本机插件目录，包含 `.codex-plugin/plugin.json`、`.mcp.json`、技能及哈希清单。`--output` 必须指向不存在的目录；默认留在实例的 clients 目录。命令只生成，不声称已安装或修改客户端。

七项技能为 `co-creation`（渐进共创）、`storycraft`（故事与场次）、`creative-research`（创作调研）、`revision-review`（版本与修改评估）、`visual-assets`（人物、场景与道具视觉资产）、`shot-planning`（分镜与节奏）、`video-prompting`（视频生成提示词）。它们按任务触发，可独立启用；共用方法只维护一份，导出时补到各技能自己的 references，并从业务契约生成字段参考。直接安装源码中的技能目录会缺少生成的契约，须使用导出包。

资源 0.8.0 另提供 `fantasy-drama`、`revenge-drama`、`family-drama`、`period-power-drama` 四项专用短剧技能，分别处理玄幻系统、都市复仇逆袭、家庭现实亲情与古代权谋。按作品形态及本场主要矛盾选择，不默认加载全部，不把古装、画风或关键词当作题材结论。未覆盖题材不冒称已有专用指导；七项操作技能不替代题材创作方法。

当前资源 0.14.0 共18项技能，另包含长期系列、恋爱婚姻、悬疑、独立喜剧、小说改编、剧情研发和文艺表达。情感、家庭、文艺与玄幻有独立的场面参考；文艺表达可与题材方法组合。video-prompting 包含 MiniMax H3 官方模式应用、动作与声音返修，以及完整和分赛道原创示例。技能由外部客户端按请求与上下文选择，不新增服务端题材分类器、创意评分或固定节拍。专业资料和文本自评不代表实际观众或视频质量验收。

MCP 使用安装时记录的 Node 24 绝对路径和实例的稳定 launcher，不依赖 shell 配置或 npx 缓存。凭证仍在实例内；不把应用配置复制进插件。插件要在同一台机器上使用。

本地插件可加入个人 marketplace 后经 Codex 的 `plugin add` 安装；更新已有插件时替换 marketplace 所指源目录、设置独立版本，再通过 `plugin add narrativeos@personal` 安装；不直接修改缓存。重启桌面应用后加载新技能，模型行为需另行验收。公共分发、市场上架和一键自动配置尚未实现。已完成本机个人插件安装及两轮 CLI 共创，详见 docs/research/clients-installed-2026-09-22.md；跨客户端完整验收尚未通过。

格式依据：[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp)、[Skills](https://learn.chatgpt.com/docs/build-skills)。2026-10-04 本机可用 CLI 位于 `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`；PATH 中旧 CLI 损坏不代表应用内 CLI 不可用。

2026-10-05：新增视觉美术、声音表演与视频审看技能。外部客户端可提取真实视频帧和原声、保存返修关联与复查结论，并建立素材语义索引；软件不调用创作或嵌入模型。概念检索由客户端先理解，向量检索仅接受真实嵌入能力提供的同模型查询。
