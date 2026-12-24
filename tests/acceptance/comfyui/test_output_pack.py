import importlib.util
from pathlib import Path
import struct
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('pack', Path(__file__).parent / 'output-pack-node/__init__.py')
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)

class PackTests(unittest.TestCase):
    def test_float_wave_preserves_samples_and_header(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'audio.wav'
            data = struct.pack('<4f', 0.125, -0.75, 1.0, -1.0)
            pack.write_float_wav(path, data, 32000, 2)
            actual = path.read_bytes()
            self.assertEqual(actual[:4], b'RIFF')
            self.assertEqual(struct.unpack('<I', actual[4:8])[0], len(actual)-8)
            self.assertEqual(struct.unpack('<HHIIHH', actual[20:36]), (3, 2, 32000, 256000, 8, 32))
            self.assertEqual(struct.unpack('<I', actual[44:48])[0], 2)
            self.assertEqual(actual[56:], data)
    def test_rejects_partial_audio_frames(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'invalid.wav'
            with self.assertRaises(ValueError):
                pack.write_float_wav(path, b'123', 32000, 2)
            self.assertFalse(path.exists())
    def test_manifest_hash_detects_changed_file(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'frame.png'
            path.write_bytes(b'first')
            before=pack.describe_file(path)
            path.write_bytes(b'other')
            self.assertNotEqual(before['sha256'], pack.describe_file(path)['sha256'])
            self.assertEqual(before['sizeBytes'], 5)

if __name__ == '__main__': unittest.main()
