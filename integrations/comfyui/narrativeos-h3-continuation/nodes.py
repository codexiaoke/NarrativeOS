import importlib
import json

latent_files = importlib.import_module('.latent-files', __package__)
continuation = importlib.import_module('.continuation', __package__)


class NarrativeOSH3LatentLoader:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'filename': ('STRING', {'default': ''}),
                             'sha256': ('STRING', {'default': ''})}}

    RETURN_TYPES = ('LATENT', 'STRING')
    RETURN_NAMES = ('source_latent', 'metadata')
    FUNCTION = 'load'
    CATEGORY = 'NarrativeOS/continuation'

    @classmethod
    def IS_CHANGED(cls, filename, sha256):
        if filename == '' and sha256 == '':
            return 'empty'
        import folder_paths
        path = latent_files.resolve_input_file(folder_paths.get_input_directory(), filename, sha256)
        # Rehash cached files too. A path/hash string does not prove bytes are unchanged.
        return latent_files.inspect_file(path, sha256)['sha256']

    def load(self, filename, sha256):
        if filename == '' and sha256 == '':
            return None, json.dumps({'format': latent_files.FORMAT, 'status': 'empty'})
        import folder_paths
        path = latent_files.resolve_input_file(folder_paths.get_input_directory(), filename, sha256)
        latent, metadata = latent_files.load_latent(path, sha256)
        return latent, json.dumps(metadata, ensure_ascii=False)


class NarrativeOSH3Continuation:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'positive': ('CONDITIONING',), 'source_latent': ('LATENT',), 'target_latent': ('LATENT',),
                             'source_end_frames': ('INT', {'default': 22, 'min': 5, 'max': 3600}),
                             'context_frames': ('INT', {'default': 5, 'min': 5, 'max': 360}),
                             'strategy': (['guide', 'masked', 'guide_redraw'], {'default': 'guide'}),
                             'redraw_strength': ('FLOAT', {'default': 0.0, 'min': 0.0, 'max': 1.0})},
                'optional': {'model': ('MODEL',)}}

    RETURN_TYPES = ('CONDITIONING', 'LATENT', 'STRING')
    RETURN_NAMES = ('positive', 'target_latent', 'continuation_report')
    FUNCTION = 'prepare'
    CATEGORY = 'NarrativeOS/continuation'

    def prepare(self, positive, source_latent, target_latent, source_end_frames, context_frames,
                strategy='guide', redraw_strength=0.0, model=None):
        if source_latent is None:
            # An explicitly empty optional loader is a real bypass, retaining original inputs.
            report = json.dumps({'schemaVersion': 1, 'strategy': 'independent', 'sourceStatus': 'empty',
                                 'modelModified': False, 'samplerModified': False, 'qualityAccepted': False})
            return {'ui': {'text': [report]}, 'result': (positive, target_latent, report)}
        guided, target, report = continuation.prepare_continuation(positive, source_latent, target_latent,
                                                                  source_end_frames, context_frames, strategy, redraw_strength, model)
        text = json.dumps(report, ensure_ascii=False)
        # Persist the exact report in Comfy history even if the optional STRING output is not connected.
        return {'ui': {'text': [text]}, 'result': (guided, target, text)}


NODE_CLASS_MAPPINGS = {'NarrativeOSH3LatentLoader': NarrativeOSH3LatentLoader,
                       'NarrativeOSH3Continuation': NarrativeOSH3Continuation}
NODE_DISPLAY_NAME_MAPPINGS = {'NarrativeOSH3LatentLoader': 'NarrativeOS · H3 AV潜空间读取',
                              'NarrativeOSH3Continuation': 'NarrativeOS · H3 AV原子续接'}
