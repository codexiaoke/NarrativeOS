# Seedance：AutoDL API 项目应用

2026-11-02 用户明确以 Seedance 为主要生成模型，并要求纳入 AutoDL 当前提供的全部四个版本。模型能力依据[火山方舟创建任务 API](https://ark.volcengine.com/region:cn-beijing/docs/create-video-generation-task-api)、[查询 API](https://docs.volcengine.com/docs/ark/get-video-generation-task-api)及[2.5 教程](https://docs.volcengine.com/docs/ark/seedance-2-5)；供应商地址与可用模型以 [AutoDL 模型广场](https://www.autodl.art/) 和 `video_api_read` 为准。上游能力、供应商转发和实片质量分别验收，不把兼容文档当作真实生成证据。

## 已接入范围

| 模型 | 软件支持的输出分辨率 | 独立参考图上限 |
| --- | --- | --- |
| Seedance 2.0 | 480p、720p、1080p | 9 |
| Seedance 2.0 Fast | 480p、720p | 9 |
| Seedance 2.0 Mini | 480p、720p | 9 |
| Seedance 2.5 | 480p、720p、1080p | 30 |

四个版本均支持文本或文本＋独立参考图；当前适配不包含音视频参考、首尾帧、视频编辑/延长、潜空间或 Draft 二阶段生成。上游2.5支持更长片段，NarrativeOS仍沿用用户的单次15秒上限；显式选择4至15秒整数，不用 `duration=-1` 让模型自行决定计费片长。不因价格或参数不匹配自行换版本、降分辨率或静默丢弃输入。

## 提示与输入

Seedance 使用单一正文文本，不套 H3 的 JSON 字段、Subject/Picture 标签和六段结构。用当前官方提示习惯明确人物、场所、动作先后、摄影与声音；对话沿用剧本原句并标明说话人。默认1.5×整体动作与对白节奏写在实际正文中，用户具体速度要求覆盖默认。模型并不承诺精确执行倍率或秒点，须在实片中复查。

先按原图确认独立人物设定板、道具和无人场景适用性。保存 `references` 时实际第1张为 `slotId=image:1`，依次到 `image:N`；提示可用 `@图像1` 对应第一张，编号只计算真正输入的图片，不把人物编号与图片编号混用。人物镜头不能用含人物场景构图或分镜图代替基准，不传首尾／中间帧或视频抽帧，不重复、裁剪或补图凑槽。边长需300至6000像素，宽高比0.4至2.5，软件不自动修图。

从 `video_api_read` 复用准确 `modelId`；AutoDL当前2.5显示名含不换行连字符，目录保留其真实字节，不能手打近似名称。`api` 还需明确 `resolution`、`ratio`、`generateAudio`、`watermark`。`generationMode=independent`，`generationDuration` 保存秒数。不填工作流或服务器引用，不将H3全局/负向字段静默拼入或丢弃；需要这些内容时由当前客户端按真实创作委托整理成可审阅的单一正文再保存。

提交前读准确 `video_plan_read`，核对 `apiRequest`、全部分镜、实际参考、时长及已有复核提醒。保存方案不会生成，后台任务不会采用候选；回收后按 video-review 实看动作并试听原声，再按用户授权选择采用。提交状态未知时按共享制作规范核对准确云端编号，不重发付费请求。
