"""CPU-only checks against an installed ComfyUI and real upload API; no constructors mocked."""
import argparse
import hashlib
import importlib
import inspect
import json
from pathlib import Path
import sys
import tempfile
import types
import urllib.error
import urllib.request
sys.dont_write_bytecode = True

parser = argparse.ArgumentParser()
parser.add_argument('--comfy-root', required=True)
parser.add_argument('--api-url', required=True)
parser.add_argument('--output', required=True)
args = parser.parse_args()
root = Path(args.comfy_root).resolve()
sys.path.insert(0, str(root))
import comfy.cli_args
comfy.cli_args.args.cpu = True
import torch
from safetensors.torch import save_file
from comfy.nested_tensor import NestedTensor
from comfy.ldm.minimax.model import PackedLayout
import folder_paths
folder_paths.set_input_directory(str(root / 'input'))

package_name = 'narrativeos_installed_cpu_check'
package = types.ModuleType(package_name)
package.__path__ = [str(root / 'custom_nodes/narrativeos-h3-continuation')]
sys.modules[package_name] = package
nodes = importlib.import_module(f'{package_name}.nodes')


def read_api(path):
    with urllib.request.urlopen(args.api_url.rstrip('/') + path, timeout=10) as response:
        return json.load(response)


def upload(data, digest, content_type='application/octet-stream'):
    request = urllib.request.Request(args.api_url.rstrip('/') + '/narrativeos/latent', data=data,
        headers={'Content-Type': content_type, 'x-narrativeos-sha256': digest}, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


result = {'torchVersion': torch.__version__, 'cudaDeviceCount': torch.cuda.device_count(),
    'packedLayoutParameters': list(inspect.signature(PackedLayout.__init__).parameters),
    'nativeComfyBoundaries': 'real installed modules', 'gpuSamplingTested': False, 'qualityAccepted': False}
try:
    assert result['cudaDeviceCount'] == 0, 'This installation check requires no GPU'
    info = read_api('/object_info')
    wanted = ['NarrativeOSH3LatentLoader', 'NarrativeOSH3Continuation']
    assert all(name in info for name in wanted)
    result['nodesRegistered'] = {name: info[name] for name in wanted}
    queue = read_api('/queue')
    assert not queue['queue_running'] and not queue['queue_pending']
    result['queueBefore'] = queue
    video = torch.arange(24 * 57 * 2 * 2, dtype=torch.float32).reshape(1, 24, 57, 2, 2)
    audio = torch.arange(32 * 2 * 320, dtype=torch.float32).reshape(1, 32, 2, 320)
    with tempfile.TemporaryDirectory(prefix='narrativeos-h3-check-') as temporary:
        path = Path(temporary) / 'latent.safetensors'
        save_file({'latent.0.0': video, 'latent.0.1': audio}, str(path))
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        assert upload(data, digest, 'text/plain')[0] == 415
        assert upload(data, '0' * 64)[0] == 400
        status, uploaded = upload(data, digest)
        assert status == 200 and uploaded['sha256'] == digest
        assert upload(data, digest) == (status, uploaded)
        source, source_metadata = nodes.NarrativeOSH3LatentLoader().load(uploaded['filename'], digest)
        assert json.loads(source_metadata)['video']['frameCount'] == 192
        assert nodes.NarrativeOSH3LatentLoader.IS_CHANGED(uploaded['filename'], digest) == digest
        result['uploadChecks'] = {'wrongContentTypeRejected': True, 'wrongHashRejected': True,
            'validUploadPassed': True, 'repeatIdempotent': True, 'sourceSha256': digest}
    target_video = torch.zeros((1, 24, 72, 2, 2), dtype=torch.float32)
    target_audio = torch.zeros((1, 32, 2, 405), dtype=torch.float32)
    target = {'samples': NestedTensor((target_video, target_audio))}
    positive = [[torch.tensor([1.0]), {'minimax_refs': [{'identity': f'ref-{n}'} for n in range(7)]}]]
    loader = nodes.NarrativeOSH3LatentLoader()
    bridge = nodes.NarrativeOSH3Continuation()
    empty, _ = loader.load('', '')
    bypass = bridge.prepare(positive, empty, target, 192, 22)
    assert bypass['result'][0] is positive and bypass['result'][1] is target
    assert json.loads(bypass['ui']['text'][0])['strategy'] == 'independent'
    continued = bridge.prepare(positive, source, target, 192, 22, 'guide', 0.0)
    guided, prepared, report_text = continued['result']
    report = json.loads(report_text)
    guide = guided[0][1]['minimax_keyframes'][0]
    assert guided[0][1]['minimax_refs'] == positive[0][1]['minimax_refs']
    assert torch.equal(guide['latent'], video[:, :, -7:])
    assert torch.equal(guide['audio_latent'], audio[..., 283:320])
    assert 'noise_mask' not in prepared
    assert not torch.count_nonzero(prepared['samples'].tensors[0])
    assert not torch.count_nonzero(prepared['samples'].tensors[1])
    assert continued['ui']['text'] == [report_text]
    assert report['targetFrameCount'] == 243 and report['contextAudioTokens'] == 37
    assert not report['modelModified'] and not report['samplerModified'] and not report['qualityAccepted']
    result['independentBypassPassed'] = True
    result['nativeAvGuidePassed'] = True
    result['continuationReport'] = report
    result['queueAfter'] = read_api('/queue')
    assert not result['queueAfter']['queue_running'] and not result['queueAfter']['queue_pending']
    result['status'] = 'passed'
except Exception as error:
    result['status'] = 'failed'
    result['error'] = {'type': type(error).__name__, 'message': str(error)}
    raise
finally:
    Path(args.output).write_text(json.dumps(result, indent=2))
    print(json.dumps({'status': result['status'], 'cudaDeviceCount': result['cudaDeviceCount'],
        'nativeAvGuidePassed': result.get('nativeAvGuidePassed', False), 'output': args.output}))
