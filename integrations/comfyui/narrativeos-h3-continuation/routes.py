"""A binary AV-state upload endpoint, isolated from image/media loaders."""
import importlib
import asyncio
import os
from pathlib import Path
import uuid

latent_files = importlib.import_module('.latent-files', __package__)


def upload_directory(input_directory):
    root = Path(input_directory).resolve()
    directory = root / 'narrativeos_latents'
    if directory.is_symlink():
        raise ValueError('Linked latent upload directory is forbidden')
    directory.mkdir(mode=0o700, exist_ok=True)
    if directory.resolve() != directory:
        raise ValueError('Latent upload directory escaped the input root')
    return directory


async def store_upload(input_directory, content, expected_sha256, declared_length=None):
    if not latent_files.HASH.fullmatch(expected_sha256 or ''):
        raise ValueError('Invalid expected SHA256')
    if declared_length is not None and (declared_length < 10 or declared_length > latent_files.MAX_BYTES):
        raise ValueError('Invalid declared latent size')
    directory = upload_directory(input_directory)
    temporary = directory / f'.pending-{uuid.uuid4().hex}'
    destination = directory / f'{expected_sha256}.safetensors'
    count = 0
    try:
        with temporary.open('xb') as handle:
            os.chmod(temporary, 0o600)
            async for chunk in content:
                count += len(chunk)
                if count > latent_files.MAX_BYTES:
                    raise ValueError('Latent exceeds upload limit')
                handle.write(chunk)
        if declared_length is not None and count != declared_length:
            raise ValueError('Incomplete latent upload')
        await asyncio.to_thread(latent_files.inspect_file, temporary, expected_sha256)
        if destination.exists() or destination.is_symlink():
            # Refuse corrupt prior files rather than treating filename existence as success.
            await asyncio.to_thread(latent_files.inspect_file, destination, expected_sha256)
            temporary.unlink()
        else:
            os.replace(temporary, destination)
        return {'filename': f'narrativeos_latents/{expected_sha256}.safetensors',
                'sha256': expected_sha256, 'sizeBytes': count, 'format': latent_files.FORMAT}
    finally:
        temporary.unlink(missing_ok=True)


def register_routes():
    from aiohttp import web
    import folder_paths
    from server import PromptServer

    @PromptServer.instance.routes.post('/narrativeos/latent')
    async def upload(request):
        if request.content_type != 'application/octet-stream':
            return web.json_response({'error': 'binary_content_type_required'}, status=415)
        try:
            result = await store_upload(folder_paths.get_input_directory(), request.content.iter_chunked(1024 * 1024),
                                        request.headers.get('x-narrativeos-sha256'), request.content_length)
            return web.json_response(result)
        except (ValueError, OSError, UnicodeError):
            return web.json_response({'error': 'invalid_latent_upload'}, status=400)
