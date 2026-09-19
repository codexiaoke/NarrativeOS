# SPDX-License-Identifier: AGPL-3.0-or-later
"""NarrativeOS's private SearXNG process. No shell, user Python, or public listener."""
import hmac
import json
import logging
import os
from pathlib import Path
import signal
import sys
import tempfile
import threading

# -I ignores ambient PYTHONPATH. Only our signed, bundled integration directory is added.
sys.path.insert(0, str(Path(__file__).resolve().parent))
config = json.loads(sys.stdin.readline())
secret = config['token']
state = Path(config['stateRoot'])
state.mkdir(parents=True, exist_ok=True)
cache = state / 'cache'
cache.mkdir(exist_ok=True)
tempfile.tempdir = str(cache)
os.environ['SEARXNG_SETTINGS_PATH'] = str(state / 'settings.yml')
# No ambient proxy or credentials are inherited by the engine transport.
for variable in ('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'):
    os.environ.pop(variable, None)

import yaml

engines = ['360search', 'sogou', 'bing', 'baidu', 'duckduckgo', 'google']
settings = {
    'use_default_settings': {'engines': {'keep_only': engines}},
    'general': {'debug': False, 'instance_name': 'NarrativeOS Search', 'enable_metrics': False},
    'server': {'secret_key': secret, 'bind_address': '127.0.0.1', 'limiter': False, 'public_instance': False, 'image_proxy': False},
    'search': {'formats': ['json'], 'default_lang': 'auto', 'safe_search': 0},
    'outgoing': {'request_timeout': 6.0, 'max_request_timeout': 8.0, 'pool_connections': 16},
    'engines': [{'name': name, 'disabled': False, 'timeout': 6.0} for name in engines],
    'valkey': {'url': False},
}
if config.get('proxyUrl'):
    settings['outgoing']['proxies'] = {'all://': [config['proxyUrl']]}
settings_file = state / 'settings.yml'
settings_file.write_text(yaml.safe_dump(settings), encoding='utf-8')
settings_file.chmod(0o600)
logging.disable(logging.CRITICAL)  # Avoid writing queries, URLs or proxy details to logs.
from searx.webapp import app
from flask import jsonify, request
from waitress import create_server
from web_fetch import fetch_page, cancel

app.config['MAX_CONTENT_LENGTH'] = 32768

@app.before_request
def authorize():
    if not hmac.compare_digest(request.headers.get('Authorization', ''), 'Bearer ' + secret):
        return jsonify(error='访问被拒绝'), 403
    if request.path not in ('/search', '/healthz', '/nos/fetch', '/nos/cancel'):
        return jsonify(error='访问被拒绝'), 404

@app.post('/nos/fetch')
def page():
    try:
        payload = request.get_json()
        return jsonify(fetch_page(payload.get('url'), config.get('proxyUrl'), request.headers.get('X-NOS-Request-Id', '')))
    except ValueError as error:
        return jsonify(error=str(error)), 422
    except Exception:
        return jsonify(error='WEB_PROVIDER_ERROR: 无法读取网页，请检查网络或代理。'), 502

@app.post('/nos/cancel')
def abort_fetch():
    cancel(request.get_json().get('requestId', ''))
    return jsonify(cancelled=True)

server = create_server(app, host='127.0.0.1', port=0, threads=6, channel_timeout=30, max_request_body_size=32768, expose_tracebacks=False)

def parent_watch():
    sys.stdin.read()
    os._exit(0)

threading.Thread(target=parent_watch, daemon=True).start()
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
print(json.dumps({'ready': True, 'port': server.effective_port}), flush=True)
try:
    server.run()
finally:
    server.close()
