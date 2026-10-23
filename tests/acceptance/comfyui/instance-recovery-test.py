"""Isolated recovery guard checks; no GPU, network, or production writes.

Pass the deployed recover-instance.py as argv[1] when running on the server.
"""
import hashlib
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

DEFAULT = Path(__file__).resolve().parents[3] / 'integrations/comfyui/h3-v8-amd-gfx942/recovery/recover-instance.py'
source = Path(sys.argv.pop(1)) if len(sys.argv) > 1 else DEFAULT
spec = importlib.util.spec_from_file_location('instance_recovery', source)
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)


class RecoveryGuards(unittest.TestCase):
    def test_missing_root_link_and_idempotency(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            font = root / 'workspace/font.ttf'
            font.parent.mkdir()
            font.write_bytes(b'persistent font')
            link = root / 'root/usr/share/fonts/font.ttf'
            recovery.ensure_link(font, link)
            recovery.ensure_link(font, link)
            self.assertEqual(link.read_bytes(), font.read_bytes())
            link.unlink()
            recovery.ensure_link(font, link)
            self.assertEqual(link.resolve(), font.resolve())

    def test_conflicting_root_file_is_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            a, b = Path(directory) / 'source', Path(directory) / 'target'
            a.write_bytes(b'expected')
            b.write_bytes(b'user content')
            with self.assertRaises(RuntimeError):
                recovery.ensure_link(a, b)
            self.assertEqual(b.read_bytes(), b'user content')

    def test_cache_recovery_rejects_modified_source_and_target(self):
        with tempfile.TemporaryDirectory() as directory:
            a, b = Path(directory) / 'source', Path(directory) / 'target'
            a.write_bytes(b'verified extension')
            sha = hashlib.sha256(a.read_bytes()).hexdigest()
            recovery.copy_verified(a, b, sha)
            recovery.copy_verified(a, b, sha)
            b.write_bytes(b'changed target')
            with self.assertRaises(RuntimeError):
                recovery.copy_verified(a, b, sha)
            self.assertEqual(b.read_bytes(), b'changed target')
            b.unlink()
            a.write_bytes(b'changed source')
            with self.assertRaises(RuntimeError):
                recovery.copy_verified(a, b, sha)
            self.assertFalse(b.exists())

    def test_offline_easytier_restore_does_not_modify_private_config(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / 'easytier.toml'
            config.write_text('ipv4 = "192.0.2.20/24"\n')
            archive = root / 'cache' / recovery.EASY_ARCHIVE
            archive.parent.mkdir()
            with zipfile.ZipFile(archive, 'w') as bundle:
                bundle.writestr('release/easytier-core', b'core fixture')
                bundle.writestr('release/easytier-cli', b'cli fixture')
            with patch.object(recovery, 'EASY', root), patch.object(recovery, 'EASY_CONFIG', config), \
                    patch.object(recovery, 'EASY_SHA', recovery.digest(archive)), \
                    patch.object(recovery.subprocess, 'run', side_effect=AssertionError('No network allowed')):
                recovery.install_easytier()
                recovery.install_easytier()
                self.assertEqual((root / 'bin/easytier-core').read_bytes(), b'core fixture')
                self.assertEqual(config.read_text(), 'ipv4 = "192.0.2.20/24"\n')
                archive.write_bytes(b'corrupt cache')
                with self.assertRaises(RuntimeError):
                    recovery.install_easytier()

    @unittest.skipUnless(Path('/proc/self/stat').exists(), 'Linux PID ownership check')
    def test_stale_pid_cannot_target_unrelated_process(self):
        self.assertIsNone(recovery.owned_easytier(os.getpid()))


if __name__ == '__main__':
    unittest.main()
