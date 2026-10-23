# V8 在 AMD gfx942 上的部署版本

根据用户 2026-10-23 的明确委托，从全局 `V8 原INT8｜可选参考图（最多7张）｜潜空间续接 guide` v2 导出独立 AMD 兼容图。原工作流不覆盖，应用运行时也不自动转换工作流。原图指纹为 `855265b50e85edf51b2a131c60da242f1efb506527e1396b9318d264c0723fc7`。

`workflow-api.json` 现为 43 节点的完整通用图，`workflow-ui.json` 是同图的可编辑界面版本，另含一个使用说明节点。支持最多 7 张参考图、3 路参考视频、3 路独立参考音频、每路视频的可选配套音轨，以及可选 AV 潜空间 guide 续接。`input-mapping.json` 包含 13 个可选媒体入口及 AV 归档入口。

用户于 2026-10-23 明确要求补齐通用工作流。核对发现全局常用 V8 guide 原图只有七图及续接；服务器早先的 `H3-20step-Realism-720p-BF16` 已有 9 图、3 视频、3 音频可选输入。本次只复用其媒体加载实现和接线方式，核心继续使用 V8 原 INT8 与十步采样链。原图与此前两图实测示例保留。

全部参考及提示词的模板默认值留空。`H3OptionalImage/Video/Audio` 对空值和 `(skip)` 返回 `None`，H3 原生参考节点跳过空槽，不填充占位素材，不在提交时改写图。视频转换为 24fps；参考按不超过 15 秒准备，加载器为时间戳保留 0.1 秒容限。H3 根据目标帧数及自身 17k+5 网格处理输入。`include_audio` 默认关闭，开启后同一加载器的第二输出连接同编号视频音轨端口。

提示中的编号按每类实际非空参考的端口顺序连续排列。启用的视频配套音轨先占用 `<Audio j>` 编号，独立音频排在这些音轨之后；没有启用视频音轨时，三路独立音频即 `<Audio 1>` 至 `<Audio 3>`。

## 保留与适配

原始模型文件名、权重、两个 LoRA 强度（Turbo 0.75、电影质感 0.5）、`er_sde`、10 步 ManualSigmas、随机种子、1376×768、24fps、视频/音频 VAE、H.264 CRF16、AV 续接及输出链均保留。默认请求 10.125 秒，243 帧；单次仍须遵守 15 秒上限。

仅做三项明确的环境适配：

| 原节点 | AMD 图处理 | 原因 |
| --- | --- | --- |
| 748 `ModelAttentionBackend` / comfy kitchen attention | `H3AiterDenseAttention`，AITER BF16 dense attention | comfy-kitchen 0.2.35 的 HIP 验证清单不含 gfx942；没有伪装启用原 INT8 attention |
| 665 `WJILatentPreset` | 665、666 两个原生整数节点，输出原宽高 | 未找到该镜像专用节点的公开源码；原图只消费宽高输出 |
| 3871 `ZealmanH3ApplyUniBlockSwap` | 移除，677 接回 3870 | 未找到公开源码；本机 192 GB 显存先验证无需单层换出 |

本次补全另将时长节点 132 从 `PrimitiveFloat` 换成已安装 KJNodes 的 `FloatConstant`，端口仍为 `value`，数值仍为 10.125。前者的前端 0.1 步长会在导入时舍入为 10.1；后者可无损回读原值。该项只处理数值输入精度，不改变模型、采样或帧数公式。

改变了 attention 的数值实现，不能据此声称与 NVIDIA 原图逐像素相同。INT8 主模型与文本编码器仍为原来的 INT8 文件；BF16 指此处 attention 的计算精度。`h3_aiter_dense.py` 复用该用户服务器已有的 AITER 节点，只对 H3 的 56 头、128 维 FP16/BF16 路径启用，其他情况回退 PyTorch。

## 模型和节点

`v8-models-manifest.json` 固定 7 个文件的字节数、SHA256 与来源，共 54,864,827,276 字节。包含原主模型、文本编码器、两个 VAE、两个 LoRA 以及预览用 `taeh3`。主模型和 Turbo 同时记录经 SHA256 比对一致的魔搭镜像。电影质感 LoRA 的源文件名含空格，部署别名按原图保留；内容哈希不变。

服务器模型实体放在 `/mnt/workspace/model-store/narrativeos-v8`，ComfyUI 按文件软链接。`/mnt/workspace/comfy-deploy/v8-deployment` 保存恢复脚本、清单、原图和运行证据。日常入口为 `bash /mnt/workspace/comfy-deploy/comfy.sh start`，启动校验环境及文件，不更新依赖。

`node-sources.json` 固定 Easy Use、Comfyroll、KJNodes、VideoHelperSuite、Memory Cleanup 和 ReservedVRAM 的仓库提交。另安装本仓库的 `../narrativeos-h3-continuation` 和 `tests/acceptance/comfyui/output-pack-node`。依赖锁只包含此次增加的节点依赖；底座沿用服务器原来的完整 runtime-lock。

`optional-media/` 保存服务器原有 `h3_optional_media` 扩展的准确源码快照及 SHA256 来源记录；部署位置为 `/mnt/workspace/ComfyUI/custom_nodes/h3_optional_media`，备份位于 `/mnt/workspace/comfy-deploy/v8-deployment/optional-media`。这三个节点在此次改图前已经加载，无需升级依赖或重启运行中的 ComfyUI。实例恢复入口读取更新后的完整 API 图，检查范围也随之覆盖这些输入节点。

Easy Use 使用 diffusers 0.40.0，以保留原 huggingface-hub 1.28.0。ROCm 7.2、PyTorch 2.12.0+git6bbd260、ComfyUI d0632a6、Triton 和 Kitchen 的包版本均未升级。Kitchen 0.2.35 应用了下述明确记录的源码补丁。

## 验证状态

2026-10-23 后续性能排查发现，早先小尺寸 attention 检查不足以覆盖真实长序列：原 AITER 节点在 133,588 token 的交错 QKV 上输出有限但数值错误。因此，下述旧成片只证明执行和文件链路完成，不能证明 attention 数值或成片质量合格。现节点对大跨度张量连续打包，必要时按独立头和批次分块，保持全量 attention、原精度及模型/采样参数；已通过 82,079、133,588 token 和强制分头的真实 GPU 数值检查。详见 [优化与长序列修复](../../../docs/evaluations/2026-10-23/aliyun-v8-optimization/README.md)。

2026-10-23 已完成 7 个模型的大小及 SHA256 校验，实际 `/object_info` 中本图无缺失节点。AITER 在真实 GPU 上完成 256/1024/4096 token、两种张量布局的 6 项数值检查：输出均有限，相对 FP32 PyTorch SDPA 的 L2 误差约 0.21%–0.23%，实际载入 MI308 内核。

完整图已实际产出 243 帧 / 10.125 秒首段，并使用其真实 AV 归档完成 56 帧 / 2.333 秒原生 guide 续接。两次均通过完整视频解码、音轨/潜空间与文件哈希检查，结果已保存到本机。首段总耗时 1212.620 秒，短续接 341.249 秒。服务进程重启已验证；整台实例重启、NarrativeOS 后台直连、7 张同时输入和最终艺术质量没有因此推定通过。详见 [本次真实运行记录](../../../docs/evaluations/2026-10-23/aliyun-v8-amd/README.md)。

## 长序列 INT8 内核修复

首轮完整测试 `redacted-reference-1` 失败，未产生成片。AITER 已实际处理 82,079 token 的 BF16 attention；错误发生在后续 MLP 的 Kitchen Triton INT8 线性层。其 82,079×28,672 输出有 2,353,369,088 个元素，原内核以 32 位整数乘步长导致越界。

`kitchen-int8-int64-index.patch` 对两个 INT8 矩阵内核的行列偏移提前转 int64，不改变量化、权重、采样或矩阵数学。`ensure-kitchen-index-fix.py` 校验 0.2.35 和补丁前后文件 SHA256；已应用则只验证，未知源码拒绝覆盖，应用前保留备份。服务器启动已加入此校验。

真实 gfx942 GPU 验证包含两种 scale 布局的小矩阵和原失败尺寸：全部输出有限，小矩阵抽样完全一致；大矩阵抽样相对 FP32 累加参考的 L2 误差为 0.00001646。重现脚本位于 `tests/acceptance/comfyui/h3-v8-amd-int8-index-smoke.py`，运行时显式传入证据输出目录；不能在无 AMD GPU 的普通测试中执行。随后按完全相同的首段请求重跑成功；原失败记录保留在本次验收证据中。

## 打开与恢复

日常使用在 ComfyUI 工作流列表打开 **`V8-AMD-7image-3video-3audio-AV-guide`**。图片、视频、独立音频各有独立分组；填入需要的素材，其余留空。独立生成时 AV 文件与 SHA256 留空；续接时明确指定同一份上段归档、SHA256、源段截止帧与上下文帧数。生成的原声、视频及 AV 潜空间继续由原输出链保存。

`V8-AMD-gfx942-2ref-guide-example` 与 `V8-AMD-gfx942-AV-guide-example` 保留作为此前真实测试的两图示例。它们不代表完整通用图。完整图的来源对比、回读、空槽与真实混合输入测试见 [多模态补全验收](../../../docs/evaluations/2026-10-23/aliyun-v8-multimodal/README.md)。

实例重新开启后执行 `bash /mnt/workspace/comfy-deploy/restore-instance.sh`，恢复 EasyTier、AITER 缓存和字体链接，再启动并检查 ComfyUI。EasyTier 程序现直接保存在工作空间，避免 `/opt` 清空后失效；原网络身份、模型和采样参数保留。日常仅启动 ComfyUI 仍可使用 `comfy.sh start`。范围、日志与部署方式见 [实例恢复说明](recovery/README.md)。完整实例重启未实测。

DSW 网关会把 NarrativeOS 后台请求重定向到阿里云登录页；EasyTier 恢复后，使用 `http://192.0.2.20:8188` 直连。用户于 2026-10-23 明确选择已部署文件作为全局通用工作流后，已原样登记为 **V8 原INT8｜AMD通用｜7图3视频3音频｜AV潜空间续接** v1，并设为全局默认；默认服务器为 **阿里云 AMD｜V8 通用**，并发上限 1。

登记来源记录保留用户本次选择、原 V8 来源及 Codex 按委托适配的事实，没有声称用户重新手工导出。新项与原 5090 工作流分别保存，历史版本和已生成视频不变。示例作品当时唯一待执行的 G2 返修方案另存 v5，完整保留提示词、六张参考图、14.375 秒请求、原 AV 来源及时间窗口，改用 AMD 工作流并迁移待执行任务。后续未显式选图的新方案使用全局默认；其他已完成方案仍保留实际执行时的旧版本。详见 [应用切换记录](../../../docs/evaluations/2026-10-23/aliyun-v8-global-switch/README.md)。
