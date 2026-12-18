#!/usr/bin/env python3
"""Build every plug-in: manifest, panel HTML, shared files, icons and a .ccx package.

Usage:  python3 tools/build.py
Each folder in plugins/ only needs a hand-written main.js; everything else is
generated from the PLUGINS table below. The .ccx files land in ../assets/plugins/, which the site serves.
"""
import json
import os
import shutil
import struct
import sys
import zipfile
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLUGINS_DIR = os.path.join(ROOT, "plugins")
SHARED = os.path.join(ROOT, "_shared")
DIST = os.path.join(ROOT, "..", "assets", "plugins")
VERSION = "1.0.0"
MIN_INDESIGN = "18.5.0"  # InDesign 2023 (18.5) and later, macOS and Windows

# folder, id suffix, panel name, category, icon colour, needs file access
PLUGINS = [
    ("01-layoutflow", "layoutflow", "LayoutFlow", "Layout", (0x2D, 0x7F, 0xF9), False),
    ("02-gridforge", "gridforge", "GridForge", "Layout", (0x7B, 0x61, 0xFF), False),
    ("03-printmarks-pro", "printmarks", "PrintMarks Pro", "Print", (0xE0, 0x3E, 0x52), False),
    ("04-preflight-inspector", "preflight", "Preflight Inspector", "Print", (0xF5, 0x9E, 0x0B), True),
    ("05-pdf-print-exporter", "pdfexport", "PDF Print Exporter", "Print", (0xD9, 0x2D, 0x20), True),
    ("06-step-repeat-imposer", "steprepeat", "Step & Repeat Imposer", "Print", (0x0E, 0xA5, 0x8E), False),
    ("07-ink-manager", "inkmanager", "Ink Manager", "Print", (0x00, 0xAE, 0xEF), False),
    ("08-bleed-extender", "bleedextender", "Bleed Extender", "Print", (0xEC, 0x00, 0x8C), False),
    ("09-print-setup-studio", "printsetup", "Print Setup Studio", "Print", (0x47, 0x55, 0x69), False),
    ("10-typescale-studio", "typescale", "TypeScale Studio", "Typography", (0x10, 0xB9, 0x81), False),
    ("11-style-sweeper", "stylesweeper", "Style Sweeper", "Cleanup", (0x64, 0x74, 0x8B), False),
    ("12-typo-cleaner", "typocleaner", "Typo Cleaner", "Typography", (0x84, 0xCC, 0x16), False),
    ("13-placeholder-kit", "placeholderkit", "Placeholder Kit", "Mock-ups", (0xA3, 0xA3, 0xA3), False),
    ("14-image-fitter", "imagefitter", "Image Fitter", "Images", (0xF9, 0x73, 0x16), False),
    ("15-table-styler", "tablestyler", "Table Styler", "Tables", (0x06, 0xB6, 0xD4), False),
    ("16-folio-numbering", "folio", "Folio & Sections", "Pages", (0x8B, 0x5C, 0xF6), False),
    ("17-color-harmony", "colorharmony", "Color Harmony", "Color", (0xF4, 0x3F, 0x5E), False),
    ("18-layer-commander", "layercommander", "Layer Commander", "Layers", (0x3B, 0x82, 0xF6), False),
    ("19-smart-captions", "smartcaptions", "Smart Captions", "Images", (0xEA, 0xB3, 0x08), False),
    ("20-qr-code-studio", "qrstudio", "QR Code Studio", "Print", (0x11, 0x18, 0x27), False),
    ("21-contrast-checker", "contrast", "Contrast Checker", "Colour", (0x00, 0x00, 0x00), False),
    ("22-pantone-converter", "pantone", "Pantone Converter", "Colour", (0x1F, 0x3A, 0x93), True),
    ("23-color-specs", "colorspecs", "Color Specs", "Colour", (0xD9, 0x46, 0xEF), True),
]

HTML = """<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <div id="app"></div>
    <script src="main.js"></script>
  </body>
</html>
"""


def png(size, rgb):
    """A rounded-square icon with a light inner ring, as a PNG (no dependencies)."""
    r0, g0, b0 = rgb
    rows = []
    rad = size * 0.22
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            # rounded-rect mask
            cx = min(max(x + 0.5, rad), size - rad)
            cy = min(max(y + 0.5, rad), size - rad)
            d = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) ** 0.5
            a = max(0.0, min(1.0, rad - d + 0.5))
            # inner square "frame" motif
            m = size * 0.28
            t = max(1, size // 16)
            inner = m <= x < size - m and m <= y < size - m
            ring = inner and not (m + t <= x < size - m - t and m + t <= y < size - m - t)
            col = (255, 255, 255) if ring else (r0, g0, b0)
            row += bytes([col[0], col[1], col[2], int(a * 255)])
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", raw) + chunk(b"IEND", b""))


def manifest(pid, name, fs):
    m = {
        "manifestVersion": 5,
        "id": "com.kilany.indesign." + pid,
        "name": name,
        "version": VERSION,
        "main": "index.html",
        "host": {"app": "ID", "minVersion": MIN_INDESIGN},
        "entrypoints": [{
            "type": "panel",
            "id": "main",
            "label": {"default": name},
            "minimumSize": {"width": 230, "height": 200},
            "maximumSize": {"width": 2000, "height": 3000},
            "preferredDockedSize": {"width": 280, "height": 520},
            "preferredFloatingSize": {"width": 300, "height": 600},
            "icons": [{"width": 23, "height": 23, "path": "icons/panel.png", "scale": [1, 2], "theme": ["all"]}],
        }],
        "icons": [{"width": 48, "height": 48, "path": "icons/plugin.png", "scale": [1, 2], "theme": ["all"], "species": ["pluginList"]}],
        "requiredPermissions": {"allowCodeGenerationFromStrings": False},
    }
    if fs:
        m["requiredPermissions"]["localFileSystem"] = "request"
    return m


def main():
    os.makedirs(DIST, exist_ok=True)
    for folder, pid, name, _cat, rgb, fs in PLUGINS:
        d = os.path.join(PLUGINS_DIR, folder)
        if not os.path.isfile(os.path.join(d, "main.js")):
            raise SystemExit("missing main.js in " + folder)
        with open(os.path.join(d, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest(pid, name, fs), f, indent=2, ensure_ascii=False)
            f.write("\n")
        with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
            f.write(HTML)
        shutil.copy(os.path.join(SHARED, "lib.js"), os.path.join(d, "lib.js"))
        shutil.copy(os.path.join(SHARED, "color.js"), os.path.join(d, "color.js"))
        shutil.copy(os.path.join(SHARED, "styles.css"), os.path.join(d, "styles.css"))
        icons = os.path.join(d, "icons")
        os.makedirs(icons, exist_ok=True)
        for base, size in (("panel", 23), ("plugin", 48)):
            for scale, suffix in ((1, ""), (2, "@2x")):
                with open(os.path.join(icons, base + suffix + ".png"), "wb") as f:
                    f.write(png(size * scale, rgb))

        ccx = os.path.join(DIST, folder[3:] + ".ccx")
        with zipfile.ZipFile(ccx, "w", zipfile.ZIP_DEFLATED) as z:
            for rootdir, _dirs, files in os.walk(d):
                for fn in sorted(files):
                    full = os.path.join(rootdir, fn)
                    z.write(full, os.path.relpath(full, d).replace(os.sep, "/"))
        print("built", folder, "->", os.path.relpath(ccx, ROOT))

    pack_all()


def pack_all():
    """One zip with everything: the 23 .ccx files, the guide, a readme and the licence.
    Run make_guide.js first so the zip carries the current guide."""
    allzip = os.path.join(DIST, "indesign-plugins-all.zip")
    with zipfile.ZipFile(allzip, "w", zipfile.ZIP_DEFLATED) as z:
        for folder, *_ in PLUGINS:
            z.write(os.path.join(DIST, folder[3:] + ".ccx"), folder[3:] + ".ccx")
        z.write(os.path.join(DIST, "InDesign-Plugins-Guide.pdf"), "InDesign-Plugins-Guide.pdf")
        z.write(os.path.join(ROOT, "tools", "README-zip.txt"), "README.txt")
        z.write(os.path.join(ROOT, "LICENSE.txt"), "LICENSE.txt")
    print("built", os.path.relpath(allzip, ROOT))


if __name__ == "__main__":
    # --zip-only repacks the bundle without rebuilding the plug-ins
    pack_all() if "--zip-only" in sys.argv else main()
