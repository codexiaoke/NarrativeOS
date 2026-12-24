"""Check the installed AITER FP8 ASM path without modifying libraries/nodes.

Usage: python h3-v8-amd-fp8-bench.py OUTPUT_JSON
Artificial QKV with the real long H3 layout; NOT a video-quality test.
"""
import hashlib
import inspect
import json
import os
from pathlib import Path
import statistics
import sys
import time
import urllib.request

output = Path(sys.argv[1])
def idle():
    with urllib.request.urlopen("http://127.0.0.1:8188/queue", timeout=10) as response:
        queue = json.load(response)
    assert not (queue["queue_running"] or queue["queue_pending"]), "ComfyUI is busy"

idle()
import torch
from torch.nn.attention import sdpa_kernel, SDPBackend
from aiter.ops.mha import flash_attn_fp8_pertensor_func

# AITER initializes AITER_ASM_DIR during import. A benchmark overlay must be
# selected afterwards, before this process loads its first attention kernel.
if os.environ.get("H3_BENCH_ASM_DIR"):
    os.environ["AITER_ASM_DIR"] = os.environ["H3_BENCH_ASM_DIR"]
code_object = Path(os.environ["AITER_ASM_DIR"]) / "gfx942/fmha_v3_fwd/MI308/fwd_hd128_fp8.co"

torch.set_grad_enabled(False)
torch.manual_seed(20261023)
report = {"started": time.time(), "gpu": str(torch.cuda.get_device_properties(0)),
          "sourceSha256": hashlib.sha256(Path(inspect.getfile(flash_attn_fp8_pertensor_func)).read_bytes()).hexdigest(),
          "codeObject": str(code_object),
          "codeObjectSha256": hashlib.sha256(code_object.read_bytes()).hexdigest(),
          "tests": [], "timings": []}

def save(row, section):
    report[section].append(row)
    output.write_text(json.dumps(report, indent=2))
    print(json.dumps(row), flush=True)

def fp8(q, k, v, scale=0.075):
    def quant(t):
        descale = t.abs().amax(dim=(1, 3)).float().clamp_min(1e-12) / 240.0
        value = (t.float() / descale[:, None, :, None]).clamp(-240, 240).to(torch.float8_e4m3fnuz)
        return value.contiguous(), descale.contiguous()
    qq, qs = quant(q)
    kk, ks = quant(k)
    vv, vs = quant(v)
    return flash_attn_fp8_pertensor_func(qq, kk, vv, qs, ks, vs,
                                       softmax_scale=scale, causal=False)

for length in (4096, 4117):
    q = torch.zeros((1, length, 56, 128), dtype=torch.bfloat16, device="cuda")
    q[..., 0] = 1
    k = torch.zeros_like(q)
    k[:, 1:, :, 0] = -8
    v = torch.ones_like(q)
    out = fp8(q, k, v, scale=1.0)
    torch.cuda.synchronize()
    row = {"test": "constant_v_long_tail", "length": length,
           "maxAbs": float((out - 1).abs().max()), "finite": bool(torch.isfinite(out).all())}
    save(row, "tests")
    assert row["finite"] and row["maxAbs"] < 0.05, row
    del q, k, v, out
    torch.cuda.empty_cache()

for length in (32768, 133588):
    idle()
    packed = torch.randn((1, length, 3, 56, 128), dtype=torch.bfloat16, device="cuda")
    q, k, v = packed.unbind(2)
    rows = torch.tensor([0, 63, length // 2, length - 1], device="cuda")
    with sdpa_kernel(SDPBackend.MATH):
        expected = torch.nn.functional.scaled_dot_product_attention(
            q[:, rows].transpose(1, 2).float(), k.transpose(1, 2).float(),
            v.transpose(1, 2).float(), scale=0.075).transpose(1, 2)
    out = fp8(q, k, v)
    torch.cuda.synchronize()
    row = {"length": length, "shape": list(q.shape), "stride": list(q.stride()),
           "sampleRelativeL2": float((out[:, rows].float() - expected).norm() / expected.norm()),
           "finite": bool(torch.isfinite(out).all())}
    del out
    times = []
    for _ in range(3):
        begin, end = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)
        begin.record()
        out = fp8(q, k, v)
        end.record()
        end.synchronize()
        times.append(begin.elapsed_time(end))
        del out
    row.update(timesMs=times, medianMs=statistics.median(times))
    save(row, "timings")
    assert row["finite"] and row["sampleRelativeL2"] < 0.15, row
    del packed, q, k, v, expected, rows
    torch.cuda.empty_cache()
report["finished"] = time.time()
output.write_text(json.dumps(report, indent=2))
print("FP8_BENCH_DONE", flush=True)
