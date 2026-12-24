"""CPU tensor/file tests; Comfy API boundaries are fixtures, no GPU or paid job."""
import asyncio
import hashlib
import importlib
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
sys.dont_write_bytecode = True

import torch
from safetensors.torch import save_file

PACKAGE = 'narrativeos_h3_test'
ROOT = Path(__file__).resolve().parents[3] / 'integrations/comfyui/narrativeos-h3-continuation'
package = types.ModuleType(PACKAGE)
package.__path__ = [str(ROOT)]
sys.modules[PACKAGE] = package

# Native Comfy constructor/conditioning API boundary fixtures; all data and slicing are real torch tensors.
class NestedTensor:
    def __init__(self, tensors):
        self.tensors = tuple(tensors)

class PackedLayout:
    def __init__(self, text_len, latent_t, latent_h, latent_w, audio_t, keyframes=None, refs=None):
        pass

for name in ('comfy', 'comfy.ldm', 'comfy.ldm.minimax'):
    module = types.ModuleType(name)
    module.__path__ = []
    sys.modules[name] = module
native = types.ModuleType('comfy.nested_tensor')
native.NestedTensor = NestedTensor
sys.modules[native.__name__] = native
model_module = types.ModuleType('comfy.ldm.minimax.model')
model_module.PackedLayout = PackedLayout
sys.modules[model_module.__name__] = model_module
helpers = types.ModuleType('node_helpers')
helpers.conditioning_set_values = lambda positive, values: [[entry[0], {**entry[1], **values}] for entry in positive]
sys.modules[helpers.__name__] = helpers

files = importlib.import_module(f'{PACKAGE}.latent-files')
continuation = importlib.import_module(f'{PACKAGE}.continuation')
routes = importlib.import_module(f'{PACKAGE}.routes')
nodes = importlib.import_module(f'{PACKAGE}.nodes')


class Diffusion:
    def forward(self, x, denoise_mask=None, audio_denoise_mask=None):
        return x

MODEL = types.SimpleNamespace(model=types.SimpleNamespace(diffusion_model=Diffusion(), _denoise_mask_conds=lambda: None))


def latent(frames, empty=False, height=2):
    temporal = continuation.video_tokens(frames)
    video = torch.arange(24 * temporal * height * 2, dtype=torch.float32).reshape(1, 24, temporal, height, 2)
    audio = torch.arange(32 * 2 * round(frames * 40 / 24), dtype=torch.float32).reshape(1, 32, 2, -1)
    if empty:
        video.zero_(); audio.zero_()
    return {'samples': NestedTensor((video, audio))}


def make_file(root, dtype=torch.float32):
    source = latent(192)
    video, audio = source['samples'].tensors
    path = Path(root) / 'latent.safetensors'
    save_file({'latent.0.0': video.to(dtype), 'latent.0.1': audio.to(dtype)}, str(path))
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    return path, digest


class H3Tests(unittest.TestCase):
    def setUp(self):
        self.source = latent(192)
        self.target = latent(73, empty=True)
        self.positive = [[torch.tensor([1.0]), {'minimax_refs': [{'kind': 'image', 'identity': 'baseline'}]}]]

    def prepare(self, **kwargs):
        return continuation.prepare_continuation(self.positive, self.source, self.target, 192, 22, **kwargs)

    def test_safe_round_trip_real_tensor_and_three_dtypes(self):
        for dtype in (torch.float32, torch.float16, torch.bfloat16):
            with tempfile.TemporaryDirectory() as root:
                path, digest = make_file(root, dtype)
                loaded, meta = files.load_latent(path, digest)
                self.assertEqual(meta['video']['frameCount'], 192)
                self.assertEqual(meta['audio']['latentFrames'], 320)
                expected = self.source['samples'].tensors
                for actual, original in zip(loaded['samples'].tensors, expected):
                    self.assertTrue(torch.equal(actual, original.to(dtype)))
                with self.assertRaises(ValueError):
                    files.load_latent(path, '0' * 64)

    def test_guide_exact_selected_tail_preserves_references_and_empty_target(self):
        positive, target, report = self.prepare()
        guide = positive[0][1]['minimax_keyframes'][0]
        source_video, source_audio = self.source['samples'].tensors
        self.assertTrue(torch.equal(guide['latent'], source_video[:, :, 50:57]))
        self.assertTrue(torch.equal(guide['audio_latent'], source_audio[..., 283:320]))
        self.assertEqual(positive[0][1]['minimax_refs'], self.positive[0][1]['minimax_refs'])
        self.assertNotIn('minimax_keyframes', self.positive[0][1])
        self.assertNotIn('noise_mask', target)
        self.assertTrue(all(torch.count_nonzero(t) == 0 for t in target['samples'].tensors))
        self.assertEqual(report['newContentStartSeconds'], 22 / 24)
        self.assertEqual(report['newContentDurationSeconds'], 51 / 24)
        self.assertFalse(report['qualityAccepted'])

    def test_end_point_uses_selected_original_window_and_cumulative_audio_clock(self):
        _, _, report = continuation.prepare_continuation(self.positive, self.source, self.target, 158, 22)
        self.assertEqual(report['sourceStartFrames'], 136)
        self.assertEqual(report['sourceAudioStart'], 227)
        self.assertEqual(report['sourceAudioEnd'], 263)
        self.assertEqual(report['contextAudioTokens'], 36)  # round(end)-round(start), not round(context)

    def test_multiple_conditioning_entries_preserve_their_own_guides_and_metadata(self):
        first = {'resolved_frame_index': 39, 'latent': torch.ones((1, 24, 2, 2, 2)), 'identity': 'first'}
        second = {'resolved_frame_index': 56, 'latent': torch.full((1, 24, 2, 2, 2), 2.0), 'identity': 'second'}
        positive = [
            [torch.tensor([1.0]), {'minimax_keyframes': [first], 'minimax_refs': [{'identity': 'first'}], 'pooled_output': torch.tensor([3.0])}],
            [torch.tensor([2.0]), {'minimax_keyframes': [second], 'minimax_refs': [{'identity': 'second'}], 'pooled_output': torch.tensor([4.0])}],
        ]
        source_video, source_audio = self.source['samples'].tensors
        for strategy, strength in (('guide', 0.0), ('masked', 0.0), ('guide_redraw', 0.1)):
            with self.subTest(strategy=strategy):
                guided, _, _ = continuation.prepare_continuation(positive, self.source, self.target, 192, 22,
                                                                 strategy, strength, MODEL)
                self.assertEqual(len(guided), 2)
                for index, original_guide in enumerate((first, second)):
                    guides = guided[index][1]['minimax_keyframes']
                    self.assertEqual(len(guides), 2)
                    self.assertIs(guides[0], original_guide)
                    self.assertTrue(torch.equal(guides[1]['latent'], source_video[:, :, 50:57]))
                    self.assertTrue(torch.equal(guides[1]['audio_latent'], source_audio[..., 283:320]))
                    self.assertIs(guided[index][0], positive[index][0])
                    self.assertIs(guided[index][1]['minimax_refs'], positive[index][1]['minimax_refs'])
                    self.assertIs(guided[index][1]['pooled_output'], positive[index][1]['pooled_output'])
                    self.assertEqual(len(positive[index][1]['minimax_keyframes']), 1)
                self.assertIsNot(guided[0][1]['minimax_keyframes'], guided[1][1]['minimax_keyframes'])
                self.assertIsNot(guided[0][1]['minimax_keyframes'][1], guided[1][1]['minimax_keyframes'][1])

    def test_later_conditioning_opening_conflicts_and_malformed_guides_are_rejected(self):
        for guides in ([{'resolved_frame_index': 0}], [{'resolved_frame_index': 21}],
                       [{'resolved_frame_index': float('nan')}], [{'resolved_frame_index': True}],
                       [{'latent': torch.zeros(1)}], ['invalid'], None, {'resolved_frame_index': 39}):
            with self.subTest(guides=guides):
                positive = [self.positive[0], [torch.tensor([2.0]), {'minimax_keyframes': guides}]]
                with self.assertRaises(ValueError):
                    continuation.prepare_continuation(positive, self.source, self.target, 192, 22)
                self.assertNotIn('minimax_keyframes', self.positive[0][1])

    def test_masked_copies_exact_prefix_and_protects_both_streams(self):
        positive, target, _ = self.prepare(strategy='masked', model=MODEL)
        guide = positive[0][1]['minimax_keyframes'][0]
        video, audio = target['samples'].tensors
        video_mask, audio_mask = target['noise_mask'].tensors
        self.assertTrue(torch.equal(video[:, :, :7], guide['latent']))
        self.assertTrue(torch.equal(audio[..., :37], guide['audio_latent']))
        self.assertTrue(torch.all(video_mask[:, :, :7] == 0))
        self.assertTrue(torch.all(audio_mask[..., :37] == 0))
        self.assertTrue(torch.all(video_mask[:, :, 7:] == 1))
        self.assertTrue(torch.all(audio_mask[..., 37:] == 1))
        self.assertTrue(torch.count_nonzero(self.target['samples'].tensors[0]) == 0)

    def test_soft_redraw_reports_static_fractional_mask_and_keeps_model(self):
        original_model = MODEL.model.diffusion_model
        _, target, report = self.prepare(strategy='guide_redraw', redraw_strength=0.1, model=MODEL)
        video_mask, audio_mask = target['noise_mask'].tensors
        self.assertTrue(torch.all(video_mask[:, :, :7] == 0.1))
        self.assertTrue(torch.all(audio_mask[..., :37] == 0.1))
        self.assertEqual(report['implementation'], 'native-guide-with-static-av-noise-mask')
        self.assertIs(MODEL.model.diffusion_model, original_model)
        self.assertFalse(report['modelModified'])

    def test_reject_invalid_shapes_boundaries_conflicts_or_missing_native_mask(self):
        for end, context in ((193, 22), (192, 6), (209, 22), (22, 39), (192, 73)):
            with self.assertRaises(ValueError):
                continuation.prepare_continuation(self.positive, self.source, self.target, end, context)
        with self.assertRaises(ValueError):
            continuation.prepare_continuation(self.positive, self.source, latent(73, empty=True, height=4), 192, 22)
        with self.assertRaises(ValueError):
            continuation.prepare_continuation(self.positive, self.source, latent(73), 192, 22)
        with self.assertRaises(RuntimeError):
            self.prepare(strategy='masked', model=None)
        with self.assertRaises(ValueError):
            self.prepare(strategy='guide_redraw', redraw_strength=0, model=MODEL)
        self.positive[0][1]['minimax_keyframes'] = [{'resolved_frame_index': 0}]
        with self.assertRaises(ValueError):
            self.prepare()

    def test_binary_upload_integrity_and_atomic_content_addressing(self):
        async def run(root):
            path, digest = make_file(root)
            data = path.read_bytes()
            async def chunks():
                yield data[:29]; yield data[29:]
            result = await routes.store_upload(root, chunks(), digest, len(data))
            self.assertEqual(result['filename'], f'narrativeos_latents/{digest}.safetensors')
            self.assertEqual(result, await routes.store_upload(root, chunks(), digest, len(data)))
            destination = files.resolve_input_file(root, result['filename'], digest)
            self.assertEqual(destination.read_bytes(), data)
            with self.assertRaises(ValueError):
                await routes.store_upload(root, chunks(), '0' * 64, len(data))
            with self.assertRaises(ValueError):
                await routes.store_upload(root, chunks(), digest, len(data) + 1)
            self.assertFalse(list(destination.parent.glob('.pending-*')))
            destination.write_bytes(data[:-1])
            with self.assertRaises(ValueError):
                await routes.store_upload(root, chunks(), digest, len(data))
        with tempfile.TemporaryDirectory() as root:
            asyncio.run(run(root))

    def test_duplicate_header_nonfinite_truncated_and_symlink_rejected(self):
        with tempfile.TemporaryDirectory() as root:
            path, digest = make_file(root)
            raw = bytearray(path.read_bytes())
            raw[-4:] = b'\x00\x00\x80\x7f'
            path.write_bytes(raw)
            with self.assertRaises(ValueError):
                files.inspect_file(path)
            path.write_bytes(raw[:-1])
            with self.assertRaises(ValueError):
                files.inspect_file(path)
            other = Path(root) / 'linked.safetensors'
            other.symlink_to(path)
            with self.assertRaises(OSError):
                files.inspect_file(other)
            with self.assertRaises(ValueError):
                files.resolve_input_file(root, '../latent.safetensors', digest)

    def test_empty_optional_loader_and_continuation_are_true_bypass(self):
        source, metadata = nodes.NarrativeOSH3LatentLoader().load('', '')
        self.assertIsNone(source)
        response = nodes.NarrativeOSH3Continuation().prepare(self.positive, source, self.target, 22, 5)
        positive, target, report = response['result']
        self.assertIs(positive, self.positive)
        self.assertIs(target, self.target)
        self.assertEqual(json.loads(report)['strategy'], 'independent')
        self.assertEqual(response['ui']['text'], [report])

    def test_native_node_emits_exact_typed_report_for_comfy_history(self):
        response = nodes.NarrativeOSH3Continuation().prepare(self.positive, self.source, self.target, 192, 22,
                                                           strategy='masked', model=MODEL)
        positive, target, report = response['result']
        self.assertEqual(response['ui']['text'], [report])
        parsed = json.loads(report)
        self.assertEqual(parsed['sourceAudioStart'], 283)
        self.assertEqual(parsed['sourceAudioEnd'], 320)
        self.assertEqual(parsed['strategy'], 'masked')
        self.assertFalse(parsed['qualityAccepted'])
        self.assertTrue(torch.equal(positive[0][1]['minimax_keyframes'][0]['latent'], target['samples'].tensors[0][:, :, :7]))

    def test_archived_mask_pair_validates_but_is_not_applied_to_next_source(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'masked.safetensors'
            video, audio = self.source['samples'].tensors
            tensors = {'latent.0.0': video, 'latent.0.1': audio,
                       'latent.1.0': torch.zeros((1, 1, 57, 2, 2)), 'latent.1.1': torch.ones((1, 1, 1, 320))}
            save_file(tensors, str(path))
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            loaded, _ = files.load_latent(path, digest)
            self.assertEqual(set(loaded), {'samples'})
            self.assertTrue(torch.equal(loaded['samples'].tensors[0], video))
            tensors['latent.1.1'].fill_(1.1)
            save_file(tensors, str(path))
            with self.assertRaises(ValueError):
                files.inspect_file(path)
            tensors.pop('latent.1.0')
            save_file(tensors, str(path))
            with self.assertRaises(ValueError):
                files.inspect_file(path)

    def test_masked_window_archive_can_be_read_as_next_explicit_source(self):
        _, prepared, _ = self.prepare(strategy='masked', model=MODEL)
        video, audio = prepared['samples'].tensors
        video_mask, audio_mask = prepared['noise_mask'].tensors
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'window.safetensors'
            save_file({'latent.0.0': video, 'latent.0.1': audio,
                       'latent.1.0': video_mask, 'latent.1.1': audio_mask}, str(path))
            loaded, metadata = files.load_latent(path, hashlib.sha256(path.read_bytes()).hexdigest())
            self.assertEqual(metadata['video']['frameCount'], 73)
            self.assertNotIn('noise_mask', loaded)
            guided, next_target, report = continuation.prepare_continuation(self.positive, loaded, latent(73, empty=True), 73, 22,
                                                                           strategy='masked', model=MODEL)
            self.assertTrue(torch.equal(guided[0][1]['minimax_keyframes'][0]['latent'], video[:, :, 15:22]))
            self.assertEqual(report['sourceAudioStart'], 85)
            self.assertEqual(report['sourceAudioEnd'], 122)
            self.assertTrue(torch.all(next_target['noise_mask'].tensors[0][:, :, :7] == 0))

    def test_real_http_binary_endpoint_rejects_wrong_mime_and_hash(self):
        from aiohttp import web
        from aiohttp.test_utils import TestClient, TestServer
        async def run(root):
            path, digest = make_file(root)
            data = path.read_bytes()
            folder_paths = types.ModuleType('folder_paths')
            folder_paths.get_input_directory = lambda: root
            server = types.ModuleType('server')
            server.PromptServer = types.SimpleNamespace(instance=types.SimpleNamespace(routes=web.RouteTableDef()))
            previous_folder, previous_server = sys.modules.get('folder_paths'), sys.modules.get('server')
            sys.modules['folder_paths'], sys.modules['server'] = folder_paths, server
            try:
                routes.register_routes()
                app = web.Application()
                app.add_routes(server.PromptServer.instance.routes)
                async with TestClient(TestServer(app)) as client:
                    response = await client.post('/narrativeos/latent', data=data,
                                                 headers={'content-type': 'application/octet-stream', 'x-narrativeos-sha256': digest})
                    self.assertEqual(response.status, 200)
                    self.assertEqual((await response.json())['sha256'], digest)
                    response = await client.post('/narrativeos/latent', data=data,
                                                 headers={'content-type': 'image/png', 'x-narrativeos-sha256': digest})
                    self.assertEqual(response.status, 415)
                    response = await client.post('/narrativeos/latent', data=data,
                                                 headers={'content-type': 'application/octet-stream', 'x-narrativeos-sha256': '0' * 64})
                    self.assertEqual(response.status, 400)
                    self.assertFalse(list((Path(root) / 'narrativeos_latents').glob('.pending-*')))
            finally:
                if previous_folder is None:
                    sys.modules.pop('folder_paths', None)
                else:
                    sys.modules['folder_paths'] = previous_folder
                if previous_server is None:
                    sys.modules.pop('server', None)
                else:
                    sys.modules['server'] = previous_server
        with tempfile.TemporaryDirectory() as root:
            asyncio.run(run(root))


if __name__ == '__main__':
    unittest.main()
