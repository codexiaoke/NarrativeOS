"""Run on the deployed gfx942 GPU, with an idle ComfyUI queue.

Usage: python h3-v8-amd-attention-span-smoke.py NODE_SOURCE OUTPUT_JSON
Exercises the actual adapter and the overflow-sized packed QKV layout.
"""
import importlib.util
import json
from pathlib import Path
import sys
import urllib.request

source, output = map(Path, sys.argv[1:3])
with urllib.request.urlopen('http://127.0.0.1:8188/queue', timeout=10) as response:
    queue = json.load(response)
assert not (queue['queue_running'] or queue['queue_pending'])
sys.argv = [sys.argv[0]]
sys.path.insert(0, '/mnt/workspace/ComfyUI')
import torch
from torch.nn.attention import sdpa_kernel, SDPBackend

spec = importlib.util.spec_from_file_location('h3_span_candidate', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
torch.set_grad_enabled(False)
torch.manual_seed(345)
records = []
for length, batch, force_chunk in [(513, 2, True), (82079, 1, False), (133588, 1, False)]:
    packed = torch.randn((batch, length, 3, 56, 128), dtype=torch.bfloat16, device='cuda')
    q, k, v = packed.unbind(2)
    rows = torch.tensor([0, 1, length // 2, length - 1], device='cuda')
    with sdpa_kernel(SDPBackend.MATH):
        expected = torch.nn.functional.scaled_dot_product_attention(
            q[:, rows].transpose(1, 2).float(), k.transpose(1, 2).float(),
            v.transpose(1, 2).float(), scale=0.075).transpose(1, 2)
    limit = module._MAX_ADDRESS_BYTES
    if force_chunk:
        module._MAX_ADDRESS_BYTES = length * 128 * 2 * 13
    actual = module.attention_aiter(
        *(t.transpose(1, 2) for t in (q, k, v)), heads=56,
        skip_reshape=True, skip_output_reshape=True, scale=0.075).transpose(1, 2)
    torch.cuda.synchronize()
    module._MAX_ADDRESS_BYTES = limit
    sampled = actual[:, rows].float()
    error = float(torch.linalg.vector_norm(sampled - expected) / torch.linalg.vector_norm(expected))
    record = {'length': length, 'batch': batch, 'forceHeadChunks': force_chunk,
              'inputByteSpan': module._byte_span(q), 'relativeL2': error,
              'finite': bool(torch.isfinite(actual).all()), 'shape': list(actual.shape)}
    assert record['finite'] and error < 0.005, record
    assert actual.shape == q.shape
    records.append(record)
    output.write_text(json.dumps({'passed': records}, indent=2))
    print(json.dumps(record), flush=True)
    del packed, q, k, v, expected, actual, sampled, rows
    torch.cuda.empty_cache()
print('ATTENTION_SPAN_SMOKE_DONE', flush=True)
