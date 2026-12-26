"""Windows update checks. User projects and profile data never enter the feed."""
import ctypes
from pathlib import Path
import threading
import time
from xml.etree import ElementTree as ET


VERSION = '0.1.0'
REPOSITORY = 'Brokensquirrelgithub/Valheim_Expand_Word_GUI'
RELEASES = 'https://github.com/' + REPOSITORY + '/releases'
FEED = RELEASES + '/latest/download/appcast.xml'
REGISTRY = r'Software\Worldsmith\WinSparkle'
INTERVAL = 24 * 60 * 60
NAMESPACE = 'http://www.andymatuschak.org/xml-namespaces/sparkle'


def appcast():
    """Informational feed. The download button opens the matching release."""
    ET.register_namespace('sparkle', NAMESPACE)
    rss = ET.Element('rss', version='2.0')
    channel = ET.SubElement(rss, 'channel')
    ET.SubElement(channel, 'title').text = 'Worldsmith for Windows'
    item = ET.SubElement(channel, 'item')
    ET.SubElement(item, 'title').text = 'Worldsmith ' + VERSION
    ET.SubElement(item, '{%s}version' % NAMESPACE).text = VERSION
    ET.SubElement(item, 'link').text = RELEASES + '/tag/v' + VERSION
    ET.SubElement(item, 'description').text = (
        'Open GitHub Releases to download Worldsmith.exe. Save your project and close '
        'Worldsmith before replacing the portable app. Your profiles stay on this computer.')
    ET.indent(rss)
    return ET.tostring(rss, encoding='utf-8', xml_declaration=True)


RejectInstaller = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_wchar_p)


@RejectInstaller
def reject_installer(_path):
    # Also refuse to execute a payload if a future feed mistakenly adds an enclosure.
    return -1


def load_library(path):
    dll = ctypes.CDLL(str(Path(path).resolve(strict=True)))
    integer, wide, narrow = ctypes.c_int, ctypes.c_wchar_p, ctypes.c_char_p
    for name, result, args in [
        ('set_app_details', None, [wide, wide, wide]),
        ('set_appcast_url', None, [narrow]),
        ('set_registry_path', None, [narrow]),
        ('set_user_run_installer_callback', None, [RejectInstaller]),
        ('set_update_check_interval', None, [integer]),
        ('get_automatic_check_for_updates', integer, []),
        ('set_automatic_check_for_updates', None, [integer]),
        ('get_last_check_time', ctypes.c_int64, []),
        ('init', None, []),
        ('check_update_with_ui', None, []),
        ('cleanup', None, []),
    ]:
        function = getattr(dll, 'win_sparkle_' + name)
        function.restype = result
        function.argtypes = args
    return dll


class Updates:
    def __init__(self, dll, feed=FEED, registry=REGISTRY):
        self.dll = dll
        self.feed = feed
        self.registry = registry
        self.lock = threading.Lock()
        self.running = False
        self.last_manual = None

    def start(self):
        import winreg
        api = self.dll
        api.win_sparkle_set_app_details('Worldsmith', 'Worldsmith', VERSION)
        api.win_sparkle_set_registry_path(self.registry.encode('ascii'))
        api.win_sparkle_set_appcast_url(self.feed.encode('ascii'))
        api.win_sparkle_set_user_run_installer_callback(reject_installer)
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.registry) as k:
                winreg.QueryValueEx(k, 'CheckForUpdates')
        except FileNotFoundError:
            api.win_sparkle_set_automatic_check_for_updates(1)
        api.win_sparkle_set_update_check_interval(INTERVAL)
        api.win_sparkle_init()
        self.running = True

    def request(self, action):
        with self.lock:
            if not self.running:
                raise ValueError('WinSparkle is unavailable.')
            api = self.dll
            if action == 'check':
                now = time.monotonic()
                if self.last_manual is None or now - self.last_manual >= 3:
                    api.win_sparkle_check_update_with_ui()
                    self.last_manual = now
            elif action in ('on', 'off'):
                api.win_sparkle_set_automatic_check_for_updates(int(action == 'on'))
            elif action != 'status':
                raise ValueError('Unknown update action.')
            return dict(version=VERSION, automatic=bool(api.win_sparkle_get_automatic_check_for_updates()),
                        lastCheck=api.win_sparkle_get_last_check_time())

    def close(self):
        with self.lock:
            if self.running:
                self.running = False
                self.dll.win_sparkle_cleanup()
