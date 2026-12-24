# 45 外部视频 API 与 AutoDL Seedance

日期：2026-11-02。

## 当前决定与实现

用户明确要求视频生成同时支持外部 API，以 AutoDL 为第一个适配供应商，主要使用 Seedance，并要求纳入当前全部四个版本：2.0、2.0 Fast、2.0 Mini、2.5。此前“视频仅使用用户 ComfyUI 图”的来源限制由本次决定扩展；ComfyUI 原图不改写、单次15秒上限、独立参考图、外部客户端负责内容判断等约束继续执行。

`contracts/production/video-api` 定义显式模型及参数契约；`core/ports/video-api` 隔离远端调用；`adapters/autodl-video` 实现 AutoDL 转发的 Ark 协议。MCP、HTTP、网页使用同一制作服务与正式数据，不增加内部创作模型。图片候选从正式资产解析，保留人物/道具/场景关联、版本、来源与哈希；没有参考时允许纯文本生成。

方案通过可选 `api` 与原 `workflowRef/workflowVersion` 选择生成来源；两者不能混用，API 不伪造工作流图或节点。`video_plan_save` 保存模型、分辨率、画幅、是否有声、水印、正文准确版本与有序图片引用，`generationDuration` 为4至15秒整数。原生多镜头安排和节拍仍是外部客户端保存的创作意图，不表示供应商已准确执行。模型、参数、提示与图片固定在方案版本上，旧任务不跟随新版方案切换。

| 模型 | 当前适配的分辨率 | 独立参考图上限 |
| --- | --- | --- |
| Seedance 2.0 | 480p、720p、1080p | 9 |
| Seedance 2.0 Fast | 480p、720p | 9 |
| Seedance 2.0 Mini | 480p、720p | 9 |
| Seedance 2.5 | 480p、720p、1080p | 30 |

当前适配文本及独立参考图，未接入音视频参考、首尾帧、视频编辑/延长、潜空间续接、4K或 Draft 二阶段生成。2.5上游更长时长不覆盖本软件15秒上限，不使用自动片长 `-1`。Fast/Mini 的1080p输入直接拒绝，不降分辨率。图片仅使用已有独立人物设定板、道具和无人场景；软件检查来源引用、用途类型、版本、尺寸、顺序与重复哈希，不判断图片语义或自动裁剪。

## 使用与恢复

- 网页“设置 → 视频 API”保存具有 Seedance 调用权限的 AutoDL 大模型 Token、启用状态和并发上限。配置仅管理员可写，Token仅进本机私有配置，不进入作品、任务、MCP或配置回包；与 AutoDL 算力实例开发者 Token 分开。留空保留原 Token，显式移除时同时停用。
- `video_api_read` 为固定常用工具，返回模型目录及明确参数范围；保存与提交仍用 `video_plan_save` / `video_job_submit`，API 不传工作流、算力服务器或任意 JSON。客户端入口增加两项能力：`video_api_read` 与 `video_job_reconcile`；无算力控制配置时完整集合111项，bootstrap启用算力适配时117项，常用集合71项。
- 单项、重试及批次使用同一持久任务与容量调度。提交前落库，保存云端任务编号后按编号查询；服务重启、聊天关闭和页面关闭均不丢失本地记录。API 不触发实例开机或ComfyUI检查。
- 提交超时、5xx、响应无法解析或缺少编号时保留 `reconciling`，未知任务占用容量且不会自动重发。用户核对供应商调用记录后，可在任务详情关联云端编号，或使用 `video_job_reconcile`；共享服务检查任务权限、控制版本及当前 Token 能否查询该编号，并保存关联说明。接口不能自行证明用户选中的远端任务就是该次提交，用户/当前客户端需核对时间、模型及正文。
- AutoDL 转发的定向取消与按本地请求标识自动对账未验收，当前适配不调用。未提交任务可本地取消；已提交请求取消后继续收回结果。显式结束本地跟踪记录云端未确认，不能直接重试该记录。
- 查询到成功后先持久化输出位置并立即下载；回收失败后按原任务编号刷新URL，不再生成。下载不携带 Token，检查HTTPS、目标地址、重定向、文件大小和超时，并将已验证IP固定到下载连接。文件存储核对视频格式后进入候选。签名URL仅保存在内部任务，不出现在制作/任务读取结果。生成成功、候选采用及实片声画质量保持独立。

## 官方与供应商依据

2026-11-02实读 AutoDL 模型面板，四个版本均标注生成端点为 `https://www.autodl.art/api/v1/ark/v3/contents/generations/tasks`；这与 [AutoDL ComfyUI托管API](https://www.autodl.art/docs/comfyui_api/) 是不同协议。参数及状态依照火山方舟的[创建任务](https://ark.volcengine.com/region:cn-beijing/docs/create-video-generation-task-api)、[查询任务](https://docs.volcengine.com/docs/ark/get-video-generation-task-api)与[2.5教程](https://docs.volcengine.com/docs/ark/seedance-2-5)。

AutoDL 2.5面板名称为 `doubao‑seedance‑2‑5‑260628`，包含U+2011连字符；目录保留供应商显示字节，同时接受官方ASCII形式。提交使用方案中的精确名称，不自动重试另一别名；别名实际可用性须在真实供应商调用中确认。
