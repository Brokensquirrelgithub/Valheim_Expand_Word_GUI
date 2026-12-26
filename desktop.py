"""One-file Windows edition. The local server lives only as long as the window."""
import argparse
import ctypes
from pathlib import Path
import sys
import tempfile
import threading
import time
import traceback
import uuid

from updates import Updates, VERSION, appcast, load_library
from worldsmith import BASE, make_server


def smoke_test(window, result):
    try:
        if not window.events.loaded.wait(35):
            raise RuntimeError('WebView2 did not finish loading.')
        window.evaluate_js("document.getElementById('help').click()")
        for _ in range(150):
            if window.evaluate_js("!!document.querySelector('#checkUpdates:enabled') && !!document.querySelector('#autoUpdates:checked') && !!document.querySelector('#lastUpdateCheck[data-checked]')"):
                break
            time.sleep(.1)
        else:
            raise RuntimeError('WinSparkle did not read the local test feed.')
        window.evaluate_js("document.getElementById('modal').close()")
        window.evaluate_js("document.querySelector('#profiles').click()")
        for _ in range(100):
            if window.evaluate_js("!!document.querySelector('#root')?.value"):
                break
            time.sleep(.1)
        else:
            raise RuntimeError('Profile scan failed.')
        window.evaluate_js("""
            document.getElementById('modal').close();
            document.querySelector('[data-tab=biomes]').click();
            document.getElementById('newBiome').click();
        """)
        if not window.evaluate_js("""Boolean(document.getElementById('bioId') &&
                document.getElementById('view').width &&
                document.getElementById('name').textContent === 'South Asia')"""):
            raise RuntimeError('The built-in map or biome editor failed to load.')
        window.evaluate_js("""
            document.getElementById('modal').close();
            document.querySelector('[data-tab=terrain]').click();
            document.getElementById('editCurve').click();
            const preset = document.getElementById('curvePreset');
            preset.selectedIndex = 1;
            preset.dispatchEvent(new Event('change'));
        """)
        if not window.evaluate_js("document.getElementById('curveOutput').value === '12' && !document.getElementById('curveBefore').disabled"):
            raise RuntimeError('Height curve did not load.')
        window.evaluate_js("""
            document.getElementById('curveReset').click();
            document.querySelector('[data-tab=sites]').click();
        """)
        for _ in range(150):
            if window.evaluate_js("!!document.querySelector('#siteExport:enabled') && document.querySelectorAll('.siteRow').length === 8"):
                break
            time.sleep(.1)
        else:
            raise RuntimeError('Location simulation did not finish.')
        if not window.evaluate_js("document.getElementById('siteOverlay').hidden && !document.getElementById('pinChoice')"):
            raise RuntimeError('Location spoilers are visible by default.')
        window.evaluate_js("""
            document.querySelector('[data-tab=spawns]').click();
            document.getElementById('spNew').click();
            document.querySelector('#dialog .primary').click();
        """)
        for _ in range(150):
            if window.evaluate_js("document.querySelector('#spStatus')?.textContent.includes('Gold')"):
                break
            time.sleep(.1)
        else:
            raise RuntimeError('Spawn habitat preview did not finish.')
        result.append('OK')
    except Exception:
        result.append(traceback.format_exc())
    finally:
        window.destroy()


def run(args):
    import webview

    webview.settings['ALLOW_DOWNLOADS'] = True
    page = (BASE / 'Worldsmith.html' if getattr(sys, 'frozen', False)
            else BASE / 'dist' / 'Worldsmith.html').read_bytes()
    result = []
    with tempfile.TemporaryDirectory() as scratch, make_server(
            Path(scratch) if args.self_test else args.profiles, page) as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        test_key = None
        try:
            dll = BASE / 'WinSparkle.dll'
            if not getattr(sys, 'frozen', False):
                dll = BASE / 'build/desktop/WinSparkle.dll'
            try:
                library = load_library(dll)
                if args.self_test:
                    test_key = 'Software\\WorldsmithTest-' + uuid.uuid4().hex
                    server.test_feed = appcast()
                    server.updates = Updates(library, 'http://' + server.host + '/self-test.xml', test_key)
                else:
                    server.updates = Updates(library)
                server.updates.start()
            except (OSError, AttributeError):
                if args.self_test:
                    raise
                # Keep projects accessible even if the OS cannot load the updater.
                server.updates = None
            window = webview.create_window(
                'Worldsmith ' + VERSION, 'http://' + server.host + '/', width=1360, height=860,
                min_size=(850, 570), maximized=not args.self_test, hidden=args.self_test,
                background_color='#13191e', text_select=True, confirm_close=not args.self_test,
                localization={'global.quitConfirmation': 'Close Worldsmith? Unsaved edits will be lost.'})
            if args.self_test:
                webview.start(smoke_test, (window, result), gui='edgechromium')
                if result != ['OK']:
                    raise RuntimeError(result[0] if result else 'Window closed during startup.')
            else:
                webview.start(gui='edgechromium')
        finally:
            server.shutdown()
            worker.join()
            if server.updates:
                server.updates.close()
            if test_key:
                import winreg
                try:
                    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, test_key)
                except FileNotFoundError:
                    pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--profiles', type=Path)
    parser.add_argument('--self-test', action='store_true')
    args = parser.parse_args()
    try:
        run(args)
    except Exception:
        error = traceback.format_exc()
        if args.self_test:
            if sys.stderr:
                print(error, file=sys.stderr)
            else:
                with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', delete=False,
                                                 prefix='Worldsmith-test-', suffix='.log') as log:
                    log.write(error)
        else:
            ctypes.windll.user32.MessageBoxW(
                None, 'Worldsmith could not start. Check that Microsoft Edge WebView2 is installed.\n\n'
                + error.splitlines()[-1], 'Worldsmith', 0x10)
        sys.exit(1)
