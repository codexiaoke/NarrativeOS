"""Apply only the reviewed comfy-kitchen 0.2.35 INT8 address-width patch."""
import hashlib
import importlib.metadata
import importlib.util
from pathlib import Path
import subprocess

BASE = Path(__file__).resolve().parent
BEFORE = 'fd7045ab8afaf7f92f6d7123a4483cdb6149ff1890defb709c6849af422e08ed'
AFTER = 'c28f91a52ae20e5ea62499b7c513f40e9faefcc553740d62e3e44f5f5f3b30fa'


def ensure_patch():
    version = importlib.metadata.version('comfy-kitchen')
    if version != '0.2.35':
        raise RuntimeError(f'Unreviewed comfy-kitchen version: {version}')
    spec = importlib.util.find_spec('comfy_kitchen')
    if spec is None or spec.origin is None:
        raise RuntimeError('comfy-kitchen package not found')
    package = Path(spec.origin).resolve().parent
    target = package / 'backends/triton/quantization.py'
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    if digest == AFTER:
        print('comfy-kitchen INT8 int64 indexing patch verified', flush=True)
        return
    if digest != BEFORE:
        raise RuntimeError('Unrecognized quantization.py; refusing to overwrite local changes')
    patch = BASE / 'kitchen-int8-int64-index.patch'
    backup = target.with_suffix('.py.before-narrativeos-int64')
    if backup.exists():
        if hashlib.sha256(backup.read_bytes()).hexdigest() != BEFORE:
            raise RuntimeError('Conflicting patch backup')
    else:
        with backup.open('xb') as handle:
            handle.write(target.read_bytes())
    subprocess.run(['patch', '--batch', '--forward', '-p1', '-i', str(patch)],
                   cwd=package, check=True)
    if hashlib.sha256(target.read_bytes()).hexdigest() != AFTER:
        raise RuntimeError('Patched source hash did not match reviewed result')
    print('comfy-kitchen INT8 int64 indexing patch applied', flush=True)


if __name__ == '__main__':
    ensure_patch()
