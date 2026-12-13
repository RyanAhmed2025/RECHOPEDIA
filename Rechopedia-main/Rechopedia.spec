# -*- mode: python ; coding: utf-8 -*-


a = Analysis(
    ['rython.py'],
    pathex=[],
    binaries=[],
    datas=[('rechopedia\\adapter.js', 'rechopedia'), ('rechopedia\\app.js', 'rechopedia'), ('rechopedia\\features.js', 'rechopedia'), ('rechopedia\\studio.js', 'rechopedia'), ('rechopedia\\app.css', 'rechopedia'), ('rechopedia\\features.css', 'rechopedia'), ('rechopedia\\logo.svg', 'rechopedia'), ('rechopedia\\app.ico', 'rechopedia')],
    hiddenimports=['watchdog.observers.read_directory_changes'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='Rechopedia',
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
