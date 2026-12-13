# -*- mode: python ; coding: utf-8 -*-

import os
from PyInstaller.building.datastruct import Tree

pdfjs_tree = Tree('rechopedia\\vendor\\pdfjs', prefix='rechopedia\\vendor\\pdfjs', excludes=['*.map', 'compressed.tracemonkey-pldi-09.pdf'])
ocr_tree = Tree('rechopedia\\vendor\\ocr', prefix='rechopedia\\vendor\\ocr', excludes=['*.map'])
vendor_datas = [(source, os.path.dirname(target)) for target, source, _ in pdfjs_tree + ocr_tree]


a = Analysis(
    ['rython.py'],
    pathex=[],
    binaries=[],
    datas=[('rechopedia\\adapter.js', 'rechopedia'), ('rechopedia\\app.js', 'rechopedia'), ('rechopedia\\features.js', 'rechopedia'), ('rechopedia\\studio.js', 'rechopedia'), ('rechopedia\\app.css', 'rechopedia'), ('rechopedia\\features.css', 'rechopedia'), ('rechopedia\\logo.svg', 'rechopedia'), ('rechopedia\\app.ico', 'rechopedia'), ('LICENSE', '.'), ('docs\\THIRD_PARTY_NOTICES.md', 'docs')] + vendor_datas,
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
    name='Rechopedia-1.1.1-Windows-11',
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
