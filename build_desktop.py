"""Build the Windows desktop app using a dedicated Python environment."""
from html import escape
from importlib.metadata import distribution
from pathlib import Path
import subprocess
import sys
import argparse


ROOT = Path(__file__).resolve().parent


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
    extra = escape('\n\n'.join(licenses())) + '\n\n'
    (resources / 'Worldsmith.html').write_text(html.replace(tag, tag + extra, 1), encoding='utf-8')
    subprocess.run([
        sys.executable, '-m', 'PyInstaller', '--noconfirm', '--onefile', '--windowed',
        '--name', name, '--icon', str(ROOT / 'studio/Worldsmith.ico'), '--noupx',
        '--workpath', 'build/desktop/work', '--specpath', 'build/desktop',
        '--add-data', str(resources / 'Worldsmith.html') + ';.',
        '--hidden-import', 'webview.platforms.winforms', '--hidden-import', 'webview.platforms.edgechromium',
        '--collect-all', 'pythonnet', '--collect-all', 'clr_loader', 'desktop.py'
    ], cwd=ROOT, check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--name', choices=['Worldsmith','Worldsmith-Sites','Worldsmith-Curves','Worldsmith-Spawns'], default='Worldsmith')
    build(parser.parse_args().name)
