# Seedance：AutoDL API 项目应用

用于已选 Seedance 的提示编写、方案绑定与生成。先复用用户选择和同版 `video_plan_read.apiRequest`；新方案从 `video_api_read` 读取准确模型。不能因旧工作流、旧提示或历史默认项改用另一模型。模型能力依据[火山方舟创建任务 API](https://ark.volcengine.com/region:cn-beijing/docs/create-video-generation-task-api)、[查询 API](https://docs.volcengine.com/docs/ark/get-video-generation-task-api)及[2.5 教程](https://docs.volcengine.com/docs/ark/seedance-2-5)；供应商地址与可用模型以 [AutoDL 模型广场](https://www.autodl.art/) 和真实目录为准。上游能力、供应商转发和实片质量分别验收。

## 只读取当前版本的写法

| 实际所选模型 | 本轮按需读取 | 成文方式 |
| --- | --- | --- |
| Seedance 2.0、2.0 Fast、2.0 Mini | [2.0 系列提示写法](seedance-2-0-prompting.md) | 镜头序号与动作先后；Fast、Mini 暂以2.0方法为起点，具体响应待各自实测 |
| Seedance 2.5 | [2.5 提示写法](seedance-2-5-prompting.md) | 镜头顺序，或有实际时间安排时使用整数秒区间 |

只加载当前模型分支；不读取其他模型的专用格式与样例。若用户从旧模型改用 Seedance，保留获准剧情、对白、拍法与参考，重新整理目标模型正文及来源说明，不沿用旧字段包装、说话人标签或时间格式。新的提示和方案按正式版本保存，旧任务与候选不改写。

## 已接入范围

| 模型 | 软件支持的输出分辨率 | 独立参考图上限 |
| --- | --- | --- |
| Seedance 2.0 | 480p、720p、1080p | 9 |
| Seedance 2.0 Fast | 480p、720p | 9 |
| Seedance 2.0 Mini | 480p、720p | 9 |
| Seedance 2.5 | 480p、720p、1080p | 30 |

四个版本均支持文本或文本＋独立参考图；当前适配不包含音视频参考、首尾帧、视频编辑/延长、潜空间或 Draft 二阶段生成。上游2.5支持更长片段，NarrativeOS仍沿用用户的单次15秒上限；显式选择4至15秒整数，不用 `duration=-1` 让模型自行决定计费片长。不因价格或参数不匹配自行换版本、降分辨率或静默丢弃输入。

## 提示与输入

Seedance 使用单一中文自然语言正文：按真实参考说明用途，再表达整体场面、动作顺序、摄影与声音，不要求固定标题数量。对话保留剧本原句，明确说话人、表演、现场或内心声。默认1.5×整体动作与对白节奏写在实际正文中，用户具体速度要求覆盖默认。切点和倍率是表达意图，须在实片复查。

先按原图确认独立人物设定板、道具和无人场景适用性。保存 `references` 时实际第1张为 `slotId=image:1`，依次到 `image:N`；提示可用 `@图像1` 对应第一张，编号只计算真正输入的图片，不把人物编号与图片编号混用。人物镜头不能用含人物场景构图或分镜图代替基准，不传首尾／中间帧或视频抽帧，不重复、裁剪或补图凑槽。边长需300至6000像素，宽高比0.4至2.5，软件不自动修图。

人物仍按同张设定板的大幅脸部特写与正侧背全身三视图制作；场景仍是无人静态空间四宫格。[官方2.5差异说明](https://docs.volcengine.com/docs/ark/seedance-2-5-prompt-guide?lang=zh)不建议2.0使用多视图主体图，2.5支持多视图但不保证复杂参考稳定。将其记录为所选版本的适配风险，不自行拆板、裁图、改素材规范或换版本，也不声称四个模型已经实测通过。

从 `video_api_read` 复用准确 `modelId`；AutoDL当前2.5显示名含不换行连字符，目录保留其真实字节，不能手打近似名称。`api` 还需明确 `resolution`、`ratio`、`generateAudio`、`watermark`。`generationMode=independent`，`generationDuration` 保存秒数。不填工作流或服务器引用；当前适配只接收单一 `positive` 正文，旧提示的 `global` / `negative` 如有有效创作要求，由当前客户端在授权内整理成可审阅正文，不静默丢弃或假定软件会拼接。

`video_prompt_save.modelContext` 记录本次准确 `modelId`、实际纯文本或独立图片参考模式、已读指南链接及核对日期；没有官方固定修订号就记录核对日期，不伪造模型版本。官方[技能目录](https://docs.volcengine.com/docs/ark/ark-document-skills?lang=zh)分别提供 `sd2-pe` 与 `sd25-pe`；本项目维护适合自身素材、授权和 API 边界的指导，不自动安装或更新外部技能，不把其网页编辑流程搬进正式任务。

提交前读准确 `video_plan_read`，核对 `apiRequest`、全部分镜、实际参考、时长及已有复核提醒。保存方案不会生成，后台任务不会采用候选；回收后按 video-review 实看动作并试听原声，再按用户授权选择采用。提交状态未知时按共享制作规范核对准确云端编号，不重发付费请求。
