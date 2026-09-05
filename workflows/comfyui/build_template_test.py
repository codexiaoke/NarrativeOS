"""Adapt the local prompt library into an English, fixed-seed style comparison."""

import copy
import json
from pathlib import Path

from workflow_tools import request, save_graph

ROOT = Path(__file__).resolve().parent
LIBRARY = ROOT.parents[1] / 'resources/prompt-library/starter-library.json'

KEYFRAME = (
    'A single full-body keyframe of a 20-year-old Chinese woman with straight black bangs '
    'and a black ponytail, a slender oval face and a quiet, thoughtful expression. '
    'She wears a calf-length ivory cotton dress with small orange and blue flowers, '
    'short sleeves, white canvas sneakers, and an ivory canvas backpack over her shoulder. '
    'She stands still with her arms lowered at an old coastal ferry dock in Fujian, China, '
    'in summer 2003. A green canvas travel bag sits to her left, an upright brown leather '
    'suitcase is in front of her, and worn suitcases sit to her right. A white passenger '
    'ferry with a navy-blue hull fills the background beyond the harbor water. '
    'Eye-level camera, full body and shoes visible. Keep the reference framing, subject '
    'position, pose, clothing design, ferry placement and luggage arrangement. '
)

STYLES = [
    ('documentary', '纪实摄影',
     'Documentary photography. Natural daylight and practical light sources illuminate '
     'the scene. Preserve subtle skin pores, weathered stone and woven cotton textures. '
     'Low-saturation neutral colors, believable exposure, clear spatial relationships '
     'between the woman, luggage and ferry, candid everyday realism.'),
    ('retro-film', '复古胶片',
     'A nostalgic 35mm color film photograph. Warm highlights, soft highlight roll-off, '
     'visible fine film grain and gently lifted shadows. A restrained palette of cream, '
     'brown and dark green. Natural skin tones and a quiet early-2000s atmosphere, '
     'soft golden afternoon light, convincing worn period luggage.'),
    ('noir', '黑白黑色电影',
     'A black-and-white film noir still. Strict monochrome grayscale throughout. '
     'Directional side light concentrates the brightest values on her face and the '
     'suitcase handles. Deep shadows retain visible structure. Angular shadows from '
     'the ferry railings divide the background. Rich blacks, luminous skin highlights, '
     'subtle monochrome film grain, a restrained suspenseful mood.'),
    ('cel', '赛璐璐动画',
     'A hand-drawn 2D cel-animation keyframe. Clean confident ink outlines, a limited '
     'color palette, flat color fills and two-tone cel-shaded shadows. Simplify the '
     'woman, floral dress, luggage and ferry into clearly readable illustrated shapes. '
     'Hand-painted background color layers, crisp character silhouette, expressive '
     'drawn facial features, a coherent animated-film visual style throughout.'),
]


def build(endpoint, mode='reference'):
    library = {e['key']: e for e in json.loads(LIBRARY.read_text())['entries']}
    p = json.loads((ROOT / 'z-image-int8-reference-img2img.api.json').read_text())
    p = {k: v for k, v in p.items() if int(k) <= 9 and k not in ('6', '7')}
    positions = {1: (0, 0), 2: (0, 240), 3: (0, 480), 4: (420, 0),
                 5: (420, 550), 8: (420, 790), 9: (0, 720)}
    base_sampler = json.loads((ROOT / 'z-image-int8-reference-img2img.api.json').read_text())['10']
    if mode == 'text':
        p.pop('4')
        p.pop('5')
        p['8'] = {'class_type': 'EmptySD3LatentImage', 'inputs': {'width': 1024, 'height': 1024, 'batch_size': 1}, '_meta': {'title': '文生图空白潜变量：不输入参考图'}}
    strength = 1.0 if mode == 'text' else 0.6
    recipes = []

    def add(key, kind, inputs, title, pos):
        p[str(key)] = {'class_type': kind, 'inputs': inputs, '_meta': {'title': title}}
        positions[key] = pos

    for i, (style, label, body) in enumerate(STYLES):
        n = 20 + i * 10
        if mode == 'text':
            # A separate template trial, not a single-variable reference ablation.
            text = body + ' ' + KEYFRAME.split('Keep the reference framing')[0]
        else:
            text = KEYFRAME + body
        add(n, 'CLIPTextEncode', {'text': text, 'clip': ['2', 0]}, label + ' / English prompt', (850, i * 570))
        add(n + 1, 'ConditioningZeroOut', {'conditioning': [str(n), 0]}, 'Turbo零化负向', (1230, i * 570 + 340))
        inputs = copy.deepcopy(base_sampler['inputs'])
        inputs.update(seed=20260905, denoise=strength, steps=12, positive=[str(n), 0], negative=[str(n + 1), 0])
        add(n + 2, 'KSampler', inputs, label + f' / 同种子 / denoise {strength:.2f}', (1620, i * 570))
        add(n + 3, 'VAEDecode', {'samples': [str(n + 2), 0], 'vae': ['3', 0]}, label + '解码', (2020, i * 570))
        add(n + 4, 'SaveImage', {'images': [str(n + 3), 0], 'filename_prefix': 'NarrativeOS/templates_' + mode + '_' + style}, label + '结果', (2420, i * 570))
        recipes.append({'style': style, 'label': label, 'libraryKeys': ['shot.keyframe', 'style.' + style],
                        'sourceBodies': [library[k]['source']['body'] for k in ['shot.keyframe', 'style.' + style]],
                        'englishPrompt': text, 'outputNode': str(n + 4)})

    common = {'match_image_size': True, 'spacing_width': 16, 'spacing_color': 'white'}
    add(60, 'ImageStitch', {**common, 'image1': ['23', 0], 'image2': ['33', 0], 'direction': 'right'}, '上排：纪实 / 复古', (2850, 0))
    add(61, 'ImageStitch', {**common, 'image1': ['43', 0], 'image2': ['53', 0], 'direction': 'right'}, '下排：黑白 / 动画', (2850, 570))
    add(62, 'ImageStitch', {**common, 'image1': ['60', 0], 'image2': ['61', 0], 'direction': 'down'}, '四种模板风格对照', (2850, 1140))
    add(63, 'SaveImage', {'images': ['62', 0], 'filename_prefix': 'NarrativeOS/templates_' + mode + '_style_grid'}, '保存四宫格', (2850, 1450))
    note = ('源库：resources/prompt-library/starter-library.json。使用shot.keyframe组合四种style，'
            '按静态图片语义改写成英文，移除了时间序列动作要求。\n\n'
            '四宫格：左上纪实，右上复古，左下黑白，右下赛璐璐。'
            '固定原图、英文主体描述、seed 20260905、12步和denoise 0.60，仅风格段不同。\n\n'
            '普通参考图重绘会改变脸和细节，不保证身份一致；此实验检查风格遵循程度。四路依次运行。')
    if mode == 'text':
        note = ('英文模板文生图测试：同一个Z-Image Turbo INT8、固定种子20260905、12步、1024方图。'
                '\n左上纪实，右上复古，左下黑白，右下赛璐璐。未输入参考图，因此不保证与参考人物身份或构图一致。'
                '\n来源：shot.keyframe + 四个style片段。风格段前置，移除参考图保留指令。'
                '\n与0.60重绘实验同时改变输入模式和提示词顺序，不能作为严格单变量消融实验。')
    stem = 'z-image-int8-library-' + ('text-style-grid' if mode == 'text' else 'style-grid')
    save_graph(ROOT, stem, p, request(endpoint, '/object_info'), positions=positions, note=note)
    prompt_file = 'library-template-' + ('text-' if mode == 'text' else '') + 'test-prompts.json'
    (ROOT / prompt_file).write_text(json.dumps({
        'sourceThread': '01a07193-8018-70f2-92f9-93bcd158bdfe',
        'sourceLibrary': 'resources/prompt-library/starter-library.json',
        'referenceImage': 'narrativeos_reference_dock.png' if mode == 'reference' else None,
        'mode': mode, 'seed': 20260905, 'denoise': strength, 'steps': 12, 'recipes': recipes,
    }, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--endpoint', default='http://127.0.0.1:8188')
    parser.add_argument('--mode', choices=['reference', 'text'], default='reference')
    args = parser.parse_args()
    build(args.endpoint, args.mode)
