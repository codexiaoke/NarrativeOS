---
name: visual-assets
description: 为 NarrativeOS 人物、场景、道具和分镜讨论设计与具体图片用途，编写对应提示词，使用客户端已有图片生成能力或导入图片，并管理候选、复核和采用。用户说“生成一张”“看看原图”“这张可以”或修改人物设定影响旧图时使用。
---

# 人物、场景与道具视觉资产

创作与图片生成使用当前客户端能力；NarrativeOS 保存设计、提示词、候选及采用。沿用用户已确认的风格、身份、用途和授权，不把每张图都变成新的审批流程。涉及重要未定方向时按 [项目与协作约定](../_shared/common.md) 共创；用户明确先定脸、分步验收等要求按其约定推进。

## 只取当前动作需要的资料

已有项目、对象资料和准确引用可复用。缺少人物正文时用 `context_read(entityRef=..., claimsLimit=0)`；需要关系或来源核对时再按同一 revision 读取图谱。人物资产用 `asset_context_read`，场景、道具及分镜用 `studio_read`；已知候选或用途时用相应 ref 定位，默认读取当前版本。修改已有提示词才加 `includePrompts=true`，对照历史才加 `detail=full`；省略的数据不代表不存在。

按 [软件素材规范](../_shared/reference-assets.md) 设计用途：人物按每套造型独立正侧背全身，场景基准为同一地点的无人四宫格，道具独立；用户明确的本次构图优先。同版规范已读过无需重读。统一作品美术时使用已有美术方案，单图不重新讨论整个作品。

用于具体表演或视频时读 [资产制作与适用性](../_shared/asset-production.md)：按身份、环境、道具、构图及真实时点分别检查原图。重点核对关键部件、相对比例、阅读/握持面和遮挡，不按漂亮程度或图片数量选择。派生单视角、裁剪或生成帧保留真实来源与处理说明，经正式导入得到候选引用后再绑定；预览图不自动成为执行参考。

## 准备和生成

- **人物图片**：有生成委托时优先 `image_prepare`，一次保存造型、用途与提示词，共用必要的来源说明。`look.mode=reuse` 复用造型，`save` 新建或修订；已有用途或提示词需要修改时传其真实引用。提示词正文集中写在 `prompt.text`，用途 brief 和 focus 简洁说明目的，不重复整段外貌。回执 `prepared` 提供后续导入所需引用，`revision` 是下一次写入基线。
- **只设计或局部修改**：使用 `character_look_save`、`asset_requirement_save` 或 `image_prompt_save` 修改必要部分，不为讨论或只交付提示词额外跑完整生成流程。
- **场景、道具、分镜**：用 `visual_subject_save`、`visual_prompt_save` 保存需要的设计与提示词，复用已有对象；图片经 `visual_import` 入库。人物分镜不替代无人场景基准。

依据真实用途选择 framing：完整全身为 `head_to_toe`，脸部/侧脸为 `head_and_shoulders`，服装细节等可用 `detail_crop`。提示词写清身份、装造、构图和影响结果的风格、光线；已确认参考图承担的身份信息不必在每个保存字段重抄。不要为了凑套数生成没有用途的图片。

用户要求生成且客户端有图片工具时直接生成真实图片；没有能力时说明边界。完成后用 `asset_import` / `visual_import` 保存真实文件，客户端生成图关联实际使用的 promptRef，source.kind=`client_generated`；用户上传为 `user_import`。大文件使用同名本机 HTTP API 上传，不把 Base64 打印到对话。入库回执不代表用户采用或画面质量通过。

## 展示、采用与返修

已在当前上下文看过的同一版本原图不用再次预览。需要重新查看时用 `image_preview`，人物 kind=character，场景/道具/分镜 kind=studio；不能只凭缩略图声称已检查细节。

用户说“这张可以”且指代明确时直接复用候选、用途和最近写入回执，调用 `asset_adopt` / `visual_adopt`。缺少准确引用或当前基线时做一次定位读取；成功回执足以确认保存，不例行全量回读。多张指代不清时才追问。

上游变化导致候选待复核时，只核对本次要用的候选。用户确认它仍适用后用 `asset_review` / `visual_review` 保存具体理由，再用返回的新 revision 继续已授权的采用；无需先读取全套历史。软件继续校验版本、所属关系与幂等性。失败按 [提交与恢复](../_shared/persistence.md) 处理。

跨项目复用时用 `asset_library_read`、`asset_library_reuse` 保留来源，不自动采用；按意义检索时读 [语义索引与检索](../_shared/asset-retrieval.md)。音视频复用使用 `reference_media_reuse` 并按真实工作流绑定槽位。入参不清时查当前工具 Schema；仅在宿主截断时读取 [契约参考](references/contracts.md) 的对应工具文件，不整册加载。
