"""Verify relocated AITER extensions on the real AMD GPU; output path is required."""
import json
from pathlib import Path
import sys
import time

import torch
from torch.nn.functional import scaled_dot_product_attention

sys.path[:0] = ['/mnt/workspace/ComfyUI', '/mnt/workspace/ComfyUI/custom_nodes']
from h3_aiter_dense import attention_aiter
from aiter.jit.core import get_user_jit_dir

output = Path(sys.argv[1])
cache = Path('/mnt/workspace/.cache/comfy/aiter-jit')
assert Path(get_user_jit_dir()) == cache
torch.manual_seed(731242627237534)
results = []
for length in (256, 1024, 4096):
    q, k, v = torch.randn(1, length, 3, 56, 128, device='cuda', dtype=torch.bfloat16).unbind(2)
    reference = scaled_dot_product_attention(
        q.transpose(1, 2).float(), k.transpose(1, 2).float(), v.transpose(1, 2).float()
    ).transpose(1, 2)
    for skip in (False, True):
        inputs = [a.transpose(1, 2) if skip else a.reshape(1, length, 56 * 128) for a in (q, k, v)]
        started = time.monotonic()
        actual = attention_aiter(*inputs, 56, skip_reshape=skip, skip_output_reshape=True).transpose(1, 2)
        torch.cuda.synchronize()
        error = actual.float() - reference
        result = {'tokens': length, 'skipReshape': skip, 'seconds': time.monotonic() - started,
                  'finite': bool(torch.isfinite(actual).all()), 'maxAbsolute': float(error.abs().max()),
                  'relativeL2': float(torch.linalg.vector_norm(error) / torch.linalg.vector_norm(reference))}
        assert result['finite'] and result['relativeL2'] < 0.015 and result['maxAbsolute'] < 0.04, result
        results.append(result)
        print(json.dumps(result), flush=True)
loaded = {name: str(Path(sys.modules[name].__file__).resolve())
          for name in ('module_aiter_core', 'module_fmha_v3_fwd')}
assert all(Path(path).parent == cache for path in loaded.values()), loaded
output.write_text(json.dumps({'success': True, 'loaded': loaded, 'tests': results}, indent=2) + '\n')
print('PERSISTENT_AITER_GPU_PASS', flush=True)
