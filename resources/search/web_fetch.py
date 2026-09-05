# SPDX-License-Identifier: AGPL-3.0-or-later
"""Anonymous, bounded public-page retrieval for the bundled web_fetch provider."""
import ipaddress
import socket
import threading
from urllib.parse import urlsplit, urlunsplit, urljoin

from curl_cffi import CurlOpt, ffi, lib
from curl_cffi.requests import Session

_ACTIVE = {}
_LOCK = threading.Lock()


def cancel(request_id):
    with _LOCK:
        current = _ACTIVE.get(request_id)
    if current:
        current.set()


def public_target(raw):
    if not isinstance(raw, str) or len(raw) > 8192:
        raise ValueError('WEB_INVALID_URL: 网页地址无效或过长。')
    url = urlsplit(raw)
    if url.scheme not in ('http', 'https') or not url.hostname or url.username is not None or url.password is not None:
        raise ValueError('WEB_URL_BLOCKED: 只允许不含账号密码的公开 HTTP(S) 网页。')
    port = url.port or (443 if url.scheme == 'https' else 80)
    if port not in (80, 443) or '%' in url.hostname or url.hostname.endswith('.local'):
        raise ValueError('WEB_URL_BLOCKED: 不读取本机、局域网或非网页端口。')
    addresses = {item[4][0] for item in socket.getaddrinfo(url.hostname, port, type=socket.SOCK_STREAM)}
    if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
        raise ValueError('WEB_URL_BLOCKED: 不读取本机、局域网或保留地址。')
    address = sorted(addresses, key=lambda value: ':' in value)[0]
    host = f'[{address}]' if ':' in address else address
    pinned = urlunsplit((url.scheme, f'{host}:{port}', url.path or '/', url.query, ''))
    return url, pinned


def fetch_page(raw, proxy, request_id):
    stopped = threading.Event()
    with _LOCK:
        _ACTIVE[request_id] = stopped
    try:
        initial, _ = public_target(raw)
        current = raw
        for _ in range(6):
            if stopped.is_set():
                raise ValueError('WEB_ABORTED: 已取消网页读取。')
            parsed, pinned = public_target(current)
            if (parsed.scheme, parsed.netloc) != (initial.scheme, initial.netloc):
                raise ValueError(f'WEB_REDIRECT_BLOCKED: 网页跳转到其他站点，请直接读取新地址：{current}')
            target = urlsplit(pinned)
            port = parsed.port or (443 if parsed.scheme == 'https' else 80)
            host = f'[{parsed.hostname}]' if ':' in parsed.hostname else parsed.hostname
            address = f'[{target.hostname}]' if ':' in target.hostname else target.hostname
            chunks = []
            size = 0

            def receive(chunk):
                nonlocal size
                if stopped.is_set():
                    raise ValueError('WEB_ABORTED: 已取消网页读取。')
                size += len(chunk)
                if size > 2_000_000:
                    raise ValueError('WEB_RESPONSE_TOO_LARGE: 网页超过 2 MB 读取上限。')
                chunks.append(chunk)
                return len(chunk)

            # CONNECT_TO pins the public connection destination through HTTP/SOCKS
            # proxies while the original URL controls Host, TLS SNI and certificate validation.
            # Each hop uses a new session: no cookies survive a redirect or request.
            targets = ffi.gc(lib.curl_slist_append(ffi.NULL, f'{host}:{port}:{address}:{port}'.encode()), lib.curl_slist_free_all)
            with Session(trust_env=False, curl_options={CurlOpt.CONNECT_TO: targets, CurlOpt.NOPROXY: b'', CurlOpt.CONNECTTIMEOUT_MS: 8000}) as client:
                response = client.get(current, proxy=proxy or '', verify=True, timeout=15, allow_redirects=False,
                                      headers={'User-Agent': 'NarrativeOS/0.1 web-fetch', 'Accept': 'text/html,text/plain,application/json'},
                                      content_callback=receive, discard_cookies=True)
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get('location')
                if not location:
                    raise ValueError('WEB_REDIRECT_BLOCKED: 跳转缺少目标地址。')
                current = urljoin(current, location)
                continue
            media = response.headers.get('content-type', '').lower()
            if not (media.startswith('text/') or any(kind in media for kind in ('application/json', 'application/xhtml+xml', 'application/xml'))):
                raise ValueError('WEB_UNSUPPORTED_CONTENT_TYPE: 当前只能读取文本网页，不能读取二进制文件。')
            content = b''.join(chunks).decode(response.encoding or 'utf-8', errors='replace')
            return {'url': current, 'statusCode': response.status_code, 'body': {'kind': 'html' if 'html' in media else 'text', 'content': content[:80000]}, 'truncated': len(content) > 80000}
        raise ValueError('WEB_REDIRECT_BLOCKED: 网页跳转次数过多。')
    finally:
        with _LOCK:
            _ACTIVE.pop(request_id, None)
