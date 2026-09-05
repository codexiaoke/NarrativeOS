"""Developer-only: create a cross-platform hash lock from reviewed downloaded wheels."""
import concurrent.futures
import email
import json
from pathlib import Path
import subprocess
import sys
import zipfile


def metadata(wheel):
    with zipfile.ZipFile(wheel) as archive:
        info = email.message_from_bytes(archive.read(next(name for name in archive.namelist() if name.endswith('.dist-info/METADATA'))))
    name, version = info['Name'], info['Version']
    raw = subprocess.check_output(['curl', '-fsSL', '--retry', '2', '--max-time', '30', f'https://pypi.org/pypi/{name}/{version}/json'])
    result = json.loads(raw)
    hashes = sorted({item['digests']['sha256'] for item in result['urls'] if item['packagetype'] == 'bdist_wheel'})
    return f'{name}=={version} \\\n' + ' \\\n'.join('    --hash=sha256:' + value for value in hashes)

with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    entries = sorted(pool.map(metadata, Path(sys.argv[1]).glob('*.whl')))
Path(__file__).with_name('requirements.lock').write_text('# Exact dependencies for the bundled Python 3.13 runtime; only verified wheels are installed.\n' + '\n'.join(entries) + '\n')
