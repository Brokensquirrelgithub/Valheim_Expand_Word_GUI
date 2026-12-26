"""Local, loopback-only Worldsmith launcher and r2modman profile adapter."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import threading
import webbrowser
import zipfile
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs

BASE = Path(__file__).resolve().parent
DEFAULT = Path(os.environ.get('APPDATA', Path.home())) / 'r2modmanPlus-local/Valheim/profiles'
PREFS = Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'Worldsmith/profiles.txt'
YAML = re.compile(r'expand_(world|biomes|vegetation|locations|clutter|spawns|environments)[^\\/:*?"<>|\x00-\x1f]*\.yaml', re.I)
CFG = 'BepInEx/config'
BC = CFG + '/BetterContinents.cfg'
EW = CFG + '/expand_world_data.cfg'
DATA = CFG + '/expand_world/'
DRAFT = 'Worldsmith/project.worldsmith.zip'
MAX_BYTES = 384 * 1024**2
MAPS = ('heightmap.png', 'forestmap.png', 'biomemap.png', 'biomemap.txt')


def inside(root, relative):
    path = root / relative
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError('File is outside the selected profile.')
    return path


def read(path):
    if not path.is_file():
        return ''
    if path.stat().st_size > 32 * 1024**2:
        raise ValueError(f'{path.name} is too large.')
    return path.read_text(encoding='utf-8-sig', errors='replace')


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
            temp = Path(f.name)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp, path)
    finally:
        if temp:
            temp.unlink(missing_ok=True)


def settings(text):
    result = {}
    section = ''
    for line in text.splitlines():
        line = line.strip()
        if line.startswith('[') and line.endswith(']'):
            section = line[1:-1]
        elif '=' in line and not line.startswith(('#', ';')):
            k, v = line.split('=', 1)
            result.setdefault(section, {})[k.strip()] = v.strip().strip('"')
    return result


def merge(text, fields):
    """Edit only section/key pairs supplied by the editor. Preserve comments and unknown keys."""
    lines = text.splitlines()
    for section, updates in fields.items():
        header = '[' + section + ']'
        if header not in lines:
            lines.extend(['', header])
        start = lines.index(header) + 1
        end = next((i for i in range(start, len(lines)) if lines[i].startswith('[')), len(lines))
        for k, v in updates.items():
            existing = next((i for i in range(start, end) if lines[i].split('=', 1)[0].strip() == k), None)
            if existing is None:
                lines.insert(end, f'{k} = {v}')
                end += 1
            else:
                lines[existing] = f'{k} = {v}'
    return ('\n'.join(lines) + '\n').encode()


def plugin_files(profile):
    found = []
    for folder, dirs, files in os.walk(inside(profile, 'BepInEx/plugins')):
        for filename in files:
            if filename.lower().startswith(('bettercontinents.dll', 'expandworlddata.dll', 'expandworldspawns.dll')):
                found.append(Path(folder)/filename)
    return found


def mod_status(profile, mods, dlls, name, package):
    plugins = inside(profile, 'BepInEx/plugins')
    manifests = []
    for item in mods:
        if package not in item:
            continue
        match = re.search(r'(?m)^  name:\s*(.+)$', item)
        if match and match[1].strip().strip("'\"").lower().endswith('-' + package.lower()):
            manifests.append((match[1].strip().strip("'\""), bool(re.search(r'(?m)^  enabled:\s*false\s*$', item))))
    active, inactive = [], False
    # A disabled package may leave its manifest and .dll.old files in place.
    for dll in dlls:
        if not dll.name.lower().startswith(name.lower() + '.dll'):
            continue
        if not dll.is_file() or not dll.resolve().is_relative_to(profile):
            continue
        folder = dll.relative_to(plugins).parts[0]
        disabled = next((off for title, off in manifests if title.lower() == folder.lower()), False)
        if disabled or dll.name.lower() != name.lower() + '.dll':
            inactive = True
            continue
        version = ''
        try:
            version = str(json.loads(read(inside(profile, dll.parent / 'manifest.json')))['version_number'])
        except (ValueError, KeyError, TypeError):
            pass
        active.append(version)
    if len(active) == 1:
        return dict(state='installed', version=active[0])
    if active:
        return dict(state='multiple', version='')
    return dict(state='disabled' if inactive or any(off for _, off in manifests) else 'missing', version='')


def config_values(text, old):
    groups = settings(text)
    sections = ['00 Global', '01 Project', '02 Heightmap', '04 Biomemap', '06 Forest'] if old else [
        '00 Debug', '01 Global', '02 Heightmap', '03 Biomemap', '04 Forest']
    values = {}
    for section in sections:
        values.update(groups.get(section.replace(' ', ' BetterContinents.'), {}))
    return values


def map_paths(profile, values):
    # Only read known image names in the profile or explicitly configured PNGs in Downloads.
    folder = values.get('Directory', '')
    found = {}
    for name in MAPS:
        if name.endswith('.txt'):
            if 'biomemap.png' in found:
                file = found['biomemap.png'].with_suffix('.txt')
                if file.is_file() and file.resolve().is_relative_to(profile):
                    found[name] = file
            continue
        path = Path(folder) / name if folder else Path(values.get(name[:-4].capitalize() + ' File', ''))
        if not path.is_absolute() or str(path).startswith(('\\\\', '//')) or path.suffix.lower() != '.png':
            continue
        path = path.resolve()
        if not (path.is_relative_to(profile) or path.is_relative_to((Path.home()/'Downloads').resolve())):
            continue
        if path.is_file() and path.stat().st_size <= MAX_BYTES:
            with path.open('rb') as f:
                if f.read(8) == b'\x89PNG\r\n\x1a\n':
                    found[name] = path
    return found


def inspect(profile):
    mods = read(inside(profile, 'mods.yml')).split('\n- ')
    dlls = plugin_files(profile)
    bc = mod_status(profile, mods, dlls, 'BetterContinents', 'BetterContinents')
    ew = mod_status(profile, mods, dlls, 'ExpandWorldData', 'Expand_World_Data')
    spawns = mod_status(profile, mods, dlls, 'ExpandWorldSpawns', 'Expand_World_Spawns')
    cfg = read(inside(profile, BC))
    old = bool(re.match(r'^0\.7\.(?:[0-9]|[12]\d)$', bc['version'])) if bc['version'] else '[01 BetterContinents.Project]' in cfg and '[00 BetterContinents.Debug]' not in cfg
    values = config_values(cfg, old)
    maps = map_paths(profile, values)
    if values.get('Enabled', '').lower() == 'false' and bc['state'] == 'installed':
        bc['state'] = 'disabled'
    options = {k: v for section in settings(read(inside(profile, EW))).values()
               for k, v in section.items()}
    flags = {k: v for k, v in options.items() if k.lower().endswith(' data')}
    def enabled(name):
        return options.get(name, '').lower() in ('true', 'on', '1')
    files = sorted(inside(profile, DATA).glob('*.yaml'))
    files = [f for f in files if YAML.fullmatch(f.name) and f.resolve().is_relative_to(profile) and f.is_file()]
    draft = inside(profile, DRAFT)
    sig = hashlib.sha256(repr((bc, ew, old)).encode())
    if spawns['state'] != 'missing':
        sig.update(repr(spawns).encode())
    for f in [inside(profile, k) for k in (BC, EW, 'mods.yml')] + files + list(maps.values()) + dlls:
        if f.is_file():
            stat = f.stat()
            sig.update(str((str(f), stat.st_size, stat.st_mtime_ns)).encode())
    stamp = sig.hexdigest()
    revision = draft.stat().st_mtime_ns if draft.is_file() else 0
    return (dict(name=profile.name, bc=bc, ew=ew, spawns=spawns, old=old, flags=flags, count=len(files),
                 scaleLocations=enabled('Scale location altitude requirement'),
                 randomLocations=enabled('Random locations'),
                 height=maps['heightmap.png'].name if 'heightmap.png' in maps else '',
                 expected=values.get('Heightmap File', ''), draft=bool(revision),
                 revision=str(revision), stamp=stamp), files, maps, values)


def snapshot(profile, info):
    item, files, maps, values = info
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w') as z:
        z.writestr('profile.json', json.dumps(dict(profile=item, settings=values)))
        for f in files:
            z.write(f, 'yaml/' + f.name)
        for name, f in maps.items():
            z.write(f, name)
        # Only pair a live map with the source saved for its own apply operation.
        height = maps.get('heightmap.png')
        if height and height.parent.parent == inside(profile, 'Worldsmith') and re.fullmatch(r'maps-\d{8}-\d{6}-\d{6}', height.parent.name):
            folder = 'Worldsmith/sources/' + height.parent.name
            source = inside(profile, folder + '/heightmap.png')
            curve = inside(profile, folder + '/curve.json')
            if source.is_file() and curve.is_file() and source.stat().st_size <= MAX_BYTES and curve.stat().st_size <= 65536:
                z.write(source, 'source/heightmap.png')
                z.write(curve, 'source/curve.json')
    return data.getvalue()


def choose_folder(start):
    import tkinter as tk
    from tkinter.filedialog import askdirectory
    root = tk.Tk()
    root.withdraw()
    try:
        root.attributes('-topmost', True)
        return askdirectory(parent=root, title='Choose the Valheim profiles folder',
                            mustexist=True, initialdir=str(start if start.is_dir() else Path.home()))
    finally:
        root.destroy()


def contents(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if sum(i.file_size for i in z.infolist()) > MAX_BYTES or len(z.namelist()) != len(set(z.namelist())):
            raise ValueError('Invalid or oversized package.')
        return {name: z.read(name) for name in z.namelist()}


def apply_export(profile, item, data, mode):
    if mode not in ('yaml', 'rules', 'bake'):
        raise ValueError('Select a valid export mode.')
    if item['ew']['state'] != 'installed':
        raise ValueError('Enable one copy of Expand World Data before applying YAML.')
    if mode != 'yaml' and item['bc']['state'] != 'installed':
        raise ValueError('Enable one copy of Better Continents before applying maps.')
    entries = contents(data)
    changes = {}
    for path, raw in entries.items():
        if path.startswith(DATA) and YAML.fullmatch(path[len(DATA):]):
            existing = inside(profile, path)
            if existing.is_file() and read(existing) == raw.decode('utf-8-sig').replace('\r\n','\n'):
                continue
            changes[path] = raw
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    if mode != 'yaml':
        maps = 'Worldsmith/maps-' + stamp
        required = ['heightmap.png'] + (['biomemap.png', 'biomemap.txt'] if mode == 'bake' else [])
        if not all('maps/' + n in entries for n in required):
            raise ValueError('Required maps missing.')
        if 'source/heightmap.png' in entries:
            source = entries['source/heightmap.png']
            curve = entries.get('source/curve.json', b'')
            if not source.startswith(b'\x89PNG\r\n\x1a\n') or len(curve) > 65536 or not isinstance(json.loads(curve), dict):
                raise ValueError('Invalid original heightmap or curve.')
            folder = 'Worldsmith/sources/maps-' + stamp
            changes[folder + '/heightmap.png'] = source
            changes[folder + '/curve.json'] = curve
        for name in MAPS:
            raw = entries.get('maps/' + name)
            if raw is not None:
                if name.endswith('.png') and not raw.startswith(b'\x89PNG\r\n\x1a\n'):
                    raise ValueError('Invalid map.')
                changes[maps + '/' + name] = raw
        fields = settings(entries[BC].decode())
        folder_section = '01 BetterContinents.Project' if item['old'] else '00 BetterContinents.Debug'
        fields[folder_section]['Directory'] = str(inside(profile, maps))
        changes[BC] = merge(read(inside(profile, BC)), fields)
        ew = read(inside(profile, EW))
        for section, keys in settings(ew).items():
            if 'World data' in keys:
                changes[EW] = merge(ew, {section: {'World data': 'true' if mode == 'rules' else 'false'}})
                break
    changes = {k: v for k,v in changes.items() if not inside(profile,k).is_file() or inside(profile,k).read_bytes()!=v}
    if not changes:
        return dict(count=0, backup='')
    backup = 'Worldsmith/backups/' + stamp + '.zip'
    saved = {}
    stream = io.BytesIO()
    with zipfile.ZipFile(stream,'w',zipfile.ZIP_DEFLATED) as z:
        for name in changes:
            path = inside(profile, name)
            if path.is_file():
                saved[name] = path.read_bytes()
                z.writestr(name, saved[name])
        z.writestr('created-files.txt', '\n'.join(k for k in changes if k not in saved))
    if inspect(profile)[0]['stamp'] != item['stamp']:
        raise ValueError('Profile changed during export. Reload it first.')
    atomic(inside(profile, backup), stream.getvalue())
    written = []
    try:
        for name, value in changes.items():
            atomic(inside(profile, name), value)
            written.append(name)
    except OSError:
        for name in reversed(written):
            path = inside(profile, name)
            if name in saved:
                atomic(path, saved[name])
            else:
                path.unlink(missing_ok=True)
        raise
    return dict(count=len(changes), backup=backup)

class Library:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.lock = threading.Lock()

    def directories(self):
        if not self.root.is_dir():
            return {}
        return {d.name:d for d in sorted(self.root.iterdir(), key=lambda x:x.name.lower())
                if d.is_dir() and d.resolve().parent == self.root and
                ((d/'mods.yml').is_file() or (d/'BepInEx').is_dir() or (d/DRAFT).is_file())}

    def list(self):
        items = []
        for d in self.directories().values():
            try:
                items.append(inspect(d)[0])
            except (OSError, ValueError) as error:
                items.append(dict(name=d.name, error=str(error)))
        return dict(root=str(self.root), exists=self.root.is_dir(), profiles=items)

    def handle(self, route, query, data):
        with self.lock:
            if route == '/profiles':
                return self.list()
            if route == '/browse':
                try:
                    return dict(path=choose_folder(self.root))
                except Exception as error:
                    raise ValueError('Folder picker unavailable. Paste the folder path instead.') from error
            if route == '/root':
                path = Path(os.path.expandvars(data.decode().strip().strip('"'))).expanduser()
                if not path.is_absolute() or not path.is_dir():
                    raise ValueError('Enter the full path of a local profiles folder.')
                if path.name.lower() != 'profiles' and not Library(path).directories():
                    raise ValueError('Choose the folder containing r2modman profiles.')
                atomic(PREFS, str(path.resolve()).encode())
                self.root = path.resolve()
                return self.list()
            profile = self.directories().get(query.get('profile'))
            if not profile:
                raise ValueError('Profile unavailable. Refresh the profile list.')
            info = inspect(profile)
            item = info[0]
            if route == '/open':
                return snapshot(profile, info)
            draft = inside(profile, DRAFT)
            if route == '/draft':
                return draft.read_bytes()
            if query.get('revision') != item['revision']:
                raise ValueError('The draft was saved elsewhere. Reopen it or download a copy.')
            if route == '/save':
                if 'worldsmith.json' not in contents(data):
                    raise ValueError('Invalid project archive.')
                if draft.is_file():
                    atomic(inside(profile,'Worldsmith/previous.worldsmith.zip'),draft.read_bytes())
                atomic(draft, data)
                return dict(revision=str(draft.stat().st_mtime_ns))
            if route == '/apply':
                if query.get('stamp') != item['stamp']:
                    raise ValueError('Mod files changed outside Worldsmith. Reload the profile before applying.')
                result = apply_export(profile, item, data, query.get('mode'))
                return dict(**result, profile=inspect(profile)[0])
            raise ValueError('Invalid operation.')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_data(self, payload, mime='application/json', code=200):
        if not isinstance(payload, bytes):
            payload = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.headers.get('Host') != self.server.host:
            return self.send_error(404)
        if self.path == '/self-test.xml' and self.server.test_feed:
            return self.send_data(self.server.test_feed, 'application/xml')
        if self.path != '/':
            return self.send_error(404)
        page = self.server.page
        tag = f'<meta name="worldsmith-local" content="{self.server.token}">'.encode()
        if self.server.updates:
            tag += b'<meta name="worldsmith-updates" content="WinSparkle">'
        self.send_data(page.replace(b'<head>', b'<head>'+tag, 1), 'text/html; charset=utf-8')

    def do_POST(self):
        if (self.headers.get('Host') != self.server.host or self.headers.get('Origin') != 'http://' + self.server.host
                or self.headers.get('X-Worldsmith') != self.server.token):
            return self.send_error(403)
        url = urlsplit(self.path)
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 <= size <= MAX_BYTES:
                raise ValueError('Request exceeds size limit.')
            query = {k:v[0] for k,v in parse_qs(url.query).items()}
            if url.path == '/updates' and self.server.updates:
                if size:
                    raise ValueError('Unexpected update request body.')
                result = self.server.updates.request(query.get('action', 'status'))
            else:
                result = self.server.library.handle(url.path, query, self.rfile.read(size))
            self.send_data(result, 'application/zip' if isinstance(result,bytes) else 'application/json')
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            # The window can close while a profile scan is returning.
            return
        except (OSError, ValueError, zipfile.BadZipFile, KeyError) as error:
            self.send_data(dict(error=str(error)), code=400)


def make_server(root, page=None):
    library = Library(root or read(PREFS).strip() or DEFAULT)
    if page is None:
        page = (BASE/'index.html').read_bytes()
        page = page.replace(b'<link rel="stylesheet" href="studio/style.css">',
                            b'<style>'+(BASE/'studio/style.css').read_bytes()+b'</style>')
        page = page.replace(b'<script src="studio.bundle.js"></script>',
                            b'<script>'+(BASE/'studio.bundle.js').read_bytes()+b'</script>')
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    server.library = library
    server.updates = server.test_feed = None
    server.page = page
    server.host = f'127.0.0.1:{server.server_port}'
    server.token = secrets.token_urlsafe(32)
    return server


def serve():
    parser = argparse.ArgumentParser()
    parser.add_argument('--profiles', type=Path)
    parser.add_argument('--headless', action='store_true')
    args = parser.parse_args()
    with make_server(args.profiles) as server:
        url = 'http://' + server.host + '/'
        print(url, flush=True)
        if not args.headless:
            webbrowser.open(url)
        print('Worldsmith is running locally. Close this window to stop it.', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    serve()
