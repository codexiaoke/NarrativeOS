# WorkBuddy 统一入口与专业指导

按 [WorkBuddy 接入说明](../integrations/workbuddy/README.md)安装连接器。可以通过作品助手进入，也可以在宿主的个性化设置中添加[普通对话接入指令](../integrations/workbuddy/README.md#普通新聊天自动接入指令)。

## 从查看作品开始

在新对话里输入“看看我现在有哪些作品，先别修改”。选定作品后，客户端可以通过[作品概览](43-workbuddy-project-overview.md)读取分集与最近的工作进度。

## 读取专业指导

客户端通过 `narrativeos_guide` 获取剧本、分镜、素材、审读、视频和剪辑等主题的指导。专业内容来自仓库中的 `skills`，与 Codex 共用。调用时通过 `guideRef` 按需读取，业务操作仍由各自的工具执行。

默认的 `creation` 配置提供常用创作工具。全局工作流、算力控制和语义索引等管理动作可以在网页操作，也可以在连接时显式选择 `--profile full`。
