"""Audit the deployed V8 graph; optionally exercise its installed media loaders.

The H3 collection check uses tensor fixtures and fake encoders, not diffusion.
Real diffusion evidence is collected separately from the ComfyUI history API.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True


def load(path):
    return json.loads(Path(path).read_text())


def audit(graph, mapping, source, roundtrip=None):
    image_ids = ['137', '139', '144', '151', '4004', '4005', '4006']
    changed = {*image_ids, '132', '136', '664', '665', '677', '748', '3871'}
    preserved = []
    for node_id, node in source.items():
        if node_id not in changed:
            assert graph[node_id] == node, node_id
            preserved.append(node_id)
    assert set(graph) - set(source) == {'666', '320', '321', '322', '330', '331', '332'}
    assert set(source) - set(graph) == {'3871'}
    assert graph['132']['inputs'] == source['132']['inputs'] == {'value': 10.125}
    assert graph['132']['class_type'] == 'FloatConstant'
    assert graph['665']['inputs']['value'] == 1376
    assert graph['666']['inputs']['value'] == 768
    assert graph['748']['class_type'] == 'H3AiterDenseAttention'
    assert graph['677']['inputs']['model'] == ['3870', 0]
    assert graph['664']['inputs'] == {'prompt': ''}
    refs = graph['136']['inputs']
    for i, node_id in enumerate(image_ids):
        assert graph[node_id]['class_type'] == 'H3OptionalImage'
        assert graph[node_id]['inputs'] == {'image': ''}
        assert refs[f'ref_images.ref_image_{i}'] == [node_id, 0]
    for i in range(3):
        video_id, audio_id = str(320 + i), str(330 + i)
        assert graph[video_id]['class_type'] == 'H3OptionalVideo'
        assert graph[video_id]['inputs'] == {'file': '', 'include_audio': False}
        assert graph[audio_id]['class_type'] == 'H3OptionalAudio'
        assert graph[audio_id]['inputs'] == {'audio': ''}
        assert refs[f'ref_videos.ref_video_{i}'] == [video_id, 0]
        assert refs[f'ref_video_audios.ref_video_audio_{i}'] == [video_id, 1]
        assert refs[f'ref_audios.ref_audio_{i}'] == [audio_id, 0]
    unchanged_refs = {k: v for k, v in refs.items() if not k.startswith(('ref_videos.', 'ref_video_audios.', 'ref_audios.'))}
    unchanged_refs['width'] = source['136']['inputs']['width']
    unchanged_refs['height'] = source['136']['inputs']['height']
    assert unchanged_refs == source['136']['inputs']
    slots = mapping['imageSlots'] + mapping['referenceMediaSlots']
    assert len(mapping['imageSlots']) == 7 and len(mapping['referenceMediaSlots']) == 6
    assert len({s['slotId'] for s in slots}) == 13
    assert len({(s['port']['nodeId'], s['port']['inputName']) for s in slots}) == 13
    for slot in slots:
        assert slot['optional'] is True
        assert graph[slot['port']['nodeId']]['inputs'][slot['port']['inputName']] == ''
    assert graph['7000']['inputs'] == {'filename': '', 'sha256': ''}
    assert graph['7001'] == source['7001']
    assert mapping['latentSlots'][0]['optional'] is True
    edges = {key: [v[0] for v in node['inputs'].values() if isinstance(v, list)] for key, node in graph.items()}
    seen, active = set(), set()

    def visit(key):
        assert key in graph and key not in active, key
        if key in seen:
            return
        active.add(key)
        for parent in edges[key]:
            visit(parent)
        active.remove(key)
        seen.add(key)

    for key in graph:
        visit(key)
    if roundtrip is not None:
        simplify = lambda g: {k: (v['class_type'], v['inputs']) for k, v in g.items()}
        assert simplify(roundtrip) == simplify(graph), 'UI roundtrip changed API values or links'
    return {'nodeCount': len(graph), 'images': 7, 'videos': 3, 'standaloneAudio': 3,
            'pairedVideoAudio': 3, 'optionalAvContinuation': True,
            'preservedSourceNodes': preserved, 'acyclic': True,
            'uiRoundtripPreserved': roundtrip is not None}


def runtime_audit(comfy_root, graph):
    sys.path.insert(0, str(Path(comfy_root).resolve()))
    sys.argv = [sys.argv[0]]
    import torch
    from comfy_extras.nodes_minimax_h3 import MiniMaxH3ReferenceToVideo

    spec = importlib.util.spec_from_file_location('v8_optional_media', Path(comfy_root) / 'custom_nodes/h3_optional_media/__init__.py')
    media = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(media)
    for cls in (media.H3OptionalImage, media.H3OptionalVideo, media.H3OptionalAudio):
        for value in ('', '(skip)', None):
            result = cls.execute(value).result
            assert all(v is None for v in result)
            assert cls.validate_inputs(value) is True
        assert cls.validate_inputs('missing-v8-verification-file') is not True
    image = media.H3OptionalImage.execute('h3-benchmark-ye-bei-casual.png').result[0]
    audio = media.H3OptionalAudio.execute('h3-benchmark-synthetic-dialogue-T02.wav').result[0]
    frames, no_audio = media.H3OptionalVideo.execute('h3-benchmark-motion-reference-T03-56frames-24fps.mp4', False).result
    assert image.ndim == 4 and torch.isfinite(image).all()
    assert frames.shape[0] == 56 and torch.isfinite(frames).all() and no_audio is None
    assert audio['waveform'].ndim == 3 and torch.isfinite(audio['waveform']).all()

    class Clip:
        def tokenize(self, prompt, minimax_ref_items):
            self.items = minimax_ref_items
            return prompt

        def encode_from_tokens_scheduled(self, tokens):
            return [[torch.zeros(1), {}]]

    clip = Clip()
    # Distinct synthetic tensors test ordering/coverage only, never produce a video.
    images = {f'ref_image_{i}': torch.full((1, 32, 32, 3), i / 10) for i in range(7)}
    videos = {f'ref_video_{i}': torch.full((56, 32, 32, 3), (i + 1) / 10) for i in range(3)}
    audios = {f'ref_audio_{i}': {'waveform': torch.full((1, 1, 2400), i / 10), 'sample_rate': 24000} for i in range(3)}
    paired = {f'ref_video_audio_{i}': audios[f'ref_audio_{i}'] for i in range(3)}
    MiniMaxH3ReferenceToVideo.execute(clip, 'collection test', 1376, 768, 56,
                                    ref_images=images, ref_videos=videos,
                                    ref_video_audios=paired, ref_audios=audios)
    kinds = [item['type'] for item in clip.items]
    assert kinds == ['image'] * 7 + ['audio', 'video'] * 3 + ['audio'] * 3
    images['ref_image_1'] = None
    videos['ref_video_1'] = None
    audios['ref_audio_1'] = None
    MiniMaxH3ReferenceToVideo.execute(clip, 'gaps test', 1376, 768, 56,
                                    ref_images=images, ref_videos=videos,
                                    ref_video_audios=paired, ref_audios=audios)
    assert [item['type'] for item in clip.items] == ['image'] * 6 + ['audio', 'video'] * 2 + ['audio'] * 2
    MiniMaxH3ReferenceToVideo.execute(clip, 'empty test', 1376, 768, 56,
                                    ref_images={'ref_image_0': None}, ref_videos={'ref_video_0': None},
                                    ref_audios={'ref_audio_0': None})
    assert clip.items == []
    return {'blankAndSkipProduceNone': True, 'missingFilesRejected': True,
            'realImageVideoAudioLoaded': True, 'allReferencePortsCollected': True,
            'gapsAndAllEmptyPassed': True, 'encoderBoundary': 'fake encoder, real H3 reference collector',
            'diffusionTestedHere': False}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--graph', required=True)
    parser.add_argument('--mapping', required=True)
    parser.add_argument('--source', required=True)
    parser.add_argument('--roundtrip')
    parser.add_argument('--comfy-root')
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    graph = load(args.graph)
    result = audit(graph, load(args.mapping), load(args.source), load(args.roundtrip) if args.roundtrip else None)
    result['apiSha256'] = hashlib.sha256(Path(args.graph).read_bytes()).hexdigest()
    if args.comfy_root:
        result['runtime'] = runtime_audit(args.comfy_root, graph)
    result['qualityAccepted'] = False
    Path(args.output).write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
