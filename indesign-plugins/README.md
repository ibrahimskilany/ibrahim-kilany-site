# InDesign Plug-in Collection (23 UXP panels)

Twenty-three Adobe InDesign plug-ins, each doing a different job. They are built on Adobe's
**UXP** plug-in platform, so the same package runs on **macOS and Windows**
(InDesign 2023 / v18.5 or later).

| # | Plug-in | Category | What it does |
|---|---------|----------|--------------|
| 01 | **LayoutFlow** | Layout | Horizontal & vertical layouts: switch pages between portrait and landscape and carry the layout across, stack / distribute objects horizontally or vertically, flow objects into rows or columns, split pages into bands, mirror layouts (RTL). |
| 02 | **GridForge** | Structure & grids | Modular column + row grids, Müller-Brockmann grids locked to the baseline, baseline grid setup, rule of thirds, golden section, Fibonacci, Van de Graaf canon, 12-column grid, module frames. |
| 03 | **PrintMarks Pro** | Print | Bleed & slug setup, custom crop / bleed / fold marks, registration targets, CMYK colour bars, page info, proof watermark. |
| 04 | **Preflight Inspector** | Print | Missing links, low-res and RGB images, overset text, missing fonts, ink limit, objects short of bleed, text near trim, tiny text, hairlines; click to locate; save report. |
| 05 | **PDF Print Exporter** | Print | Press-ready PDF/X export with marks, bleed, slug, page ranges, one file per page, naming patterns; save as new PDF preset. |
| 06 | **Step & Repeat Imposer** | Print | N-up sheets for business cards, labels and tickets with auto-fit and cut marks. |
| 07 | **Ink Manager** | Print | Swatch audit, RGB/Lab → CMYK, spot → process, total ink (TAC) fixing, rich black builder. |
| 08 | **Bleed Extender** | Print | Extends images and filled shapes touching the trim out to the bleed edge (spine-aware). |
| 09 | **Print Setup Studio** | Print | Printer, paper, orientation, scaling, thumbnails, marks, colour output; print and save printer presets. |
| 10 | **TypeScale Studio** | Typography | Modular type scales (golden ratio, perfect fourth…) as paragraph styles, snapped to the baseline grid; type specimen. |
| 11 | **Style Sweeper** | Cleanup | Finds and removes unused paragraph / character / object styles, swatches, empty layers and unused parent pages; clears overrides. |
| 12 | **Typo Cleaner** | Typography | GREP clean-up: double spaces, smart quotes, dashes, ellipses, empty paragraphs, no-break spaces, Arabic commas; custom GREP. |
| 13 | **Placeholder Kit** | Mock-ups | Fills frames with English, Arabic (RTL), Latin or French dummy text; labelled image placeholders. |
| 14 | **Image Fitter** | Images | Batch fitting, Auto-Fit, reference point, effective-ppi report, scale images to a target ppi. |
| 15 | **Table Styler** | Tables | Text → table, header rows, zebra stripes, rules, cell insets, equal column widths. |
| 16 | **Folio & Sections** | Pages | Page numbers on parent pages (inside / outside / centre), running heads, "3 / 24" totals, numbering sections. |
| 17 | **Color Harmony** | Colour | Complementary, triadic, analogous, monochrome… palettes from a hex colour, created as CMYK or RGB swatches. |
| 18 | **Layer Commander** | Layers | Layer templates (print, editorial, packaging, bilingual), move selection, solo, lock others, merge. |
| 19 | **Smart Captions** | Images | Captions from file names and XMP metadata, figure numbering, auto height, grouping. |
| 20 | **QR Code Studio** | Print | Vector QR codes for links, email, phone, SMS, Wi-Fi and vCards, plus batch sheets. |
| 21 | **Contrast Checker** | Colour | WCAG 2.x contrast ratios (AA / AAA, body / large text) for any two swatches or hex codes, from the selection or scanned across the whole layout; suggests and applies a passing colour; lists accessible swatch pairs. |
| 22 | **Pantone Converter** | Colour | Pantone ↔ CMYK / RGB / HEX / Lab through InDesign's colour management; nearest Pantone (ΔE2000) for any colour; add Pantone as spot or process; convert all Pantone spots to process, or match process swatches to Pantone. |
| 23 | **Color Specs** | Colour | Auto-fills colour codes (name, Pantone, CMYK, RGB, HEX, Lab) next to colour chips, into `{token}` text frames or as a swatch sheet, with or without Pantone; one click updates them. |

## Install

Ready-made packages are in [`assets/plugins/`](../assets/plugins/) (also on the site's Assets page): one `.ccx` per plug-in, plus
`indesign-plugins-all.zip` with all of them.

**Option A: double-click (macOS & Windows).** Double-click a `.ccx` file. The Creative
Cloud desktop app installs it after you confirm the third-party warning. Restart InDesign,
then open the panel from **Plugins ▸ _plug-in name_**.

**Option B: command line.**

- macOS:
  ```
  "/Library/Application Support/Adobe/Adobe Desktop Common/RemoteComponents/UPI/UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent.app/Contents/MacOS/UnifiedPluginInstallerAgent" --install ~/Downloads/layoutflow.ccx
  ```
- Windows:
  ```
  "C:\Program Files\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe" /install %USERPROFILE%\Downloads\layoutflow.ccx
  ```

**Option C: developers.** Install the *UXP Developer Tool* from Creative Cloud, choose
**Add Plugin**, pick a plug-in's `manifest.json` in `plugins/`, then choose **Load**.

## Use

- Sections fold open and closed; the blue button is the main action. The bar at the bottom always shows the result or the error.
- An action is a single undo step (**Edit ▸ Undo**) where InDesign supports it; otherwise undo more than once.
- Measurements follow the **Units** menu at the top of each panel (mm, cm, in, pt, pc),
  whatever the document's own ruler units are.
- Panels remember your last settings.
- Lists of results (preflight, swatches, layers) can be clicked to jump to the object.

## Pantone data

Pantone colour data is licensed by Pantone, so none ships with these plug-ins. Pantone
Converter and Color Specs build a library on your computer from colour books you own:

- `.acb` colour books (for example from Photoshop / Illustrator `Presets/Color Books`),
- `.ase` swatch exchange files (for example exported from Pantone Connect),
- CSV files (`name,#hex`, `name,r,g,b` or `name,L,a,b` with an `L,a,b` header),
- Pantone swatches already in an open document (**From document**).

Swatches that already are Pantone colours are always reported by their exact name, even
without a library. Nearest matches use CIEDE2000 (ΔE00) on D50 Lab values.

## Build from source

Each folder in `plugins/` has a hand-written `main.js`. Shared code is in `_shared/`.

```
python3 tools/build.py        # writes manifests, HTML, icons, copies shared files, packs ../assets/plugins/*.ccx
node tools/make_guide.js      # regenerates ../assets/plugins/InDesign-Plugins-Guide.pdf (needs Playwright + Chromium)
python3 tools/build.py --zip-only   # repacks indesign-plugins-all.zip with the new guide
```

## Notes

- Packages are not signed by the Adobe Exchange marketplace, so Creative Cloud shows a
  warning on install. To distribute them publicly, submit them through the Adobe
  Developer Distribution portal.
- Arabic-Indic page numbers and RTL composition need a Middle-Eastern build of InDesign.

## Licence

Free for personal and commercial work; not for resale or re-upload. See [LICENSE.txt](LICENSE.txt).
