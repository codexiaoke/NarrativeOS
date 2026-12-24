# 输出归档试验节点

用户授权在 V8 原模型、原 LoRA、原采样设置上增加输出保存；这是独立验收原型，不随正式软件安装，也不是自动改写工作流功能。

安装：把本目录复制为 ComfyUI/custom_nodes/narrativeos_output_pack，空队列时重启 ComfyUI。节点接解码 IMAGE、同源 AUDIO 和解码前 LATENT；透传 images/audio 给原 VHS_VideoCombine，并将第三个 STRING 输出接其 filename_prefix。节点自身不调用生成模型、不修改输入张量。

每次执行生成独立目录 narrativeos_packs/<随机ID>，保存首帧、末帧及末尾附近一个候选帧、float32 WAV、可选 safetensors latent、实际 API 图和文件哈希清单。PNG 是解码像素量化到8位后无损压缩，非原浮点图像；WAV保留解码float32样本。候选帧不代表艺术质量通过。H3 NestedTensor 以分流张量及类型树存档，未宣称可直接被其他插件读取或已验证续拍。

manifest.status=auxiliary_files_saved 只表示辅助文件写入成功；原视频由下游原节点另行写入。同目录存在辅助文件不代表视频已成功，需核对 ComfyUI 任务完成和视频输出。若下游失败保留该辅助目录以便诊断，不冒充整段完成。

本机基础测试：python3 tests/acceptance/comfyui/test_output_pack.py。完整张量和生成测试需要真实 ComfyUI 环境；本机无torch，基础测试不代表真实生成通过。当前正式 NarrativeOS 仅自动回收视频，测试期间辅助文件需另行收集并核对清单。
