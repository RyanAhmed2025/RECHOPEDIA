# -*- mode: python ; coding: utf-8 -*-

import os
from pathlib import Path
from PyInstaller.building.datastruct import Tree

webview2_offline = Path('build-human-test-data/MicrosoftEdgeWebView2RuntimeInstallerX64.exe')
if not webview2_offline.is_file():
    raise FileNotFoundError('Run build-windows10-lowram.ps1 first to download the Microsoft WebView2 offline installer.')
legacy_app_js = Path('build/Rechopedia-Windows10/app-win10.js')
legacy_app_js.parent.mkdir(parents=True, exist_ok=True)
app_js = Path('rechopedia/app.js').read_text(encoding='utf-8')
app_js = app_js.replace("const RELEASE_VERSION = document.documentElement.dataset.rchVersion || '1.1.1';", "const RELEASE_VERSION = document.documentElement.dataset.rchVersion || '1.0.1';")
legacy_app_js.write_text(app_js, encoding='utf-8')

pdfjs_tree = Tree('rechopedia\\vendor\\pdfjs', prefix='rechopedia\\vendor\\pdfjs', excludes=['*.map', 'compressed.tracemonkey-pldi-09.pdf'])
ocr_tree = Tree('rechopedia\\vendor\\ocr', prefix='rechopedia\\vendor\\ocr', excludes=['*.map'])
vendor_datas = [(source, os.path.dirname(target)) for target, source, _ in pdfjs_tree + ocr_tree]


a = Analysis(
    ['rython.py'],
    pathex=[],
    binaries=[],
    datas=[('rechopedia\\adapter.js', 'rechopedia'), (str(legacy_app_js), 'rechopedia'), ('rechopedia\\features.js', 'rechopedia'), ('rechopedia\\studio.js', 'rechopedia'), ('rechopedia\\app.css', 'rechopedia'), ('rechopedia\\features.css', 'rechopedia'), ('rechopedia\\logo.svg', 'rechopedia'), ('rechopedia\\app.ico', 'rechopedia'), ('LICENSE', '.'), ('docs\\THIRD_PARTY_NOTICES.md', 'docs'), (str(webview2_offline), '.')] + vendor_datas + [(str(Path('build-human-test-data/win10-lowram.flag')), '.')],
    hiddenimports=['watchdog.observers.read_directory_changes'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    # pypdf treats Pillow as optional. Rechopedia's PDF path extracts text only;
    # leaving these optional image stacks out keeps the portable .exe lean.
    excludes=['PIL', 'numpy'],
    noarchive=False,
    optimize=1,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='Rechopedia-1.0.1-Windows-10-LowRAM',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['rechopedia\\app.ico'],
)

