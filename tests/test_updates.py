import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import Mock, patch
from xml.etree import ElementTree as ET

from updates import FEED, NAMESPACE, RELEASES, VERSION, Updates, appcast, reject_installer
from worldsmith import make_server


class UpdateTests(unittest.TestCase):
    def test_feed_links_to_specific_public_release(self):
        self.assertRegex(VERSION, r'^\d+\.\d+\.\d+$')
        self.assertEqual(FEED, RELEASES + '/latest/download/appcast.xml')
        root = ET.fromstring(appcast())
        item = root.find('channel/item')
        self.assertEqual(item.findtext('{%s}version' % NAMESPACE), VERSION)
        self.assertEqual(item.findtext('link'), RELEASES + '/tag/v' + VERSION)
        self.assertIsNone(root.find('.//enclosure'))
        self.assertEqual(reject_installer('untrusted.exe'), -1)

    def test_preferences_and_manual_check(self):
        dll = Mock()
        dll.win_sparkle_get_automatic_check_for_updates.return_value = 0
        dll.win_sparkle_get_last_check_time.return_value = 0
        service = Updates(dll)
        reg = Mock()
        reg.OpenKey.return_value = unittest.mock.MagicMock()
        with patch.dict('sys.modules', winreg=reg):
            service.start()
        dll.win_sparkle_set_automatic_check_for_updates.assert_not_called()
        dll.win_sparkle_set_appcast_url.assert_called_once_with(FEED.encode())
        self.assertFalse(service.request('status')['automatic'])
        service.request('on')
        dll.win_sparkle_set_automatic_check_for_updates.assert_called_once_with(1)
        service.request('off')
        dll.win_sparkle_set_automatic_check_for_updates.assert_called_with(0)
        service.request('check')
        service.request('check')
        dll.win_sparkle_check_update_with_ui.assert_called_once()
        with self.assertRaises(ValueError):
            service.request('https://example.org')
        service.close()
        service.close()
        dll.win_sparkle_cleanup.assert_called_once()

    def test_first_launch_enables_daily_check(self):
        dll, reg = Mock(), Mock()
        reg.OpenKey.side_effect = FileNotFoundError
        with patch.dict('sys.modules', winreg=reg):
            Updates(dll).start()
        dll.win_sparkle_set_automatic_check_for_updates.assert_called_once_with(1)
        dll.win_sparkle_set_update_check_interval.assert_called_once_with(86400)

    def test_local_endpoint_rejects_untrusted_requests(self):
        with make_server(None, b'<head>') as server:
            server.updates = Mock()
            server.updates.request.return_value = {'version': VERSION}
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                origin = 'http://' + server.host
                url = origin + '/updates?action=check'
                for ref, token, body, status in [(origin, 'other', b'', 403),
                                                  ('https://example.org', server.token, b'', 403),
                                                  (origin, server.token, b'unexpected', 400),
                                                  (origin, server.token, b'', 200)]:
                    req = urllib.request.Request(url, data=body, headers={
                        'Origin': ref, 'X-Worldsmith': token})
                    try:
                        with urllib.request.urlopen(req, timeout=3) as result:
                            self.assertEqual(result.status, status)
                    except urllib.error.HTTPError as err:
                        self.assertEqual(err.code, status)
                        err.close()
                server.updates.request.assert_called_once_with('check')
            finally:
                server.shutdown()
                thread.join()
