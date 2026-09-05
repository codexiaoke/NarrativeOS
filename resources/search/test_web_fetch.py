# SPDX-License-Identifier: AGPL-3.0-or-later
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import unittest
from unittest.mock import patch, MagicMock
import web_fetch


def public_dns(*_args, **_kwargs):
    return [(2, 1, 6, '', ('93.184.216.34', 443))]


class FetchTests(unittest.TestCase):
    def test_private_and_credential_addresses_are_rejected(self):
        for raw in ['file:///etc/passwd', 'http://127.0.0.1', 'http://[::1]', 'http://169.254.169.254', 'http://user:password@example.com', 'http://example.com:8080']:
            with self.subTest(url=raw), self.assertRaises(ValueError):
                web_fetch.public_target(raw)
        with patch.object(web_fetch.socket, 'getaddrinfo', return_value=public_dns() + [(2, 1, 6, '', ('10.0.0.1', 443))]):
            with self.assertRaises(ValueError):
                web_fetch.public_target('https://example.com')

    @patch.object(web_fetch.socket, 'getaddrinfo', side_effect=public_dns)
    def test_proxy_keeps_original_tls_hostname_and_bounded_callback(self, _dns):
        response = MagicMock(status_code=200, headers={'content-type': 'text/html'}, encoding='utf-8')
        with patch.object(web_fetch, 'Session') as session:
            def get(url, **kwargs):
                self.assertEqual(url, 'https://example.com/page')
                self.assertEqual(kwargs['proxy'], 'http://localhost:7897')
                self.assertTrue(kwargs['verify'])
                self.assertFalse(kwargs['allow_redirects'])
                self.assertTrue(kwargs['discard_cookies'])
                kwargs['content_callback']('中文网页'.encode())
                return response
            session.return_value.__enter__.return_value.get.side_effect = get
            result = web_fetch.fetch_page('https://example.com/page', 'http://localhost:7897', 'one')
            self.assertEqual(result['body']['content'], '中文网页')
            self.assertFalse(session.call_args.kwargs['trust_env'])
            self.assertIn(web_fetch.CurlOpt.CONNECT_TO, session.call_args.kwargs['curl_options'])
            self.assertEqual(web_fetch._ACTIVE, {})

    @patch.object(web_fetch.socket, 'getaddrinfo', side_effect=public_dns)
    def test_size_cancellation_and_cross_origin_redirect(self, _dns):
        with patch.object(web_fetch, 'Session') as session:
            client = session.return_value.__enter__.return_value
            def huge(_url, **kwargs):
                kwargs['content_callback'](b'x' * 2_000_001)
            client.get.side_effect = huge
            with self.assertRaisesRegex(ValueError, 'WEB_RESPONSE_TOO_LARGE'):
                web_fetch.fetch_page('https://example.com', '', 'huge')
            def cancelled(_url, **kwargs):
                web_fetch.cancel('stop')
                kwargs['content_callback'](b'data')
            client.get.side_effect = cancelled
            with self.assertRaisesRegex(ValueError, 'WEB_ABORTED'):
                web_fetch.fetch_page('https://example.com', '', 'stop')
            client.get.side_effect = None
            client.get.return_value = MagicMock(status_code=302, headers={'location': 'https://other.example/path'})
            with self.assertRaisesRegex(ValueError, 'WEB_REDIRECT_BLOCKED'):
                web_fetch.fetch_page('https://example.com', '', 'redirect')
            self.assertEqual(web_fetch._ACTIVE, {})


if __name__ == '__main__':
    unittest.main()
