"""Restore this DSW deployment from /mnt/workspace; never upgrade the GPU image.

The original AMD Python/ROCm image is a prerequisite. Persistent packages,
models, workflows and private EasyTier configuration are not recreated from
defaults. No systemd service, login hook or cloud-instance restart is installed.
"""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

WORKSPACE = Path('/mnt/workspace')
DEPLOY = WORKSPACE / 'comfy-deploy'
RECOVERY = DEPLOY / 'recovery'
EASY = WORKSPACE / 'easyTier'
EASY_CORE = EASY / 'bin/easytier-core'
EASY_CONFIG = EASY / 'easytier.toml'
EASY_PID = EASY / 'easytier.pid'
EASY_LOG = EASY / 'easytier.log'
EASY_ARCHIVE = 'easytier-linux-x86_64-v2.6.4.zip'
EASY_SHA = '61b659eaedba658fa66fe47d17e1426cdd77e5d02fa15fed447bb4357c09dfd6'
EASY_URL = 'https://github.com/EasyTier/EasyTier/releases/download/v2.6.4/' + EASY_ARCHIVE
URL = 'http://127.0.0.1:8188'


def digest(path):
    with Path(path).open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def emit(message):
    print(message, flush=True)


@contextmanager
def locked(name):
    # /tmp is recreated on boot. Persistent PID files are never lock authority.
    with open('/tmp/narrativeos-' + name + '.lock', 'w') as handle:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def copy_verified(source, target, sha):
    """Recover a missing file, but preserve unexpected existing contents."""
    source, target = Path(source), Path(target)
    if target.is_symlink():
        raise RuntimeError(f'Cache must be a persistent file, not a symlink: {target}')
    if target.exists():
        if digest(target) != sha:
            raise RuntimeError(f'Conflicting file, left unchanged: {target}')
        return
    if digest(source) != sha:
        raise RuntimeError(f'Recovery source hash mismatch: {source}')
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=target.name + '.', dir=target.parent)
    os.close(fd)
    temporary = Path(temporary)
    try:
        shutil.copy2(source, temporary)
        if digest(temporary) != sha:
            raise RuntimeError(f'Recovery copy hash mismatch: {target}')
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


def ensure_link(target, link):
    target, link = Path(target), Path(link)
    if not target.is_file():
        raise RuntimeError(f'Persistent source is missing: {target}')
    if link.is_symlink() and link.resolve() == target.resolve():
        return
    if link.exists() or link.is_symlink():
        raise RuntimeError(f'Conflicting link, left unchanged: {link}')
    link.parent.mkdir(parents=True, exist_ok=True)
    link.symlink_to(target)


def prepare_comfy():
    with locked('runtime-restore'):
        # AITER extensions are ABI-specific; a changed base image must not load them.
        manifest = json.loads((RECOVERY / 'aiter-jit-manifest.json').read_text())
        for entry in manifest['baseImageFiles']:
            if not Path(entry['path']).is_file() or digest(entry['path']) != entry['sha256']:
                raise RuntimeError('AMD base image changed or incomplete: ' + entry['path'])
        dest = WORKSPACE / '.cache/comfy/aiter-jit'
        for entry in manifest['files']:
            name = entry['name']
            if Path(name).name != name:
                raise RuntimeError('Invalid AITER manifest filename')
            copy_verified(Path(manifest['sourceDirectory']) / name,
                          dest / name, entry['sha256'])
        font = WORKSPACE / 'comfy-env/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf/DejaVuSans.ttf'
        ensure_link(font, '/usr/share/fonts/truetype/DejaVuSans.ttf')
        emit('ComfyUI root-disk prerequisites restored; AITER cache verified.')


def install_easytier():
    if not EASY_CONFIG.is_file():
        raise RuntimeError(f'Original private configuration is missing: {EASY_CONFIG}')
    archive = EASY / 'cache' / EASY_ARCHIVE
    archive.parent.mkdir(parents=True, exist_ok=True)
    if not archive.exists():
        part = archive.with_suffix('.zip.part')
        # Pinned release and SHA256, including when using the existing GH mirror.
        for url in (EASY_URL, 'https://ghfast.top/' + EASY_URL):
            result = subprocess.run(
                ['curl', '--fail', '--location', '--silent', '--show-error',
                 '--connect-timeout', '10', '--max-time', '180',
                 '--output', str(part), url], check=False)
            if result.returncode == 0 and digest(part) == EASY_SHA:
                part.replace(archive)
                break
        else:
            raise RuntimeError('Pinned EasyTier archive download/verification failed')
    if digest(archive) != EASY_SHA:
        raise RuntimeError(f'EasyTier archive hash mismatch; left unchanged: {archive}')
    with zipfile.ZipFile(archive) as bundle:
        for name in ('easytier-core', 'easytier-cli'):
            members = [x for x in bundle.namelist() if Path(x).name == name]
            if len(members) != 1:
                raise RuntimeError('Unexpected EasyTier archive layout')
            data = bundle.read(members[0])
            target = EASY / 'bin' / name
            target.parent.mkdir(exist_ok=True)
            sha = hashlib.sha256(data).hexdigest()
            if target.is_symlink():
                raise RuntimeError(f'Executable must be a persistent file: {target}')
            if target.exists():
                if digest(target) != sha:
                    raise RuntimeError(f'Conflicting EasyTier executable: {target}')
            else:
                fd, temp = tempfile.mkstemp(prefix=name + '.', dir=target.parent)
                try:
                    with os.fdopen(fd, 'wb') as handle:
                        handle.write(data)
                    os.chmod(temp, 0o755)
                    os.replace(temp, target)
                finally:
                    Path(temp).unlink(missing_ok=True)
            target.chmod(0o755)
    emit('EasyTier 2.6.4 verified in /mnt/workspace/easyTier/bin.')


def owned_easytier(pid):
    """A stale PID may belong to a different process after an instance reset."""
    try:
        proc = Path('/proc') / str(pid)
        args = (proc / 'cmdline').read_bytes().decode().split('\0')[:-1]
        stat = (proc / 'stat').read_text().rsplit(')', 1)[1].split()
        allowed = {str(EASY_CORE), '/opt/easytier/easytier-core'}
        if (stat[0] == 'Z' or not args or args[0] not in allowed
                or '-c' not in args
                or args[args.index('-c') + 1:args.index('-c') + 2] != [str(EASY_CONFIG)]):
            return None
        return stat[19]  # Linux process start time; verify again after pidfd_open.
    except (OSError, UnicodeError, IndexError):
        return None


def easy_pid():
    try:
        pid = int(EASY_PID.read_text().strip())
        if pid > 0 and owned_easytier(pid):
            return pid
    except (OSError, ValueError):
        pass
    # Recover a lost PID file without starting a duplicate tunnel.
    found = [int(p.name) for p in Path('/proc').iterdir()
             if p.name.isdigit() and owned_easytier(int(p.name))]
    if len(found) > 1:
        raise RuntimeError('Multiple EasyTier processes use this config; inspect before changing')
    return found[0] if found else None


def easy_action(action):
    if action in ('log', 'logs'):
        EASY_LOG.touch(exist_ok=True)
        os.execvp('tail', ['tail', '-n', '50', '-F', str(EASY_LOG)])
    with locked('easytier'):
        pid = easy_pid()
        if action == 'status':
            emit(f'EasyTier running, PID {pid}' if pid else 'EasyTier stopped')
            return bool(pid)
        if action in ('stop', 'restart') and pid:
            stamp = owned_easytier(pid)
            fd = os.pidfd_open(pid)
            try:
                if not stamp or owned_easytier(pid) != stamp:
                    raise RuntimeError('EasyTier process identity changed; not stopped')
                signal.pidfd_send_signal(fd, signal.SIGTERM)
                deadline = time.monotonic() + 15
                while owned_easytier(pid) == stamp and time.monotonic() < deadline:
                    time.sleep(0.1)
                if owned_easytier(pid) == stamp:
                    raise RuntimeError('EasyTier did not exit; no forced kill performed')
            finally:
                os.close(fd)
            pid = None
        if action == 'stop':
            EASY_PID.unlink(missing_ok=True)
            emit('EasyTier stopped')
            return True
        if pid:
            EASY_PID.write_text(str(pid) + '\n')
            emit(f'EasyTier already running, PID {pid}')
            return True
        install_easytier()
        with EASY_LOG.open('ab', buffering=0) as log:
            child = subprocess.Popen([str(EASY_CORE), '-c', str(EASY_CONFIG), '--no-tun'],
                                     cwd=EASY, stdin=subprocess.DEVNULL, stdout=log,
                                     stderr=log, start_new_session=True, close_fds=True)
        time.sleep(1)
        if child.poll() is not None or not owned_easytier(child.pid):
            raise RuntimeError(f'EasyTier failed to start; inspect private log: {EASY_LOG}')
        EASY_PID.write_text(str(child.pid) + '\n')
        emit(f'EasyTier started from persistent storage, PID {child.pid}')
        return True


def api(path):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(URL + path, timeout=5) as response:
        return json.load(response)


def check_service():
    stats = api('/system_stats')
    graph = json.loads((DEPLOY / 'v8-deployment/v8-amd-api.json').read_text())
    nodes = api('/object_info')
    missing = sorted({n['class_type'] for n in graph.values()} - nodes.keys())
    if missing:
        raise RuntimeError('V8 nodes missing: ' + ', '.join(missing))
    queue = api('/queue')
    return {'comfyuiVersion': stats['system']['comfyui_version'], 'missingNodes': missing,
            'running': len(queue['queue_running']), 'pending': len(queue['queue_pending'])}


def start_instance(timeout):
    with locked('instance-restore'):
        report = {'startedAt': datetime.now(timezone.utc).isoformat(), 'status': 'running'}
        output = DEPLOY / 'logs/last-instance-recovery.json'
        output.parent.mkdir(exist_ok=True)
        try:
            # Root filesystem is disposable; the mounted workspace must already exist.
            for required in (DEPLOY / 'runtime-lock.json', WORKSPACE / 'comfy-env/bin/python',
                             WORKSPACE / 'ComfyUI/main.py', EASY_CONFIG):
                if not required.is_file():
                    raise RuntimeError(f'Persistent deployment is missing: {required}')
            prepare_comfy()
            easy_action('start')
            report['easyTierPid'] = easy_pid()
            subprocess.run(['bash', str(DEPLOY / 'comfy.sh'), 'start'], check=True, timeout=30)
            deadline = time.monotonic() + timeout
            emit('Waiting for ComfyUI environment/model checks and API readiness...')
            while True:
                try:
                    api('/system_stats')
                    break
                except (OSError, ValueError):
                    status = subprocess.run(['bash', str(DEPLOY / 'comfy.sh'), 'status'],
                                            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                            timeout=10)
                    if status.returncode == 3:
                        raise RuntimeError('ComfyUI startup exited; inspect logs/comfyui.log')
                    if time.monotonic() >= deadline:
                        raise RuntimeError('ComfyUI readiness timed out; inspect logs/comfyui.log')
                    time.sleep(2)
            report['comfyui'] = check_service()
            report['status'] = 'ready'
            emit('Ready: ComfyUI API and V8 nodes verified. Use the EasyTier address configured on this instance.')
            emit('Peer reachability must be checked from the connecting computer.')
        except Exception as exc:
            report.update(status='failed', error=str(exc))
            raise
        finally:
            report['finishedAt'] = datetime.now(timezone.utc).isoformat()
            output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', nargs='?', default='start', choices=('start', 'prepare', 'status', 'easytier'))
    parser.add_argument('easytier_action', nargs='?', default='start',
                        choices=('start', 'stop', 'restart', 'status', 'log', 'logs'))
    parser.add_argument('--timeout', type=int, default=900)
    args = parser.parse_args()
    if args.action == 'prepare':
        prepare_comfy()
    elif args.action == 'easytier':
        if not easy_action(args.easytier_action):
            return 3
    elif args.action == 'status':
        pid = easy_pid()
        emit(json.dumps({'easyTierPid': pid, 'comfyui': check_service()}, ensure_ascii=False))
        if not pid:
            return 3
    else:
        start_instance(args.timeout)
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as error:
        print('Recovery failed: ' + str(error), file=sys.stderr, flush=True)
        raise SystemExit(1)
