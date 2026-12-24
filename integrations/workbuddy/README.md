# WorkBuddy 接入

默认从 WorkBuddy 普通“新建任务”开始，直接说作品需求，无需先召唤专家或指定技能。首次接入时通过原生「设置 → 个性化 → 给 WorkBuddy 的指令」保存下文限定于作品任务的自动接入要求；已连接的 MCP 提供对应专业方法。本机已经保存并通过普通新聊天实测。

“NarrativeOS 作品助手”专家仍是可选入口，预加载同一个 `narrativeos` 总入口技能并关联同一 MCP。新机器的文件安装不等于账号全局指令已经保存，须分别核对；CLI 不修改宿主私有数据库来伪造设置成功。

## 普通新聊天自动接入指令

以下是本机通过宿主设置保存的接入模板。保留用户已有要求，只添加适用的这一段；它不改变权限或媒体生成授权。不同机器、账号的设置状态须经宿主界面核对，文件接入包不能代替这一步。保存后直接从普通“新建任务”验证，无需预先选择专家或手动技能。

```text
【NarrativeOS 自动接入】
在任何普通新聊天中，用户要创作或管理故事、剧本、分镜、人物/场景/道具素材、作品视频，或删除、恢复这些作品内容时，默认使用已连接的 NarrativeOS。用户明确指定其他软件、仅在聊天中创作或只操作本地文件时，尊重其范围。无需用户召唤专家、输入斜杠指令或手动指定技能。普通闲聊、代码开发、通用文件操作不适用此规则。
主动调用 NarrativeOS 的 narrativeos_guide，按本轮语义选择 overview、start、script、shots、assets、recycle、review、video、editing、research、series、styles 或 operations，读取对应指导后执行；话题改变时接续指导，已读且任务未变时复用。相关专业方法按返回的引用继续读取，不同时加载全部技能。
用户只是继续作品、查看现状或进度时，用 overview 指导；新聊天先从正式服务取得作品列表，按用户给出的作品名直接 project_overview，再简短回复，不默认拉全文或制作历史。已有准确作品引用就复用；未指定且有多个作品时，简要列出候选供选择，不从本地记忆猜正在做哪部。具体创作再读目标正文、图谱和相关内容，按用户授权增量保存，不能只把结果留在聊天。
删除先预览关联，按已有授权移入回收站；恢复保留后来编辑。图片/视频生成及算力使用沿用具体授权，不因自动接入而新增授权。已有连接不重复安装，不改宿主配置或直接改数据库；工具不可用时说明连接状态，不编造已完成。
```

## 导出和安装

已安装包含统一入口安装器的 NarrativeOS 版本后，在同一台电脑终端执行：

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client workbuddy --install
```

`@latest` 仅适用于相应更新已公开发布的版本。使用本机验证版时，直接调用已安装入口，避免改用公开旧版 CLI：

```sh
node "$HOME/Library/Application Support/NarrativeOSService/program/bin/launcher.mjs" connect --client workbuddy --install
```

命令执行后在 WorkBuddy 新聊天中验证；本机已接入时不需要重复安装。新机器还需按上文保存一次全局指令，专家注册不是普通聊天的前置条件。


`connect --client workbuddy` 生成新的本机接入目录，包含 `.codebuddy-plugin/plugin.json`、`agents/narrativeos.md`、`mcp.json`、头像、一个入口技能及哈希清单。`--output` 必须是新目录。专家声明使用 `skills` 预加载入口，并通过 `dependencies.mcpServers` 关联 MCP。接入包不含服务凭证，不自动发布市场。

`connect --client workbuddy --install` 校验接入包后，安装入口至 `~/.workbuddy/skills/narrativeos`，合并 `~/.workbuddy/mcp.json` 的 NarrativeOS 启动项。其他技能、连接器及配置字段保留。此前由 NarrativeOS 发布的 27 个独立技能移到 `~/.workbuddy/narrativeos-backups/<本次备份>/`，保留用户修改，不在技能列表里继续与入口竞争。

文件安装回执分别报告 `resourcesInstalled` 和 `expertRegistered`。若使用专家入口，还须经 WorkBuddy 的专家创建/注册入口读取导出目录确认；复制文件不代表专家已经注册、宿主已刷新或模型行为已通过。普通聊天自动接入使用上述全局指令，专家注册不是其前置条件。更新后在新会话验证，不把旧连接缓存当成新目录。

## 专业方法由 MCP 直接读取

28 项专业技能和共享资料仍来自顶层 `skills` 的同一份源文件。WorkBuddy 不再平铺安装它们；`narrativeos_guide` 以明确的 topic 读取剧本、分镜、素材、回收站、视频、审读等方法，返回可继续读取的 guideRef、资源版本和适用动作。客户端理解当前任务后选择主题，视频按用户已选模型继续读取Seedance对应版本或H3专用指导，不同时加载两者。任务改变时接续相应指导，不由服务端关键词分类或内置创作模型路由。

项目打开、正文、分镜与素材读取等 MCP 结果附带方法导航，明确“尚不代表指导已加载”。专业内容不复制到每个工具的描述中，也不以“已读技能”标志作为保存或质量门槛。正式 Schema、权限、版本、事务、幂等和文件校验仍在共享服务执行。题材、内容及采用判断属于当前客户端模型。

资源 0.64.0、契约 0.27.0。Codex 保留 28 个专业技能入口；WorkBuddy 安装 1 个总入口，通过 MCP 读取相同专业方法。

## 固定工具集合

WorkBuddy 默认 `mcp --stdio --client workbuddy --profile creation`，提供固定常用集合，涵盖剧本、图谱、分镜、素材导入/采用/复核、视频方案与任务、剪辑、审读、删除与恢复。集合不会因阅读指导、搜索或聊天阶段改变。所有业务工具仍有各自明确的输入/输出 Schema，没有任意 JSON 执行入口。

较少使用的全局工作流注册/默认管理、算力管理、语义索引维护等保留在 `--profile full`，也可通过已有网页配置完成。完整集合由明确的连接配置启用，不在对话里偷偷改配置临时解锁。`full` 不扩大凭证权限，服务仍检查实际权限与启用状态。Codex 默认完整集合。

## 验收范围

本轮真实宿主、指导读取、正常对话和本机正式更新的结果记录在 docs 的对应实施证据中。此前资源0.60.0/112工具的删除恢复验证不代表本轮自动选择指导已通过；文件、协议、真实对话、正式数据与画面质量分别验收。

格式依据：[专家规范](https://open.workbuddy.cn/docs/expert)、[连接器规范](https://open.workbuddy.cn/docs/connector)、[技能规范](https://open.workbuddy.cn/docs/skill)。这里是 WorkBuddy 外部客户端的专家配置，不在 NarrativeOS 内运行创作 Agent，不另设创作模型。
