---
name: visual-assets
description: 为 NarrativeOS 人物、场景、道具和分镜讨论设计与具体图片用途，编写对应提示词，使用客户端已有图片生成能力或导入图片，并管理候选、复核和采用。用户说“生成一张”“看看原图”“这张可以”或修改人物设定影响旧图时使用。
---

# 人物、场景与道具视觉资产

使用当前客户端提供的图片生成能力；NarrativeOS 保存人物、造型、用途、提示词、图片来源和采用记录，不另启内置创作模型。首次处理本轮项目时读 [项目与协作约定](../_shared/common.md)，用 `context_read` 找到本次对象；人物用 `asset_context_read`，场景、道具和分镜用 `studio_read` 读取资产现状。用户已给出的造型或用途不要重问；没有当前动作必需的答案时，只追问会明显改变画面的一点。

处理视觉资产前读 [软件素材规范](../_shared/reference-assets.md)，场景与道具用 `studio_read` 读取，按规范选择对应业务入口；场景基准始终先准备无人物四宫格，不能提前生成带人物分镜来替代。

## 人物设定落实到具体用途

造型写清可辨认的外观和服装，明确用户给定事实与 AI 建议。用 `character_look_save` 保存或修订造型。每个实际需要的用途用 `asset_requirement_save` 单独记录：人物基准三视图使用 `full_body`，在 brief 中明确每人每套造型的正面、侧面、背面；补充用途 `face_closeup` 辨认脸部，`full_body` 核对全身，`side_profile` 核对侧脸，`expression` 核对表情，`outfit` 核对服装细节，`action_pose` 核对动作姿态。没有当前制作需要时不凑套数。

根据当前人物、造型和图片需求撰写可直接用于生成的提示词，并在生成前用 `image_prompt_save` 保存。三视图用当前接口的 `head_to_toe`，明确正面、侧面、背面完整全身、等高对齐、同一身份装造；脸部与侧脸用 `head_and_shoulders`；表情可用头肩或 `detail_crop`；服装按部位选头肩、全身或局部细节；全身与动作姿态用 `head_to_toe`。各用途共享身份特征，但分别写清本次构图和关键细节。只写真正影响结果的风格、光线及限制，不以字数或重复形容词代替效果；不要把尚未确定的故事事实写成定案。

## 生成、导入与比较

复用已有作品素材先用 `asset_library_read` 搜索可读取目录。图片按目标真实用途通过 `asset_library_reuse` 保存新候选及来源说明，不自动采用；待复核来源先在来源作品核对。音视频用 `reference_media_reuse` 导入为参考；生成视频须引用具体已完成任务及文件，参考仅支持16MB以内 MP4，大文件或其他格式先由外部工具处理，不能静默改原视频。复用后仍要按当前任务明确选择工作流槽位。

场景、道具和分镜走 `visual_subject_save` → `visual_prompt_save` → 客户端生成 → `visual_import`，查看原图用 `image_preview(kind=studio)`，用户认可后用 `visual_adopt`；版本变化的旧图用 `visual_review` 记录复核。先核对 `studio_read` 的真实引用与版本，不能误用人物资产接口。场景生成提示词按软件素材规范明确四宫格、无人和共享空间。以下人物资产流程只用于人物。

用户要求生成且宿主有内置图片生成工具时，使用该工具生成真实图片；没有时明确说明能力边界，不宣称已生成。用户也可以直接导入现有图片。把实际图片字节经 `asset_import` 保存为候选，客户端生成的图片关联真实使用的 `promptRef`，来源标为 `client_generated`；用户上传标为 `user_import`。只记录确知的客户端、模型和参数，未知值留空。文件较大时通过同名本机 HTTP API 上传，避免把 Base64 图片放进对话。导入成功仅代表候选入库，不能替用户采用。

用户需要看清或比较时，先从 `asset_context_read` 的候选找到 `assetRef`，用 `image_preview` 的 `kind=character` 读取可供当前客户端查看的原图；多张依次读取，再给出网页原图对比入口。不要仅凭缩略图声称画质已通过，也不要把本机媒体路径或内部 ID 当作普通用户需要输入的内容。反馈“这张可以”时，先从当前上下文确定具体候选和用途；如果有多张可能被指代，问清是哪张。确定后用 `asset_context_read` 获取最新媒体 revision 和候选引用，调用 `asset_adopt`，再核对采用记录。已有明确采用授权不重复询问。

人物、造型、图片需求或提示词变化后，读 `asset_context_read` 的 `requirementReviews`、`promptReviews` 和 `candidateReviews`，指出受影响的候选及原因。待复核的旧图不能静默采用。用户对照当前设定确认旧图仍可使用时，用 `asset_review` 记录具体核对理由，再读取状态；这不等于采用。若不再适用，则更新需求或提示词、重新生成，保留旧版本供比较。写入失败时按 [提交与恢复](../_shared/persistence.md) 对账；实际入参以工具 Schema 和 [契约参考](references/contracts.md) 为准，不臆造字段或引用。
