#!/usr/bin/env node
/*
 * Builds InDesign-Plugins-Guide.pdf in the art direction of ibrahimkilany's site:
 * monochrome, Helvetica Neue Medium / Light, tight uppercase display type,
 * hairline rules, N°-numbered rows, crop-mark frames and a tile grid.
 *
 * Usage:  node tools/make_guide.js [--base-url https://…/assets/plugins/]
 * Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const REPO = "https://github.com/ibrahimskilany/ibrahim-kilany-site";
const BRANCH = "main";
const SITE = "https://ibrahimskilany.github.io/ibrahim-kilany-site/assets/plugins/";
const argBase = process.argv.indexOf("--base-url");
const BASE = argBase > 0 ? process.argv[argBase + 1] : SITE;
const SOURCE = REPO + "/tree/" + BRANCH + "/indesign-plugins/plugins/";
const OUT = path.join(ROOT, "..", "assets", "plugins", "InDesign-Plugins-Guide.pdf");
const YEAR = new Date().getFullYear();

// file, title, category, summary, features
const PLUGINS = [
  ["layoutflow", "LayoutFlow", "Layout — horizontal & vertical",
    "The layout workhorse. Turns documents between portrait (vertical) and landscape (horizontal) and rearranges objects along either axis.",
    ["Switch every page portrait ↔ landscape; reposition or reflow frames and rotate margins", "Stack a selection horizontally or vertically with an exact gap", "Distribute evenly within margins, page, bleed or selection", "Flow objects into rows or columns", "Split pages into side-by-side or stacked bands", "Mirror a layout left ↔ right for Arabic / RTL editions"]],
  ["gridforge", "GridForge", "Structures & grids",
    "Builds the underlying structure of a page: modular grids, baseline grids and classical proportion systems.",
    ["Modular column + row grids on a page, all pages or a parent page", "Rows locked to the baseline grid (Müller-Brockmann)", "Baseline grid from the top margin or page", "Thirds, golden section, quarters, Fibonacci, 12-column", "Van de Graaf canon margins and non-printing diagonals", "Fill the grid with module frames; clear guides"]],
  ["printmarks-pro", "PrintMarks Pro", "Print",
    "Draws real printer's marks on a locked layer, so they print from any printer, RIP or PDF workflow.",
    ["Bleed and slug in one click", "Crop, bleed and fold marks with your own length, offset and weight", "Registration targets and CMYK + tint colour bars", "Page information in the slug", "Diagonal proof stamp, printable or not"]],
  ["preflight-inspector", "Preflight Inspector", "Print",
    "A focused print preflight with click-to-locate results and a saved text report.",
    ["Missing or modified links, low effective ppi, RGB and Lab images", "Overset text, missing fonts, tiny text, hairlines, empty frames", "Non-CMYK swatches, spot plates and total ink limit", "Objects touching the trim but short of the bleed", "Text inside the safe zone; report saved as .txt"]],
  ["pdf-print-exporter", "PDF Print Exporter", "Print",
    "Press-ready PDFs from any preset, with your own marks, bleed and file naming.",
    ["Start from any preset: PDF/X-1a, X-4, Press Quality", "Crop, bleed and registration marks, colour bars, page info, slug", "Page ranges, spreads, or one PDF per page", "Naming patterns with {name} {page} {preset} {date}", "Save the settings as a new PDF preset"]],
  ["step-repeat-imposer", "Step & Repeat", "Print",
    "Gangs business cards, labels, stickers and tickets onto a press sheet.",
    ["Across × down with horizontal and vertical gaps", "Auto-fit: the most copies that fit, and whether rotating fits more", "Centre on the sheet or start at the margins", "Build on a new page", "Cut marks around the whole sheet"]],
  ["ink-manager", "Ink Manager", "Print",
    "Makes swatches safe for offset and digital presses.",
    ["Swatch audit: colour space, spot plates, ink totals", "RGB / Lab (and optionally spot) to CMYK process", "Fix swatches over the total ink limit, keeping black", "Rich black builder, applied to large black areas"]],
  ["bleed-extender", "Bleed Extender", "Print",
    "Ends white slivers at the trim by pushing edge objects into the bleed.",
    ["Finds images, fills and (optionally) text frames at the trim", "Extends to each page's bleed, inside / outside aware", "Skips the spine of facing pages", "Re-fills images; preview before changing anything"]],
  ["print-setup-studio", "Print Setup Studio", "Print",
    "Desktop and proof printing set up from one panel, with reusable presets.",
    ["Printer, paper, orientation, scale to fit or custom %", "Copies, collate, reverse order, spreads, thumbnails", "Marks, colour bars, page info, bleed and slug", "Composite CMYK / RGB / grey or separations", "Print with or without the dialog; printer presets"]],
  ["typescale-studio", "TypeScale Studio", "Typography",
    "Builds a harmonious typographic hierarchy as ready-to-use paragraph styles.",
    ["Musical and golden-ratio scales from any body size", "H1–H6, Body, Caption and Small in one style group", "Leading rounded to the baseline grid", "Fonts for body and headings; type specimen page"]],
  ["style-sweeper", "Style Sweeper", "Cleanup",
    "Cleans documents before hand-off or packaging.",
    ["Unused paragraph, character and object styles", "Unused swatches, empty layers, unused parent pages", "Scan first, then remove", "Clear local overrides in a selection or document"]],
  ["typo-cleaner", "Typo Cleaner", "Typography",
    "Fixes the usual mess of text pasted from Word, email or the web.",
    ["Double spaces, stray spaces, empty paragraphs", "Smart quotes, em / en dashes, ellipses", "No-break spaces between numbers and units; Arabic commas", "Custom GREP with a preview count"]],
  ["placeholder-kit", "Placeholder Kit", "Mock-ups",
    "Fast mock-ups with realistic dummy content.",
    ["Dummy text in English, Arabic (RTL), Latin and French", "Fills a frame exactly, without overset", "Grey image placeholders with size / ratio / pixel labels", "Remove every placeholder mark in one click"]],
  ["image-fitter", "Image Fitter", "Images",
    "Fits and sizes placed images in bulk.",
    ["Fill, fit, content-aware, centre, frame to content", "Reference point and Auto-Fit", "Effective-ppi report, click to locate", "Scale to a target resolution, or reset to 100%"]],
  ["table-styler", "Table Styler", "Tables",
    "Turns plain tables into readable, consistent ones.",
    ["Tab, comma or semicolon text to table", "Header rows with fill, bold and reversed text", "Zebra stripes, rules and cell insets", "Equal column widths that fill the frame"]],
  ["folio-numbering", "Folio & Sections", "Pages",
    "Page numbering done properly, on parent pages.",
    ["Inside, outside or centred, top or bottom", "Running heads with the section marker", "‘3 / 24’ totals and your own paragraph style", "Sections: start number, roman or letters, prefix"]],
  ["color-harmony", "Color Harmony", "Colour",
    "Colour palettes from colour theory, straight into the Swatches panel.",
    ["Complementary, triadic, analogous, monochrome, tints, shades", "From a hex code or the selected object's fill", "CMYK through InDesign colour management, or RGB", "Grouped in a colour group, with preview chips"]],
  ["layer-commander", "Layer Commander", "Layers",
    "Layer templates and quick layer actions.",
    ["Print, editorial, packaging, bilingual Arabic / English, UI", "Move the selection to a layer", "Solo, show all, lock others, unlock all", "Layer overview with item counts; merge"]],
  ["smart-captions", "Smart Captions", "Images",
    "Captions and credits written from file names and image metadata.",
    ["Templates with {n} {title} {description} {author} {copyright}", "Reads XMP from Photoshop, Lightroom and Bridge", "Below, above or beside; auto height; figure numbers", "Group with the image or keep on a Captions layer"]],
  ["qr-code-studio", "QR Code Studio", "Print",
    "Native vector QR codes that stay sharp at any size.",
    ["Website, text, email, phone, SMS, Wi-Fi, vCard", "Any swatch colour; centre, corner or into a frame", "Batch sheets: one code per line, with labels"]],
  ["contrast-checker", "Contrast Checker", "Colour — accessibility",
    "WCAG 2.x contrast ratios for text and graphics, measured in the layout, with colour fixes that pass.",
    ["Ratio for any two swatches or hex codes, AA / AAA, body and large text", "From selection: text colour against frame fill, the object behind or paper", "Suggested passing colour of the same hue, created as a swatch and applied", "Scan the document: every text run, click a failure to jump to it", "List every swatch pair that reaches the target"]],
  ["pantone-converter", "Pantone Converter", "Colour — Pantone",
    "Pantone ↔ CMYK, RGB, HEX and Lab through InDesign's colour management, with nearest-Pantone matching by ΔE2000.",
    ["Uses colour books you own: .acb, .ase, CSV, Pantone Connect swatches", "Any HEX, RGB, CMYK, Lab, swatch or selection → nearest Pantone with ΔE", "Pantone name → HEX, RGB, CMYK, Lab; add as spot or process swatch", "Convert all Pantone spots to process, or keep them with process twins", "Match process swatches to Pantone and optionally replace them"]],
  ["color-specs", "Color Specs", "Colour — codes",
    "Writes colour codes next to colour chips automatically, with or without Pantone references.",
    ["Name, Pantone, CMYK, RGB, HEX and Lab, on separate lines or in one line", "Without Pantone, Pantone swatches only, or exact + nearest match (≈, ΔE)", "Label selected chips; labels stay linked and update in one click", "Tokens {pantone} {cmyk} {hex}… auto-filled in your own layouts", "Build a complete swatch sheet page for brand guidelines"]],
];
const N = PLUGINS.length;
const WORDS = { 20: "Twenty", 21: "Twenty-one", 22: "Twenty-two", 23: "Twenty-three", 24: "Twenty-four", 25: "Twenty-five" };
const NW = WORDS[N] || String(N);
const PRINT_N = PLUGINS.filter((p) => /^Print/.test(p[2])).length;

const SHORT = {
  layoutflow: "Portrait ↔ landscape, stack, distribute, flow, mirror",
  gridforge: "Modular, baseline and classical grid systems",
  "printmarks-pro": "Bleed, slug, crop marks, colour bars, proof stamp",
  "preflight-inspector": "Links, ppi, overset, fonts, ink, bleed checks",
  "pdf-print-exporter": "PDF/X export with marks, ranges and naming",
  "step-repeat-imposer": "N-up sheets for cards and labels, with cut marks",
  "ink-manager": "CMYK conversion, spot plates, ink limit, rich black",
  "bleed-extender": "Pushes edge objects out to the bleed",
  "print-setup-studio": "Printer, paper, marks, colour output, presets",
  "typescale-studio": "Type scales as paragraph styles",
  "style-sweeper": "Removes unused styles, swatches and layers",
  "typo-cleaner": "Spaces, quotes, dashes and custom GREP",
  "placeholder-kit": "Dummy text (incl. Arabic) and image placeholders",
  "image-fitter": "Batch fitting and resolution control",
  "table-styler": "Headers, zebra stripes, rules, column widths",
  "folio-numbering": "Page numbers, running heads and sections",
  "color-harmony": "Palettes from colour theory as swatches",
  "layer-commander": "Layer templates, solo, lock, move, merge",
  "smart-captions": "Captions from file names and XMP metadata",
  "qr-code-studio": "Vector QR codes, vCards, Wi-Fi and batches",
  "contrast-checker": "WCAG contrast ratios, layout scan and fixes",
  "pantone-converter": "Pantone ↔ CMYK / RGB / HEX / Lab, nearest match",
  "color-specs": "Colour codes auto-filled, with or without Pantone",
};

const pad = (n, w = 3) => String(n).padStart(w, "0");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* Read the real panel layout by loading each plug-in with a stand-in for InDesign. */
function panelSchema(folder) {
  const dir = path.join(ROOT, "plugins", folder);
  const names = new Proxy({}, { get: (t, k) => String(k) });
  const indesign = new Proxy({ app: { documents: { length: 0 }, selection: [] } }, { get: (t, k) => (k in t ? t[k] : names) });
  const cache = {};
  let schema;
  const load = (id) => {
    const name = id.replace("./", "");
    if (name === "indesign") return indesign;
    if (name === "uxp" || name === "os") return {};
    if (cache[name]) return cache[name].exports;
    const m = (cache[name] = { exports: {} });
    new Function("require", "module", "exports", fs.readFileSync(path.join(dir, name), "utf8"))(load, m, m.exports);
    if (name === "lib.js") m.exports.startPanel = (make) => { schema = make(); };
    return m.exports;
  };
  load("main.js");
  return schema;
}

function fontFaces() {
  const inter = "/usr/share/fonts/opentype/inter/";
  const url = (f) => (fs.existsSync(inter + f) ? `,url("file://${inter}${f}")` : "");
  return `
@font-face{font-family:"HN";font-weight:500;src:local("Helvetica Neue Medium"),local("HelveticaNeue-Medium")${url("Inter-Medium.otf")}}
@font-face{font-family:"HN";font-weight:300;src:local("Helvetica Neue Light"),local("HelveticaNeue-Light")${url("Inter-Light.otf")}}`;
}

const CSS = `
${fontFaces()}
:root{--ink:#000;--mute:#9a9a9a;--faint:#c9c9c9;--line:#e3e3e3;--soft:#ececec;--f:"HN","Helvetica Neue",Helvetica,Arial,sans-serif;--g:15mm}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;color:var(--ink);font:300 10.5pt/1.4 var(--f);-webkit-font-smoothing:antialiased;-webkit-print-color-adjust:exact;print-color-adjust:exact}
a{color:inherit;text-decoration:none}
.pg{position:relative;width:210mm;height:297mm;padding:0 var(--g);overflow:hidden;page-break-after:always;break-after:page}
.pg:last-child{page-break-after:auto;break-after:auto}
.u{text-transform:uppercase}
.m{font-weight:500}
.mute{color:var(--mute)}
.lbl{font:500 7.2pt/1 var(--f);text-transform:uppercase;color:var(--mute)}

/* chrome */
.hd{position:absolute;top:9mm;left:var(--g);right:var(--g);display:flex;justify-content:space-between;align-items:flex-start}
.logo{font:500 10pt/1 var(--f);text-transform:uppercase}
.tag{font:500 8.4pt/1.15 var(--f);text-transform:uppercase;text-align:right}
.tag span{display:block}
.coord{position:absolute;top:22mm;font:500 7pt/1 var(--f);font-variant-numeric:tabular-nums}
.coord i{font-style:normal;color:var(--mute);margin-right:3px}
.cx{left:var(--g)}.cy{right:var(--g)}
.ft{position:absolute;bottom:9mm;left:var(--g);right:var(--g);display:flex;justify-content:space-between;align-items:flex-end;font:500 7pt/1 var(--f);text-transform:uppercase;color:var(--mute)}
.ft b{color:#000;font-weight:500;font-variant-numeric:tabular-nums}
.scale:before{content:"";display:block;width:70px;height:5px;border:1px solid #000;border-top:0;margin-bottom:6px}
.dock{display:flex;gap:16px;align-items:center;background:#fff;border-radius:12px;box-shadow:0 4px 22px rgba(0,0,0,.08);padding:0 16px;height:32px;color:#000}
.dock a{display:flex;align-items:center;gap:3px;font:500 7.8pt/1 var(--f);text-transform:uppercase}
.dock sup{font-size:5.5pt;color:var(--mute);align-self:flex-start;margin-top:9px}
.dock a.on:before{content:"";width:3px;height:3px;border-radius:50%;background:#000;margin-right:2px}

.body{position:absolute;top:30mm;left:var(--g);right:var(--g);bottom:24mm}
.cv{display:flex;flex-direction:column}
.cv .grid{position:relative;flex:1;margin-top:8mm;border-top:1px solid #f1f1f1}
.row{display:flex;justify-content:space-between;gap:12px}
.big{font:500 64pt/.9 var(--f);letter-spacing:-.05em;text-transform:uppercase;margin-top:12px}
.huge{font:500 70pt/.88 var(--f);letter-spacing:-.055em;text-transform:uppercase}
.lead{font:300 12pt/1.3 var(--f);letter-spacing:-.01em;max-width:118mm}
.lk{font:500 8pt/1 var(--f);text-transform:uppercase;border-bottom:1px solid #000;padding-bottom:2px;white-space:nowrap}
.btn{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 18px;border-radius:999px;background:#000;color:#fff;font:500 7.8pt/1 var(--f);text-transform:uppercase}
.btn.ghost{background:#fff;color:#000;box-shadow:inset 0 0 0 1px #000}

/* crop-mark frame, as on the site's figures */
.marks{position:relative}
.marks:after{content:"";position:absolute;inset:-7px;pointer-events:none;
background:linear-gradient(#000,#000) 0 0/7px 1px,linear-gradient(#000,#000) 0 0/1px 7px,linear-gradient(#000,#000) 100% 0/7px 1px,linear-gradient(#000,#000) 100% 0/1px 7px,linear-gradient(#000,#000) 0 100%/7px 1px,linear-gradient(#000,#000) 0 100%/1px 7px,linear-gradient(#000,#000) 100% 100%/7px 1px,linear-gradient(#000,#000) 100% 100%/1px 7px;background-repeat:no-repeat}

/* cover grid */
.grid{position:absolute;left:0;right:0;display:grid;grid-template-columns:repeat(4,1fr)}
.cell{position:relative;height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 7mm;border-right:1px solid #f1f1f1;border-bottom:1px solid #f1f1f1}
.cell:nth-child(4n){border-right:0}
.cell .cr{position:absolute;right:-4px;bottom:-5px;font:300 8pt/1 var(--f);color:var(--faint)}
.cell .lb{display:flex;justify-content:space-between;gap:6px;font:500 5.8pt/1 var(--f);text-transform:uppercase;color:var(--faint);margin-bottom:5px;white-space:nowrap}
.cell .lb span:last-child{overflow:hidden;text-overflow:ellipsis}
.ph{aspect-ratio:16/10;background:var(--soft);display:flex;align-items:center;justify-content:center;color:#8a8a8a;font:500 5.8pt/1 var(--f);text-transform:uppercase;text-align:center;padding:0 4px}
.ph.k{background:#000;color:#fff}

/* index list (work list) */
.wl{margin-top:9mm;border-top:1px solid var(--line)}
.wr{display:grid;grid-template-columns:13mm 42mm minmax(0,1fr) 28mm 12mm;gap:10px;align-items:baseline;padding:2.25mm 0 2mm;border-bottom:1px solid var(--line);font:500 8.4pt/1.2 var(--f);text-transform:uppercase;letter-spacing:-.02em}
.wr .n,.wr .y{color:var(--mute);font-size:6.8pt}
.wr .s{font-weight:300;text-transform:none;letter-spacing:0;color:#555;font-size:8.2pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wr>span:nth-child(4){white-space:nowrap}
.wr .y{text-align:right;color:#000}
.wr .y a{border-bottom:1px solid #000;padding-bottom:1px}

/* meta table */
.mt{border-top:1px solid var(--line)}
.mt div{display:grid;grid-template-columns:17mm minmax(0,1fr);gap:8px;padding:2mm 0;border-bottom:1px solid var(--line);font:500 7pt/1.25 var(--f);text-transform:uppercase}
.mt dt{color:var(--mute)}.mt dd{margin:0}

/* plug-in spread (two per page) */
.pj{position:relative;height:50%;padding-top:4mm}
.pj+.pj{border-top:1px solid var(--line)}
.pj .top{display:flex;justify-content:space-between;align-items:baseline}
.pj h2{font:500 32pt/.9 var(--f);letter-spacing:-.05em;text-transform:uppercase;margin:3mm 0 5mm}
.cols{display:grid;grid-template-columns:44mm minmax(0,1fr) 62mm;gap:7mm;align-items:start}
.txt h3{font:500 7pt/1 var(--f);text-transform:uppercase;color:var(--mute);margin:0 0 6px}
.txt p{font:300 8.8pt/1.32 var(--f);margin-bottom:4mm}
.txt ol{list-style:none;counter-reset:f}
.txt li{counter-increment:f;display:grid;grid-template-columns:6mm 1fr;font:300 7.6pt/1.28 var(--f);padding:1mm 0;border-top:1px solid var(--line)}
.txt li:before{content:counter(f,decimal-leading-zero);font:500 6.5pt/1.6 var(--f);color:var(--mute)}
.cp{display:flex;justify-content:space-between;font:500 6.4pt/1 var(--f);text-transform:uppercase;color:var(--mute);margin-top:9px}

/* panel sketch */
.fig .stage{background:#f3f3f3;padding:5mm 7mm;height:74mm;display:flex;align-items:flex-start;justify-content:center;overflow:hidden}
.fig .stage{padding:4mm 6mm}
.pn{width:100%;height:100%;background:#fff;border-radius:6px;box-shadow:0 4px 18px rgba(0,0,0,.08);display:flex;flex-direction:column;overflow:hidden}
.pn .pgc{flex:1;min-height:0;overflow:hidden;padding:9px 10px 0}
.pn .t{font:500 7pt/1 var(--f);text-transform:uppercase}
.pn .st{font:300 4.6pt/1.25 var(--f);color:#777;margin-top:3px}
.pn .seg{display:flex;box-shadow:inset 0 0 0 .6px #bbb;border-radius:2.5px;overflow:hidden;height:9.5px}
.pn .seg span{flex:1;font:300 4.2pt/9.5px var(--f);text-align:center;color:#666;border-right:.6px solid #bbb;white-space:nowrap}
.pn .seg span:last-child{border-right:0}
.pn .seg .on{background:#000;color:#fff;font-weight:500}
.pn .sec{border-top:1px solid #e6e6e6;padding:5px 0}
.pn .units{margin:6px 0 7px}
.pn .sh{font:500 5.2pt/1 var(--f);display:flex;justify-content:space-between}
.pn .sh i{font-style:normal;font-size:6.5pt;line-height:.8}
.pn .bd{padding-top:5px}
.pn .rw{display:flex;gap:5px;align-items:flex-end}
.pn .rw>*{flex:1;min-width:0}
.pn .fd{margin-bottom:4px}
.pn .lb{font:300 4pt/1.2 var(--f);color:#777;margin-bottom:1.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pn .f{height:9px;border-radius:2px;background:#f2f2f2;font:300 4.2pt/9px var(--f);color:#444;padding:0 3px;white-space:nowrap;overflow:hidden;display:flex;justify-content:space-between}
.pn .f b{font-weight:300;overflow:hidden;text-overflow:ellipsis}
.pn .ck{display:flex;align-items:center;gap:3.5px;font:300 4.4pt/1.2 var(--f);color:#333;min-height:9px;white-space:nowrap;overflow:hidden}
.pn .ck i{flex:none;width:6.5px;height:6.5px;border-radius:1.5px;box-shadow:inset 0 0 0 .6px #999}
.pn .ck.on i{background:#000;box-shadow:none}
.pn .bt{display:flex;flex-wrap:wrap;gap:3px;margin-top:5px}
.pn .b{flex:1 1 auto;text-align:center;font:500 4.5pt/1 var(--f);border-radius:2.5px;padding:3.2px 5px;box-shadow:inset 0 0 0 .6px #999;white-space:nowrap}
.pn .b.cta{flex-basis:90%;background:#000;color:#fff;box-shadow:none}
.pn .sb{flex:none;border-top:1px solid #ddd;background:#f6f6f6;font:300 4.6pt/1 var(--f);color:#444;padding:4.5px 10px}

/* install */
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:6mm;margin-top:10mm}
.step{border-top:1px solid #000;padding-top:3mm}
.step .n{font:500 7pt/1 var(--f);color:var(--mute)}
.step h4{font:500 14pt/1 var(--f);letter-spacing:-.03em;text-transform:uppercase;margin:3mm 0 3mm}
.step p{font:300 8.6pt/1.35 var(--f);color:#333}
pre{font:500 6.6pt/1.5 ui-monospace,Menlo,Consolas,monospace;background:#f3f3f3;padding:3mm 4mm;white-space:pre-wrap;word-break:break-all;margin-top:2mm}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8mm}
.qa{border-top:1px solid var(--line);padding:3mm 0 4mm;display:grid;grid-template-columns:12mm 62mm minmax(0,1fr);gap:6mm}
.qa .n{font:500 7pt/1.4 var(--f);color:var(--mute)}
.qa h4{font:500 9pt/1.2 var(--f);text-transform:uppercase;letter-spacing:-.01em}
.qa p{font:300 9pt/1.38 var(--f);color:#333}
.next{border-top:1px solid var(--line);padding-top:3mm;display:block}
.next h2{font:500 42pt/.9 var(--f);letter-spacing:-.05em;text-transform:uppercase;margin-top:4mm}
`;

const TOTAL_PAGES = 3 + Math.ceil(PLUGINS.length / 2) + 1;

function chrome(page, right, coordX, coordY, active) {
  const nav = [["Cover", "#cover"], ["Index", "#index"], ["Install", "#install"], ["Plug-ins", "#p001"], ["Help", "#help"]];
  return `
  <div class="hd"><a class="logo" href="#cover">Ibrahim Kilany</a><div class="tag">${right.map((r) => `<span>${r}</span>`).join("")}</div></div>
  <div class="coord cx"><i>X</i>${coordX}</div><div class="coord cy"><i>Y</i>${coordY}</div>
  <div class="ft">
    <div class="scale">A4 — ${esc(page.label)}</div>
    <nav class="dock">${nav.map(([n, h], i) => `<a href="${h}" class="${active === i ? "on" : ""}"><sup>0${i + 1}</sup>${n}</a>`).join("")}</nav>
    <div>P. <b>${pad(page.n, 2)}</b> / ${pad(TOTAL_PAGES, 2)}</div>
  </div>`;
}

function coverPage() {
  const tiles = PLUGINS.map((p, i) => `
    <a class="cell" href="#p${pad(i + 1)}">
      <div class="lb"><span>N°${pad(i + 1)}</span><span>${esc(p[1])}</span></div>
      <div class="ph ${i === 0 || i === 1 ? "k" : ""}">${esc(p[2])}</div>
      <span class="cr">+</span>
    </a>`).join("");
  const allTile = `
    <a class="cell" href="${BASE}indesign-plugins-all.zip">
      <div class="lb"><span>N°${pad(N + 1)}</span><span>All plug-ins</span></div>
      <div class="ph k">Download all ${N} ↓</div>
    </a>`;
  return `
<section class="pg" id="cover">
  ${chrome({ n: 1, label: "Click to explore" }, [NW + " InDesign plug-ins.", "Layout · Grids · Print · Pantone · Colour", "macOS → Windows"], "+0000.00", "+0020.00", 0)}
  <div class="body cv">
    <div class="row"><div class="lbl">(Guide) — InDesign plug-in collection</div><div class="lbl">${N} plug-ins + 01 guide</div></div>
    <h1 class="huge" style="margin-top:6mm">${N} InDesign<br>Plug-ins</h1>
    <div class="row" style="margin-top:7mm;align-items:flex-end">
      <p class="lead">${NW} panels, each doing one job well: from horizontal and vertical layouts and grid systems to press-ready print, Pantone and colour accessibility. Built on UXP, for InDesign 2023 (18.5) and later, on macOS and Windows.</p>
      <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-end">
        <a class="btn" href="${BASE}indesign-plugins-all.zip">Download all ${N} ↓</a>
        <a class="lk" href="${REPO}/tree/${BRANCH}/indesign-plugins">Source code →</a>
      </div>
    </div>
    <div class="grid" style="grid-template-rows:repeat(${Math.ceil((N + 1) / 4)},1fr)">${tiles}${allTile}</div>
  </div>
</section>`;
}

function indexPage() {
  const rows = PLUGINS.map((p, i) => `
    <div class="wr">
      <span class="n">N°${pad(i + 1)}</span>
      <a href="#p${pad(i + 1)}">${esc(p[1])}</a>
      <span class="s">${esc(SHORT[p[0]])}</span>
      <span>${esc(p[2].split(" — ")[0].replace("Structures & grids", "Grids"))}</span>
      <span class="y"><a href="${BASE}${p[0]}.ccx">.ccx ↓</a></span>
    </div>`).join("");
  return `
<section class="pg" id="index">
  ${chrome({ n: 2, label: "Index" }, ["← Back to cover"], "+0002.00", "-0020.00", 1)}
  <div class="body">
    <div class="row"><div class="lbl">(Index) — Selected plug-ins</div><div class="lbl">${N} plug-ins · ${pad(PRINT_N, 2)} for print</div></div>
    <h1 class="big">Plug-ins</h1>
    <div class="wl">${rows}</div>
  </div>
</section>`;
}

function installPage() {
  const steps = [
    ["Download", "Click any <b class=\"m\">.ccx ↓</b> link in this guide. A .ccx is the standard InDesign plug-in package, identical on macOS and Windows."],
    ["Double-click", "The Creative Cloud desktop app opens and installs it. These plug-ins are not from the Adobe marketplace, so confirm the third-party notice."],
    ["Restart", "Quit and reopen InDesign: version 2023 (18.5) or newer."],
    ["Open", "Choose <b class=\"m\">Plugins ▸ name</b> in the menu bar. Dock the panel anywhere; it remembers its settings."],
  ];
  return `
<section class="pg" id="install">
  ${chrome({ n: 3, label: "Install" }, ["macOS → Windows", "InDesign 18.5+"], "+0003.00", "-0004.00", 2)}
  <div class="body">
    <div class="row"><div class="lbl">(Install) — macOS &amp; Windows</div><div class="lbl">≈ 1 minute</div></div>
    <h1 class="big">Install</h1>
    <div class="steps">${steps.map((s, i) => `<div class="step"><div class="n">N°${pad(i + 1)}</div><h4>${s[0]}</h4><p>${s[1]}</p></div>`).join("")}</div>

    <div class="row" style="margin-top:14mm"><div class="lbl">(Fallback) — If double-clicking does nothing</div><div class="lbl">Adobe's own installer</div></div>
    <div class="two" style="margin-top:4mm">
      <div><div class="lbl" style="color:#000">macOS — Terminal</div><pre>"/Library/Application Support/Adobe/Adobe Desktop Common/RemoteComponents/UPI/UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent.app/Contents/MacOS/UnifiedPluginInstallerAgent" --install ~/Downloads/layoutflow.ccx</pre></div>
      <div><div class="lbl" style="color:#000">Windows — Command Prompt</div><pre>"C:\\Program Files\\Common Files\\Adobe\\Adobe Desktop Common\\RemoteComponents\\UPI\\UnifiedPluginInstallerAgent\\UnifiedPluginInstallerAgent.exe" /install %USERPROFILE%\\Downloads\\layoutflow.ccx</pre></div>
    </div>

    <div class="row" style="margin-top:12mm"><div class="lbl">(Use) — Working with the panels</div><div class="lbl">07 notes</div></div>
    <dl class="mt" style="margin-top:4mm">
      <div><dt>Document</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">Open a document first: buttons act on the active document, page or selection.</dd></div>
      <div><dt>Units</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">Pick mm, cm, in, pt or pc at the top of each panel, independent of the document's rulers.</dd></div>
      <div><dt>Sections</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">Click a title to open (+) or close (−) a tool. Scroll for more; the filled button is the main action.</dd></div>
      <div><dt>Undo</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">Use Edit ▸ Undo. Some InDesign versions record an action as several steps: undo until it is gone.</dd></div>
      <div><dt>Results</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">Lists (preflight, swatches, layers, images) are clickable and jump to the object.</dd></div>
      <div><dt>Layers</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">Marks, stamps and placeholders go on their own layers: hide, lock or delete them at once.</dd></div>
      <div><dt>Status</dt><dd style="text-transform:none;font-weight:300;font-size:9pt">The bar at the foot of each panel is always visible and says what happened, or what to fix.</dd></div>
    </dl>
    <div class="row" style="margin-top:10mm;justify-content:flex-start;gap:14px;align-items:center">
      <a class="btn" href="${BASE}indesign-plugins-all.zip">Download all ${N} ↓</a>
      <a class="lk" href="${REPO}/tree/${BRANCH}/indesign-plugins#install">Developer install (UXP Developer Tool) →</a>
    </div>
  </div>
</section>`;
}

/* The panel as it looks with its first section open. */
function sketch(i, p) {
  const schema = panelSchema(pad(i + 1, 2) + "-" + p[0]);
  const choices = (f) => (Array.isArray(f.options) ? f.options : []).map((o) => (Array.isArray(o) ? o : [o, o]));
  const field = (f, inRow) => {
    if (f.type === "row") return `<div class="rw">${f.fields.map((x) => field(x, true)).join("")}</div>`;
    if (f.type === "note" || f.type === "output") return "";
    if (f.type === "checkbox") return `<div class="fd"><div class="ck ${f.value ? "on" : ""}"><i></i>${esc(f.label)}</div></div>`;
    const label = `<div class="lb">${esc(f.label || "")}${f.unit ? " (mm)" : f.suffix ? ` (${esc(f.suffix)})` : ""}</div>`;
    if (f.type !== "select") return `<div class="fd">${label}<div class="f"><b>${esc(f.value === undefined || f.value === "" ? f.placeholder || "" : f.value)}</b></div></div>`;
    const opts = choices(f);
    const at = Math.max(0, opts.findIndex((o) => String(o[0]) === String(f.value)));
    // same rule as fitsChoice() in _shared/lib.js
    if (opts.length > 1 && opts.length < 4 && opts.reduce((n, o) => n + String(o[1]).length, 0) <= (inRow ? 10 : 30)) {
      return `<div class="fd">${label}<div class="seg">${opts.map((o, n) => `<span class="${n === at ? "on" : ""}">${esc(o[1])}</span>`).join("")}</div></div>`;
    }
    return `<div class="fd">${label}<div class="f"><b>${esc(opts.length ? opts[at][1] : f.empty || "Choose…")}</b><span>▾</span></div></div>`;
  };
  const buttons = (acts) => {
    const first = acts.find((a) => a.cta) || (acts.length === 1 ? acts[0] : null);
    return [...acts].sort((a, b) => (b === first) - (a === first)).map((a) => `<span class="b ${a === first ? "cta" : ""}">${esc(a.label)}</span>`).join("");
  };
  const units = JSON.stringify(schema.sections).includes('"unit":true');
  return `<div class="pn"><div class="pgc">
    <div class="t">${esc(schema.title)}</div><div class="st">${esc(schema.subtitle || "")}</div>
    ${units ? `<div class="units"><div class="lb">Units</div><div class="seg"><span class="on">mm</span><span>cm</span><span>in</span><span>pt</span><span>pc</span></div></div>` : `<div class="units"></div>`}
    ${schema.sections.map((s, n) => `<div class="sec"><div class="sh"><span>${esc(s.title)}</span><i>${n ? "+" : "−"}</i></div>${n ? "" : `<div class="bd">${(s.fields || []).map((f) => field(f)).join("")}${s.actions && s.actions.length ? `<div class="bt">${buttons(s.actions)}</div>` : ""}</div>`}</div>`).join("")}
  </div><div class="sb">Ready.</div></div>`;
}

function plugBlock(i, p) {
  const [file, title, cat, summary, feats] = p;
  const n = pad(i + 1);
  const folder = pad(i + 1, 2) + "-" + file;
  return `
  <article class="pj" id="p${n}">
    <div class="top"><div class="lbl">(N°${n}) — ${esc(cat)}</div><a class="lk" href="${BASE}${file}.ccx">Download ${file}.ccx ↓</a></div>
    <h2>${esc(title)}</h2>
    <div class="cols">
      <dl class="mt">
        <div><dt>N°</dt><dd>${n} / ${pad(N)}</dd></div>
        <div><dt>Category</dt><dd>${esc(cat)}</dd></div>
        <div><dt>Platform</dt><dd>macOS · Windows</dd></div>
        <div><dt>Requires</dt><dd>InDesign 18.5+</dd></div>
        <div><dt>Menu</dt><dd>Plugins ▸ ${esc(title)}</dd></div>
        <div><dt>File</dt><dd><a href="${BASE}${file}.ccx" style="border-bottom:1px solid #000">${file}.ccx</a></dd></div>
        <div><dt>Source</dt><dd><a href="${SOURCE}${folder}" style="border-bottom:1px solid #000">GitHub →</a></dd></div>
      </dl>
      <figure class="fig">
        <div class="marks"><div class="stage">${sketch(i, p)}</div></div>
        <div class="cp"><span>Fig. ${n} — Panel</span><span>Plugins ▸ ${esc(title)}</span></div>
      </figure>
      <div class="txt">
        <h3>(About)</h3>
        <p>${esc(summary)}</p>
        <h3>(Features)</h3>
        <ol>${feats.map((f) => `<li>${esc(f)}</li>`).join("")}</ol>
      </div>
    </div>
  </article>`;
}

function pantoneNote() {
  const src = [
    ["Books", ".acb files, e.g. from Photoshop or Illustrator ▸ Presets ▸ Color Books"],
    ["Swatches", ".ase exports, e.g. from Pantone Connect or Adobe Color"],
    ["CSV", "name,#hex — name,r,g,b — or name,L,a,b"],
    ["Documents", "Pantone swatches already in an open InDesign file"],
  ];
  return `
  <article class="pj" id="pantone-library">
    <div class="top"><div class="lbl">(Note) — Pantone library</div><span class="lbl">Used by N°022 + N°023</span></div>
    <h2>Pantone library</h2>
    <div class="cols" style="grid-template-columns:minmax(0,1fr) 62mm">
      <div class="txt">
        <h3>(Why)</h3>
        <p>Pantone colour data is licensed by Pantone, so none is bundled with the plug-ins. Pantone Converter and Color Specs build a private library on your computer from the colour books you already own. Load it once; both panels remember it.</p>
        <h3>(How it matches)</h3>
        <p>Swatches that already are Pantone colours are always named exactly, without a library. Every other colour is matched to its nearest Pantone with CIEDE2000 (ΔE00) on D50 Lab values: under 2 is very close, over 6 is a different colour.</p>
      </div>
      <dl class="mt">
        ${src.map(([k, v]) => `<div><dt>${k}</dt><dd style="text-transform:none;font-weight:300;font-size:8pt">${v}</dd></div>`).join("")}
      </dl>
    </div>
  </article>`;
}

function plugPages() {
  let html = "";
  for (let i = 0; i < PLUGINS.length; i += 2) {
    const pageN = 4 + i / 2;
    html += `
<section class="pg">
  ${chrome({ n: pageN, label: "Plug-ins " + pad(i + 1) + "–" + pad(Math.min(i + 2, PLUGINS.length)) }, ["← Back to index"], "+" + pad(i + 1, 4) + ".00", "-" + pad(pageN, 4) + ".00", 3)}
  <div class="body">${plugBlock(i, PLUGINS[i])}${PLUGINS[i + 1] ? plugBlock(i + 1, PLUGINS[i + 1]) : pantoneNote()}</div>
</section>`;
  }
  return html;
}

function helpPage() {
  const faq = [
    ["No entry in the Plugins menu", "Check you are on InDesign 2023 (18.5) or later and restart it. In the Creative Cloud app, open Stock & Marketplace ▸ Plugins ▸ Manage plugins and make sure the plug-in is enabled."],
    ["“Open a document first.”", "Every tool except Color Harmony's preview works on an open document. Click into the document window and try again."],
    ["Marks missing from the PDF", "PrintMarks Pro draws its marks in the slug. Tick “Include slug area” in PDF Print Exporter or in InDesign's export dialog."],
    ["A folder picker on every export", "UXP plug-ins may only write where you allow them to. The picker is a security feature of the platform."],
    ["Arabic text or numbering looks wrong", "Right-to-left composition and Arabic-Indic numbers need InDesign's World-Ready / Middle-Eastern features. Use the Adobe World-Ready Paragraph Composer."],
    ["Something went wrong", "Use Edit ▸ Undo until the change is gone. The bar at the foot of the panel shows the error message."],
  ];
  return `
<section class="pg" id="help">
  ${chrome({ n: TOTAL_PAGES, label: "Help" }, ["Troubleshooting", "New Cairo → Worldwide"], "+0000.00", "+0000.00", 4)}
  <div class="body">
    <div class="row"><div class="lbl">(Help) — Troubleshooting</div><div class="lbl">06 questions</div></div>
    <h1 class="big">Help</h1>
    <div style="margin-top:9mm">${faq.map((q, i) => `<div class="qa"><span class="n">N°${pad(i + 1)}</span><h4>${esc(q[0])}</h4><p>${esc(q[1])}</p></div>`).join("")}</div>
    <a class="next" href="${BASE}indesign-plugins-all.zip" style="position:absolute;left:0;right:0;bottom:6mm">
      <div class="row"><span class="lbl">(Next) — Get the full set</span><span class="lk">indesign-plugins-all.zip ↓</span></div>
      <h2>Download all ${N} →</h2>
      <div class="row" style="margin-top:5mm"><span class="lbl">© ${YEAR} Ibrahim Said Kilany</span><span class="lbl">Free for personal &amp; commercial use · Not for resale</span></div>
    </a>
  </div>
</section>`;
}

const HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>InDesign Plug-ins — User Guide · Ibrahim Kilany</title><style>${CSS}</style></head>
<body>${coverPage()}${indexPage()}${installPage()}${plugPages()}${helpPage()}</body></html>`;

(async () => {
  const htmlPath = path.join(ROOT, "tools", ".guide.html");
  fs.writeFileSync(htmlPath, HTML);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + htmlPath, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: OUT, format: "A4", printBackground: true, preferCSSPageSize: true, tagged: true, outline: true });
  if (process.argv.includes("--png")) {
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.screenshot({ path: path.join(ROOT, "tools", ".guide-preview.png"), fullPage: true });
  }
  await browser.close();
  if (!process.argv.includes("--keep-html")) fs.unlinkSync(htmlPath);
  console.log("wrote " + OUT + " (" + TOTAL_PAGES + " pages)");
})().catch((e) => { console.error(e); process.exit(1); });
