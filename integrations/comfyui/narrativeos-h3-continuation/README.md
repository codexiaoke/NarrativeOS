# NarrativeOS H3 AV潜空间续接节点

这是一组可审阅、独立安装的原子节点，适配 `NarrativeOSOutputPack` 的 `latent.0.0` 视频与 `latent.0.1` 音频 safetensors。不是AI搅拌手导演台的复制版，不运行整份时间线，不选择候选或自动返修。软件仅给用户导出的API图中声明的端口传值，不自动安装、接线或替换工作流。

把本目录完整复制到现有ComfyUI的 `custom_nodes/narrativeos-h3-continuation`，在没有生成任务时重启ComfyUI。依赖是ComfyUI已有的PyTorch、safetensors和aiohttp，不需要新模型。请保留原有INT8模型、LoRA、`er_sde`、噪声表和VAE。

`NarrativeOSH3LatentLoader` 的 `filename` 和 `sha256` 要在软件中映射为专用潜空间槽位。二进制通过 `POST /narrativeos/latent` 上传，不经过图片上传接口，不进LLM上下文。仅接受本机内容地址归档，512MiB上限；重新核对header、张量offset、AV时钟、有限值与SHA256。文件和哈希都为空时明确旁路；仅一个为空会报错。

采样输出如包含旧的 `noise_mask`，归档会出现 `latent.1.0`/`latent.1.1`；这对可选mask必须形状正确、数值位于0–1，并一并通过哈希和文件校验。Loader仅恢复已采样的AV `samples`，不把历史mask施加到下一段；新段mask由当前明确选择重新构造。

`NarrativeOSH3Continuation` 接收原有positive、新建空AV target、Loader的source_latent；输出的positive和target接回原采样器。输入源结束点、上下文都是**原始候选的24fps帧边界**，此节点要求合法17k+5边界并直接报错，不静默对齐。上下文小于target原始窗口；一次原始窗口仍不能超过本项目15秒上限。画布不一致会拒绝，绝不暗中做VAE编码回退。

三种显式策略：

- `guide`：原生AV guide，目标保持空白且无mask；不会冻结重叠画面。
- `masked`：复制AV上下文到目标前缀，前缀AV mask为0、净新增mask为1；必须传入原MODEL以检测其真实音画mask能力，不改变MODEL。
- `guide_redraw`：复制AV上下文，前缀mask为用户明确的 `redraw_strength`（大于0且不超过1）；这是**静态AV noise_mask**软重绘，不是AI搅拌手的分段渐变或逐步remask实现。仍需传入原MODEL检测能力。

采样、视频及原声输出保持完整原始窗口，`continuation_report` 明示source/context、新增区间、音频累计边界、策略和未修改模型/采样器。软件预览与剪辑可按新增区间选择，不隐式裁掉归档。节点也将同一JSON写入Comfy `/history` 的本节点 `ui.text`；工作流声明 `continuationControls.reportNodeId` 后，软件仅回收该准确节点的限长typed报告，另存本机 `continuation-report.json`，标明来源是history，不改远端原OutputPack清单。未声明报告节点或未回收时，不能把STRING输出冒充已有本机归档。

源码与CPU张量/文件校验能验证切片、mask与文件安全，不能证明云端ComfyUI版本、混合量化模型采样兼容或成片接缝已通过。`qualityAccepted`始终为false，仅表示待实片判断。不得把它当作语义质量评分。
