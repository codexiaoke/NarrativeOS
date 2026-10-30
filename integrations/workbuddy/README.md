# WorkBuddy 接入

主入口是 WorkBuddy 中的“NarrativeOS 作品助手”。它预加载一个 `narrativeos` 总入口技能并关联同一 MCP；用户直接讨论作品，不需要逐轮指定专业技能。

## 导出和安装

`connect --client workbuddy` 生成新的本机接入目录，包含 `.codebuddy-plugin/plugin.json`、`agents/narrativeos.md`、`mcp.json`、头像、一个入口技能及哈希清单。`--output` 必须是新目录。专家声明使用 `skills` 预加载入口，并通过 `dependencies.mcpServers` 关联 MCP。接入包不含服务凭证，不自动发布市场。

`connect --client workbuddy --install` 校验接入包后，安装入口至 `~/.workbuddy/skills/narrativeos`，合并 `~/.workbuddy/mcp.json` 的 NarrativeOS 启动项。其他技能、连接器及配置字段保留。此前由 NarrativeOS 发布的 27 个独立技能移到 `~/.workbuddy/narrativeos-backups/<本次备份>/`，保留用户修改，不在技能列表里继续与入口竞争。

文件安装回执分别报告 `resourcesInstalled` 和 `expertRegistered`。专家还须经 WorkBuddy 的专家创建/注册入口读取导出目录确认，本机验收会实际完成此步骤；复制文件不代表专家已经注册、宿主已刷新或模型行为已通过。更新后在新会话验证，不把旧连接缓存当成新目录。

## 专业方法由 MCP 直接读取

27 项专业技能和共享资料仍来自顶层 `skills` 的同一份源文件。WorkBuddy 不再平铺安装它们；`narrativeos_guide` 以明确的 topic 读取剧本、分镜、素材、回收站、视频、审读等方法，返回可继续读取的 guideRef、资源版本和适用动作。客户端理解当前任务后选择主题，任务改变时接续相应指导，不由服务端关键词分类或内置创作模型路由。

项目打开、正文、分镜与素材读取等 MCP 结果附带方法导航，明确“尚不代表指导已加载”。专业内容不复制到每个工具的描述中，也不以“已读技能”标志作为保存或质量门槛。正式 Schema、权限、版本、事务、幂等和文件校验仍在共享服务执行。题材、内容及采用判断属于当前客户端模型。

资源 0.61.0、契约 0.25.0。Codex 保留 27 个专业技能入口；WorkBuddy 安装 1 个总入口，通过 MCP 读取相同专业方法。

## 固定工具集合

WorkBuddy 默认 `mcp --stdio --client workbuddy --profile creation`，提供固定常用集合，涵盖剧本、图谱、分镜、素材导入/采用/复核、视频方案与任务、剪辑、审读、删除与恢复。集合不会因阅读指导、搜索或聊天阶段改变。所有业务工具仍有各自明确的输入/输出 Schema，没有任意 JSON 执行入口。

较少使用的全局工作流注册/默认管理、算力管理、语义索引维护等保留在 `--profile full`，也可通过已有网页配置完成。完整集合由明确的连接配置启用，不在对话里偷偷改配置临时解锁。`full` 不扩大凭证权限，服务仍检查实际权限与启用状态。Codex 默认完整集合。

## 验收范围

本轮真实宿主、指导读取、正常对话和本机正式更新的结果记录在 docs 的对应实施证据中。此前资源0.60.0/112工具的删除恢复验证不代表本轮自动选择指导已通过；文件、协议、真实对话、正式数据与画面质量分别验收。

格式依据：[专家规范](https://open.workbuddy.cn/docs/expert)、[连接器规范](https://open.workbuddy.cn/docs/connector)、[技能规范](https://open.workbuddy.cn/docs/skill)。这里是 WorkBuddy 外部客户端的专家配置，不在 NarrativeOS 内运行创作 Agent，不另设创作模型。
