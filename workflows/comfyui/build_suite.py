"""Generate English-prompt workflow templates against a ComfyUI node schema."""

import argparse
import copy
import json
from pathlib import Path

from workflow_tools import request, save_graph

ROOT = Path(__file__).resolve().parent
REFERENCE = 'narrativeos_reference_dock.png'
MASK = 'narrativeos_bag_mask.png'
UNION = 'Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite-2602-8steps.safetensors'
TILE = 'Z-Image-Turbo-Fun-Controlnet-Tile-2.1-lite-2601-8steps.safetensors'
BASE_PROMPT = (
    'A photorealistic cinematic still at an old ferry dock in Fujian, China, in summer 2003. '
    'A young Chinese woman with a black ponytail and straight bangs wears a blue floral cotton dress '
    'and a white canvas backpack. Vintage travel suitcases, a white ferry behind her, warm golden-hour '
    'backlighting, soft water reflections, nostalgic 35mm film colors, natural skin texture. '
    'Preserve the reference composition, subject position, pose and luggage arrangement.'
)
POSITIONS = {
    1: (0, 0), 2: (0, 230), 3: (0, 460), 4: (410, 0), 5: (410, 540),
    6: (820, 0), 7: (820, 470), 8: (820, 700), 9: (1230, 0), 10: (1230, 260),
    11: (1640, 0), 12: (1640, 240), 13: (2050, 0), 14: (2050, 240),
}


def add(prompt, key, kind, inputs, title):
    prompt[str(key)] = {'class_type': kind, 'inputs': inputs, '_meta': {'title': title}}


def base(prefix):
    prompt = json.loads((ROOT / 'z-image-int8-reference-img2img.api.json').read_text())
    prompt['6']['inputs']['text'] = BASE_PROMPT
    prompt['12']['inputs']['filename_prefix'] = 'NarrativeOS/' + prefix
    prompt['14']['inputs']['filename_prefix'] = 'NarrativeOS/' + prefix + '_comparison'
    return prompt


def note(text):
    return text + '\n\nAll generation prompts are English. 中文仅用于节点标题。主模型：Z-Image Turbo INT8。'


def generate(specs):
    manifest = []
    results_path = ROOT / 'test-results.json'
    results = json.loads(results_path.read_text()) if results_path.exists() else {}

    def save(stem, name, prompt, description, positions=None, required=None):
        result = results.get(stem, {})
        if result.get('assessment'):
            description = '实测记录：' + result['assessment'] + '\n\n' + description
        save_graph(ROOT, stem, prompt, specs, positions=positions or POSITIONS, note=note(description))
        manifest.append({'stem': stem, 'name': name, 'required_models': required or [], 'status': result.get('status', 'missing_models' if required else 'not_tested')})

    # Create a feathered white-on-black test mask using ComfyUI itself.
    mask = {}
    add(mask, 1, 'SolidMask', {'value': 0.0, 'width': 1024, 'height': 1024}, '黑色背景：保留区域')
    add(mask, 2, 'SolidMask', {'value': 1.0, 'width': 290, 'height': 285}, '左下旅行包区域')
    add(mask, 3, 'FeatherMask', {'mask': ['2', 0], 'left': 24, 'top': 24, 'right': 24, 'bottom': 24}, '羽化矩形边界')
    add(mask, 4, 'MaskComposite', {'destination': ['1', 0], 'source': ['3', 0], 'x': 8, 'y': 590, 'operation': 'add'}, '放置遮罩')
    add(mask, 5, 'MaskToImage', {'mask': ['4', 0]}, '白色修改 / 黑色保留')
    add(mask, 6, 'SaveImage', {'images': ['5', 0], 'filename_prefix': 'NarrativeOS/demo_bag_mask'}, '保存示例遮罩')
    save_graph(ROOT, 'demo-mask', mask, specs)

    p = base('inpaint_bag')
    p['6']['inputs']['text'] = (
        'A bright crimson red canvas duffel bag with brown leather handles, vivid red fabric, '
        'a red travel bag resting on a stone dock in the lower-left foreground. '
        'Photorealistic red cotton canvas texture, warm sunlight and realistic contact shadows. '
        'A woman in a floral dress stands beside the red bag at a ferry dock.'
    )
    # Keep the source at its original size: mask coordinates and compositing stay exact.
    p['8']['inputs']['pixels'] = ['4', 0]
    add(p, 15, 'LoadImageMask', {'image': MASK, 'channel': 'red'}, '修改遮罩：白色改、黑色不动（与原图同尺寸）')
    add(p, 16, 'SetLatentNoiseMask', {'samples': ['8', 0], 'mask': ['15', 0]}, '只对遮罩内潜变量加噪')
    add(p, 17, 'ImageCompositeMasked', {'destination': ['4', 0], 'source': ['11', 0], 'x': 0, 'y': 0, 'resize_source': False, 'mask': ['15', 0]}, '合回原图：遮罩外像素保持不变')
    add(p, 18, 'MaskPreview', {'mask': ['15', 0]}, '遮罩预览')
    p['10']['inputs'].update(latent_image=['16', 0], denoise=0.9, steps=12)
    p['10']['_meta']['title'] = '局部修改采样 / denoise 0.90'
    p['12']['inputs']['images'] = ['17', 0]
    p['13']['inputs'].update(image1=['4', 0], image2=['17', 0])
    p.pop('5')
    save('z-image-int8-local-edit', 'NarrativeOS-局部修改-EN', p,
         '示例：只把左下旅行包改成红色。替换原图时同时替换同尺寸遮罩。建议原图宽高为16的倍数。'
         '\n这是基础模型蒙版重绘；不是专用编辑模型。最终合成保证黑色遮罩区域使用原图像素。',
         positions={**POSITIONS, 15: (410, 540), 16: (1230, 750), 17: (1640, 800), 18: (410, 1100)})

    p = base('outpaint_horizontal')
    p['6']['inputs']['text'] = (
        'A wide cinematic photograph of an old ferry dock in a coastal Chinese town, summer 2003. '
        'A young woman and vintage travel bags in the center, a white ferry across the background. '
        'Continue the stone quay, harbor water and ferry naturally toward both sides of the frame. '
        'Consistent afternoon sunlight, matching perspective, realistic weathered stone, gentle water reflections. '
        'Single continuous photograph, seamless environment.'
    )
    p['5']['class_type'] = 'ImageScale'
    p['5']['inputs'] = {'image': ['4', 0], 'upscale_method': 'lanczos', 'width': 768, 'height': 768, 'crop': 'disabled'}
    p['5']['_meta']['title'] = '工作画幅768×768：非方图请调整宽高'
    add(p, 15, 'ImagePadForOutpaint', {'image': ['5', 0], 'left': 192, 'top': 0, 'right': 192, 'bottom': 0, 'feathering': 96}, '扩图边距：左右各192像素')
    # Encode the padded image with a noise mask for the newly generated border.
    add(p, 16, 'VAEEncodeForInpaint', {'pixels': ['15', 0], 'vae': ['3', 0], 'mask': ['15', 1], 'grow_mask_by': 0}, '编码扩展区域及蒙版')
    add(p, 17, 'ImageCompositeMasked', {'destination': ['15', 0], 'source': ['11', 0], 'x': 0, 'y': 0, 'resize_source': False, 'mask': ['15', 1]}, '合成扩图：中心保留，边缘羽化')
    add(p, 18, 'PreviewImage', {'images': ['15', 0]}, '扩展画布预览')
    p.pop('8')
    p['10']['inputs'].update(latent_image=['16', 0], denoise=1.0, steps=12)
    p['10']['_meta']['title'] = '扩图采样 / denoise 1.0'
    p['12']['inputs']['images'] = ['17', 0]
    p['13']['inputs'].update(image1=['15', 0], image2=['17', 0])
    save('z-image-int8-outpaint', 'NarrativeOS-扩图-EN', p,
         '示例由768×768扩成1152×768。修改扩图节点的left/top/right/bottom，边距使用16的倍数。'
         '\n中心在缩放后的工作分辨率保留；96像素边界参与融合。全新边缘内容需要检查接缝和重复主体。非方图请同时调整工作宽高。',
         positions={**POSITIONS, 15: (410, 790), 16: (820, 750), 17: (1640, 800), 18: (410, 1090)})

    p = base('strength_055')
    for sampler_id, decode_id, save_id, strength in [(15, 16, 17, 0.35), (18, 19, 20, 0.75)]:
        n = copy.deepcopy(p['10'])
        n['inputs']['denoise'] = strength
        n['_meta']['title'] = f'固定种子 / denoise {strength:.2f}'
        p[str(sampler_id)] = n
        add(p, decode_id, 'VAEDecode', {'samples': [str(sampler_id), 0], 'vae': ['3', 0]}, f'解码 {strength:.2f}')
        add(p, save_id, 'SaveImage', {'images': [str(decode_id), 0], 'filename_prefix': f'NarrativeOS/strength_{int(strength * 100):03d}'}, f'保存 {strength:.2f}')
    p['13']['inputs'].update(image1=['5', 0], image2=['16', 0])
    add(p, 21, 'ImageStitch', {'image1': ['11', 0], 'image2': ['19', 0], 'direction': 'right', 'match_image_size': True, 'spacing_width': 16, 'spacing_color': 'white'}, '下排：0.55 / 0.75')
    add(p, 22, 'ImageStitch', {'image1': ['13', 0], 'image2': ['21', 0], 'direction': 'down', 'match_image_size': True, 'spacing_width': 16, 'spacing_color': 'white'}, '四宫格：原图、0.35 / 0.55、0.75')
    p['14']['inputs'].update(images=['22', 0], filename_prefix='NarrativeOS/strength_grid')
    save('z-image-int8-strength-grid', 'NarrativeOS-批量强度对照-EN', p,
         '四宫格顺序：左上原图，右上0.35，左下0.55，右下0.75。三路使用同一英文提示词与固定种子，只有denoise不同。'
         '\n每路batch=1，由ComfyUI依次执行，降低显存峰值。若要比较随机候选，可将三个denoise设为相同，并分别修改seed。',
         positions={**POSITIONS, 15: (1230, 760), 16: (1640, 790), 17: (2050, 800), 18: (1230, 1250), 19: (1640, 1290), 20: (2050, 1350), 21: (2470, 800), 22: (2470, 1100)})

    p = base('upscale_1536')
    p['6']['inputs']['text'] = (
        'Photorealistic 35mm film still of a young Chinese woman in a floral cotton dress '
        'standing at an old ferry dock with vintage travel bags and a white ferry. '
        'Preserve her appearance, pose, clothing, luggage positions, lighting and composition. '
        'Natural skin texture, detailed cotton fabric, weathered leather, realistic fine detail, subtle film grain.'
    )
    add(p, 15, 'ImageScaleBy', {'image': ['5', 0], 'upscale_method': 'lanczos', 'scale_by': 1.5}, '先用Lanczos放大1.5倍')
    p['8']['inputs']['pixels'] = ['15', 0]
    p['10']['inputs'].update(denoise=0.2, steps=12)
    p['10']['_meta']['title'] = '轻度细化 / denoise 0.20'
    p['11']['class_type'] = 'VAEDecodeTiled'
    p['11']['inputs'].update(tile_size=512, overlap=64, temporal_size=64, temporal_overlap=8)
    save('z-image-int8-upscale-refine', 'NarrativeOS-放大细化-EN', p,
         '示例1024→1536。Lanczos放大后用同一个Turbo模型低强度重绘，再分块解码。'
         '\n这不是专用超分模型；细节可能被重新生成。检查脸、文字与道具。对照预览会缩放，原尺寸见独立保存结果。',
         positions={**POSITIONS, 15: (410, 790)})

    for mode in ('pose', 'depth'):
        p = base(mode + '_control')
        p.pop('8')
        add(p, 15, 'ModelPatchLoader', {'name': UNION}, '待安装：Union Lite 控制权重')
        add(p, 16, 'QwenImageDiffsynthControlnet', {'model': ['1', 0], 'model_patch': ['15', 0], 'vae': ['3', 0], 'image': ['20', 0], 'strength': 0.8}, '结构控制强度 0.80')
        p['9']['inputs']['model'] = ['16', 0]
        add(p, 17, 'GetImageSize', {'image': ['5', 0]}, '输出尺寸跟随参考图')
        add(p, 21, 'EmptySD3LatentImage', {'width': ['17', 0], 'height': ['17', 1], 'batch_size': 1}, '全噪声起步：测试结构控制')
        add(p, 22, 'PreviewImage', {'images': ['20', 0]}, '控制图预览')
        p['10']['inputs'].update(latent_image=['21', 0], steps=8, denoise=1.0)
        p['10']['_meta']['title'] = '结构控制采样 / 8步 / denoise 1.0'
        if mode == 'pose':
            model = 'sdpose_wholebody_fp16.safetensors'
            add(p, 18, 'CheckpointLoaderSimple', {'ckpt_name': model}, '待安装：SDPose 姿态提取模型')
            add(p, 19, 'SDPoseKeypointExtractor', {'model': ['18', 0], 'vae': ['18', 2], 'image': ['5', 0], 'batch_size': 1}, '从参考图提取单人姿态')
            add(p, 20, 'SDPoseDrawKeypoints', {'keypoints': ['19', 0], 'draw_body': True, 'draw_hands': True, 'draw_face': True, 'draw_feet': False, 'stick_width': 4, 'face_point_size': 3, 'score_threshold': 0.3, 'draw_head': True}, '绘制姿态控制图')
            label = '姿态控制'
        else:
            model = 'moge_1_vitl_fp16.safetensors'
            add(p, 18, 'LoadMoGeModel', {'model_name': model}, '待安装：MoGe 深度提取模型')
            add(p, 19, 'MoGeInference', {'moge_model': ['18', 0], 'image': ['5', 0], 'resolution_level': 5, 'fov_x_degrees': 0.0, 'batch_size': 1, 'force_projection': True, 'apply_mask': True}, '从参考图估计场景深度')
            add(p, 20, 'MoGeRender', {'moge_geometry': ['19', 0], 'output': 'depth'}, '灰度深度图：不要使用 depth_colored')
            label = '深度控制'
        save('z-image-int8-' + mode + '-control', 'NarrativeOS-' + label + '-待权重-EN', p,
             '状态：节点与连线已核对，缺少权重，未进行模型推理验证。先运行 download-suite-models.ps1。'
             '\n参考照片→自动提取控制图→Union控制→原图与结果对照。若已有控制图，可将LoadImage直接接到控制节点image。'
             '\n姿态约束骨架，深度约束空间；两者均不保证人物身份一致。',
             positions={**POSITIONS, 15: (0, 740), 16: (1230, 740), 17: (410, 790), 18: (0, 1050), 19: (410, 1080), 20: (820, 1050), 21: (820, 750), 22: (1230, 1080)},
             required=[UNION, model])

    p = base('multireference_A')
    p['5']['class_type'] = 'ImageScale'
    p['5']['inputs'] = {'image': ['4', 0], 'upscale_method': 'lanczos', 'width': 512, 'height': 512, 'crop': 'disabled'}
    p['5']['_meta']['title'] = '参考图1缩放到512'
    add(p, 15, 'LoadImage', {'image': REFERENCE}, '参考图2：替换成另一张参考照片')
    add(p, 16, 'ImageScale', {'image': ['15', 0], 'upscale_method': 'lanczos', 'width': 512, 'height': 512, 'crop': 'disabled'}, '参考图2缩放到512')
    add(p, 17, 'ImageInvert', {'image': ['16', 0]}, '仅用于敏感性实验：参考图2反色')
    words = 'A cinematic photograph of a woman in a floral dress standing at a ferry dock with vintage luggage. Use the appearance and scene in the reference images. Natural warm sunlight, realistic textures.'
    p['6']['class_type'] = 'TextEncodeZImageOmni'
    p['6']['inputs'] = {'clip': ['2', 0], 'prompt': words, 'auto_resize_images': False, 'vae': ['3', 0], 'image1': ['5', 0], 'image2': ['16', 0]}
    p['6']['_meta']['title'] = '实验A：两张参考图 / VAE路径'
    p['8']['class_type'] = 'EmptySD3LatentImage'
    p['8']['inputs'] = {'width': 512, 'height': 512, 'batch_size': 1}
    p['10']['inputs'].update(steps=8, denoise=1.0)
    p['10']['_meta']['title'] = '实验A / 固定种子 / 8步'
    p['18'] = copy.deepcopy(p['6'])
    p['18']['inputs']['image2'] = ['17', 0]
    p['18']['_meta']['title'] = '实验B：仅参考图2反色，其余不变'
    p['19'] = copy.deepcopy(p['10'])
    p['19']['inputs']['positive'] = ['18', 0]
    p['19']['_meta']['title'] = '实验B / 相同种子 / 8步'
    add(p, 20, 'VAEDecode', {'samples': ['19', 0], 'vae': ['3', 0]}, '解码实验B')
    add(p, 21, 'SaveImage', {'images': ['20', 0], 'filename_prefix': 'NarrativeOS/multireference_B'}, '保存实验B')
    p['13']['inputs'].update(image1=['11', 0], image2=['20', 0])
    p['13']['_meta']['title'] = '左A正常参考 / 右B第二张参考反色'
    p['14']['inputs']['filename_prefix'] = 'NarrativeOS/multireference_AB'
    save('z-image-int8-multireference-experiment', 'NarrativeOS-多参考敏感性实验-EN', p,
         '实验性：TextEncodeZImageOmni只接VAE参考潜变量，当前无CLIPVision权重。不能据此宣称Turbo支持身份一致性。'
         '\n左右两路固定提示词、seed与空白潜变量，唯一变化是第二张参考图反色。先检查能否执行与输出是否响应参考图。'
         '\n即使两路不同，也不等于能正确理解两张图或保持人物身份。',
         positions={**POSITIONS, 15: (0, 750), 16: (410, 800), 17: (410, 1080), 18: (820, 1050), 19: (1230, 1050), 20: (1640, 850), 21: (2050, 850)})

    (ROOT / 'suite-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--endpoint', default='http://127.0.0.1:8188')
    parser.add_argument('--schema', type=Path)
    args = parser.parse_args()
    schema = json.loads(args.schema.read_text()) if args.schema else request(args.endpoint, '/object_info')
    for item in generate(schema):
        print(item['stem'])
