"""Read-only local V8 graph + archived AV checks; native Comfy APIs are fixtures, no GPU."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import types
sys.dont_write_bytecode = True

import test_h3_continuation as boundary
import torch

parser = argparse.ArgumentParser()
parser.add_argument('--source-api', required=True)
parser.add_argument('--repaired-api', required=True)
parser.add_argument('--latent-file', required=True)
parser.add_argument('--sha256', required=True)
args = parser.parse_args()
original_bytes = Path(args.source_api).read_bytes()
original = json.loads(original_bytes)
graph = json.loads(Path(args.repaired_api).read_text())

# Verify the complete original, including all model/sampler/asset/prompt inputs.
restored = json.loads(json.dumps(graph))
del restored['7000']
del restored['7001']
for node, field in (('132', 'value'), ('729', 'conditioning'), ('730', 'latent_image')):
    restored[node]['inputs'][field] = original[node]['inputs'][field]
assert restored == original
assert graph['729']['inputs']['conditioning'] == ['7001', 0]
assert graph['730']['inputs']['latent_image'] == ['7001', 1]
assert graph['7001']['inputs']['positive'] == ['136', 0]
assert graph['7001']['inputs']['target_latent'] == ['136', 1]
assert graph['7001']['inputs']['source_latent'] == ['7000', 0]

# All graph links must resolve and the full graph must be acyclic.
edges = {}
for node, definition in graph.items():
    edges[node] = []
    for value in definition['inputs'].values():
        if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str) and isinstance(value[1], int):
            assert value[0] in graph and value[1] >= 0
            edges[node].append(value[0])
visited, active = set(), set()
def visit(node):
    assert node not in active, 'cycle in API graph'
    if node in visited:
        return
    active.add(node)
    for source in edges[node]:
        visit(source)
    active.remove(node)
    visited.add(node)
for node in graph:
    visit(node)

for node in ('7000', '7001'):
    cls = boundary.nodes.NODE_CLASS_MAPPINGS[graph[node]['class_type']]
    declared = cls.INPUT_TYPES()
    inputs = graph[node]['inputs']
    assert set(declared['required']).issubset(inputs)
    assert set(inputs).issubset(set(declared['required']) | set(declared.get('optional', {})))

source, metadata = boundary.files.load_latent(args.latent_file, args.sha256)
video, audio = source['samples'].tensors
frames = round(graph['132']['inputs']['value'] * 24)
assert frames == 243 and (frames - 5) % 17 == 0
target = {'samples': boundary.NestedTensor((
    torch.zeros((1, 24, boundary.continuation.video_tokens(frames), video.shape[3], video.shape[4]), dtype=video.dtype),
    torch.zeros((1, 32, 2, round(frames * 40 / 24)), dtype=audio.dtype),
))}
positive = [[torch.tensor([1.0]), {'minimax_refs': [{'identity': f'ref-{n}'} for n in range(7)]}]]
loader = boundary.nodes.NarrativeOSH3LatentLoader()
bridge = boundary.nodes.NarrativeOSH3Continuation()
controls = {key: value for key, value in graph['7001']['inputs'].items()
            if key not in ('positive', 'source_latent', 'target_latent', 'model')}
empty, _ = loader.load(**graph['7000']['inputs'])
bypass = bridge.prepare(positive, empty, target, **controls, model=boundary.MODEL)
assert bypass['result'][0] is positive and bypass['result'][1] is target
assert json.loads(bypass['ui']['text'][0])['strategy'] == 'independent'

# Exercise the actual safe Loader filename+hash interface with an exact archived binary.
with tempfile.TemporaryDirectory() as root:
    folder_paths = types.ModuleType('folder_paths')
    folder_paths.get_input_directory = lambda: root
    sys.modules['folder_paths'] = folder_paths
    relative = f'narrativeos_latents/{args.sha256}.safetensors'
    destination = Path(root) / relative
    destination.parent.mkdir()
    shutil.copyfile(args.latent_file, destination)
    loaded, _ = loader.load(relative, args.sha256)
    assert loader.IS_CHANGED(relative, args.sha256) == args.sha256
    source_end = metadata['video']['frameCount']
    controls['source_end_frames'] = source_end
    assert (source_end - 5) % 17 == 0
    continued = bridge.prepare(positive, loaded, target, **controls, model=boundary.MODEL)
    guided, prepared, report_text = continued['result']
    report = json.loads(report_text)
    assert continued['ui']['text'] == [report_text]
    assert guided[0][1]['minimax_refs'] == positive[0][1]['minimax_refs']
    guide = guided[0][1]['minimax_keyframes'][0]
    context = controls['context_frames']
    tokens = boundary.continuation.video_tokens(context)
    audio_start = round((source_end - context) * 40 / 24)
    audio_end = round(source_end * 40 / 24)
    assert torch.equal(guide['latent'], video[:, :, -tokens:])
    assert torch.equal(guide['audio_latent'], audio[..., audio_start:audio_end])
    assert 'noise_mask' not in prepared
    prepared_video, prepared_audio = prepared['samples'].tensors
    target_video, target_audio = target['samples'].tensors
    assert torch.equal(prepared_video, target_video) and torch.equal(prepared_audio, target_audio)
    assert not torch.count_nonzero(target_video) and not torch.count_nonzero(target_audio)
    assert not report['modelModified'] and not report['samplerModified'] and not report['qualityAccepted']

assert Path(args.source_api).read_bytes() == original_bytes
print(json.dumps({'sourceFileSha256': hashlib.sha256(original_bytes).hexdigest(),
    'nodeCount': len(graph), 'originalNodesPreserved': True, 'graphLinksAcyclic': True,
    'newNodeInputDeclarationsValid': True, 'independentBypassPassed': True,
    'realArchivedAvPassed': True, 'realLatentSha256': args.sha256, 'metadata': metadata,
    'continuationReport': report, 'comfyConstructorAndModelBoundaries': 'fixtures',
    'gpuTested': False, 'paidTasksSubmitted': False, 'qualityAccepted': False}, ensure_ascii=False))
