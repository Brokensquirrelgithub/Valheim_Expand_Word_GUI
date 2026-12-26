"""Build the Windows desktop app using a dedicated Python environment."""
from html import escape
from importlib.metadata import distribution
from pathlib import Path
import hashlib
import subprocess
import sys
import argparse
import zipfile
from urllib.request import urlopen

from updates import VERSION, appcast


ROOT = Path(__file__).resolve().parent
SPARKLE_VERSION = '0.9.4'
SPARKLE_HASH = '6037df37fc263bd1650a1c4949681a9d40ffe991d01f35892a406cb5d103c976'


def prepare_updater(resources):
    name = f'WinSparkle-{SPARKLE_VERSION}'
    archive = ROOT / 'build' / (name + '.zip')
    if not archive.is_file():
        url = f'https://github.com/vslavik/winsparkle/releases/download/v{SPARKLE_VERSION}/{name}.zip'
        with urlopen(url, timeout=90) as response:
            payload = response.read()
        if hashlib.sha256(payload).hexdigest() != SPARKLE_HASH:
            raise ValueError('WinSparkle download failed verification')
        archive.write_bytes(payload)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SPARKLE_HASH:
        raise ValueError(f'WinSparkle checksum mismatch in {archive}')
    with zipfile.ZipFile(archive) as z:
        (resources / 'WinSparkle.dll').write_bytes(z.read(name + '/x64/Release/WinSparkle.dll'))
        return 'WinSparkle ' + SPARKLE_VERSION + '\n' + '\n'.join(
            z.read(name + '/' + f).decode('utf-8') for f in ('COPYING', 'COPYING.expat'))


def version_info(name):
    parts = tuple(map(int, VERSION.split('.'))) + (0,)
    return f"""VSVersionInfo(ffi=FixedFileInfo(filevers={parts}, prodvers={parts},
    mask=0x3f, flags=0, OS=0x40004, fileType=1, subtype=0, date=(0,0)),
    kids=[StringFileInfo([StringTable('040904B0', [
        StringStruct('ProductName','Worldsmith'),
        StringStruct('FileDescription','Worldsmith for Valheim'),
        StringStruct('OriginalFilename','{name}.exe'),
        StringStruct('ProductVersion','{VERSION}'),
        StringStruct('FileVersion','{VERSION}')])]),
        VarFileInfo([VarStruct('Translation',[1033,1200])])])"""


def licenses():
    yield (ROOT / 'LICENSE').read_text(encoding='utf-8')
    yield (Path(sys.base_prefix) / 'LICENSE.txt').read_text(encoding='utf-8')
    for package in ['pywebview', 'pythonnet', 'clr-loader', 'cffi', 'pycparser',
                    'typing-extensions', 'proxy-tools', 'bottle']:
        dist = distribution(package)
        yield f'{package} {dist.version}'
        if package == 'proxy-tools':
            yield 'MIT License · Jonathan Tushman · https://github.com/jtushman/proxy_tools'
        for item in dist.files or ():
            if item.name.lower() in ('license', 'license.txt', 'license.md'):
                yield item.read_text(encoding='utf-8')


def build(name='Worldsmith'):
    subprocess.run(['npm.cmd', 'run', 'build'], cwd=ROOT, check=True)
    resources = ROOT / 'build' / 'desktop'
    resources.mkdir(parents=True, exist_ok=True)
    html = (ROOT / 'dist' / 'Worldsmith.html').read_text(encoding='utf-8')
    tag = '<template id="notices">'
    if tag not in html:
        raise ValueError('Missing license template')
    updater_license = prepare_updater(resources)
    (resources / 'version.txt').write_text(version_info(name), encoding='utf-8')
    extra = escape('\n\n'.join([updater_license, *licenses()])) + '\n\n'
    (resources / 'Worldsmith.html').write_text(html.replace(tag, tag + extra, 1), encoding='utf-8')
    dist = ROOT / 'dist'
    if name == 'Worldsmith':
        dist = dist / ('v' + VERSION)
    subprocess.run([
        sys.executable, '-m', 'PyInstaller', '--noconfirm', '--onefile', '--windowed',
        '--name', name, '--icon', str(ROOT / 'studio/Worldsmith.ico'), '--noupx',
        '--workpath', 'build/desktop/work', '--specpath', 'build/desktop',
        '--distpath', str(dist),
        '--version-file', str(resources / 'version.txt'),
        '--add-data', str(resources / 'Worldsmith.html') + ';.',
        '--add-binary', str(resources / 'WinSparkle.dll') + ';.',
        '--hidden-import', 'webview.platforms.winforms', '--hidden-import', 'webview.platforms.edgechromium',
        '--collect-all', 'pythonnet', '--collect-all', 'clr_loader', 'desktop.py'
    ], cwd=ROOT, check=True)
    if name == 'Worldsmith':
        (dist / 'appcast.xml').write_bytes(appcast())
        files = ('Worldsmith.exe', 'appcast.xml')
        checksums = ''.join(hashlib.sha256((dist / f).read_bytes()).hexdigest() + '  ' + f + '\n' for f in files)
        (dist / 'SHA256SUMS.txt').write_text(checksums, encoding='ascii')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--name', choices=['Worldsmith','Worldsmith-Sites','Worldsmith-Curves','Worldsmith-Spawns'], default='Worldsmith')
    build(parser.parse_args().name)
