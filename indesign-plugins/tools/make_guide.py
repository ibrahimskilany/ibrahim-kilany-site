#!/usr/bin/env python3
"""Generate InDesign-Plugins-Guide.pdf: a user guide with clickable download links.

Usage:  python3 tools/make_guide.py [--base-url URL]
Requires: reportlab (pip install reportlab).
"""
import argparse
import os

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, KeepTogether, NextPageTemplate, PageBreak,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = "https://github.com/ibrahimskilany/ibrahim-kilany-site"
BRANCH = "claude/optimistic-curie-hsmbvj"
DEFAULT_BASE = REPO + "/raw/" + BRANCH + "/indesign-plugins/dist/"
SOURCE_BASE = REPO + "/tree/" + BRANCH + "/indesign-plugins/plugins/"

# ---------------------------------------------------------------- fonts
FONT, BOLD = "Helvetica", "Helvetica-Bold"
for reg, bold in (("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
                  ("/Library/Fonts/Arial Unicode.ttf", "/Library/Fonts/Arial Unicode.ttf"),
                  ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf")):
    if os.path.exists(reg) and os.path.exists(bold):
        pdfmetrics.registerFont(TTFont("GuideSans", reg))
        pdfmetrics.registerFont(TTFont("GuideSans-Bold", bold))
        pdfmetrics.registerFontFamily("GuideSans", normal="GuideSans", bold="GuideSans-Bold")
        FONT, BOLD = "GuideSans", "GuideSans-Bold"
        break

INK = colors.HexColor("#111827")
MUTED = colors.HexColor("#6B7280")
LINE = colors.HexColor("#E5E7EB")
ACCENT = colors.HexColor("#2D7FF9")

S = {
    "h1": ParagraphStyle("h1", fontName=BOLD, fontSize=30, leading=34, textColor=INK),
    "lead": ParagraphStyle("lead", fontName=FONT, fontSize=12.5, leading=18, textColor=MUTED),
    "h2": ParagraphStyle("h2", fontName=BOLD, fontSize=16, leading=20, textColor=INK, spaceBefore=6, spaceAfter=6),
    "h3": ParagraphStyle("h3", fontName=BOLD, fontSize=12.5, leading=16, textColor=INK),
    "body": ParagraphStyle("body", fontName=FONT, fontSize=9.5, leading=13.5, textColor=INK, alignment=TA_LEFT),
    "small": ParagraphStyle("small", fontName=FONT, fontSize=8, leading=11, textColor=MUTED),
    "tag": ParagraphStyle("tag", fontName=BOLD, fontSize=7.5, leading=9, textColor=colors.white),
    "btn": ParagraphStyle("btn", fontName=BOLD, fontSize=9, leading=11, textColor=colors.white, alignment=1),
    "code": ParagraphStyle("code", fontName="Courier", fontSize=7.2, leading=9.5, textColor=INK, backColor=colors.HexColor("#F3F4F6"), borderPadding=4),
    "toc": ParagraphStyle("toc", fontName=FONT, fontSize=9, leading=11.5, textColor=INK),
}

# file, title, category, colour, summary, features
PLUGINS = [
    ("layoutflow", "LayoutFlow", "Layout · horizontal & vertical", "#2D7FF9",
     "The layout workhorse. Turns documents between portrait (vertical) and landscape (horizontal) and rearranges objects along either axis.",
     ["Switch all pages portrait ↔ landscape; reposition or reflow frames and rotate margins",
      "Stack a selection horizontally or vertically with an exact gap and alignment",
      "Distribute evenly within the margins, page, bleed or selection",
      "Flow objects into rows (horizontal) or columns (vertical)",
      "Split pages into side-by-side or stacked bands of text / image frames",
      "Mirror a layout left ↔ right (for Arabic / RTL editions) or top ↕ bottom"]),
    ("gridforge", "GridForge", "Structures & grids", "#7B61FF",
     "Builds the underlying structure of a page: modular grids, baseline grids and classical proportion systems.",
     ["Modular grids: columns, rows, gutters and margins on a page, all pages or a parent page",
      "Lock rows to the baseline grid (Müller-Brockmann style)",
      "Baseline grid set from the top margin or page",
      "Rule of thirds, golden section, quarters, Fibonacci, 12-column grid",
      "Van de Graaf canon margins and non-printing diagonals",
      "Fill the grid with module frames; clear guides"]),
    ("printmarks-pro", "PrintMarks Pro", "Printing", "#E03E52",
     "Draws real printer's marks on a locked layer, so they print from any printer, RIP or PDF workflow.",
     ["Set bleed and slug in one click",
      "Crop, bleed and centre / fold marks with your own length, offset and weight",
      "Registration targets and CMYK + tint colour bars",
      "Page information (file, page, date, time) in the slug",
      "Diagonal proof stamp watermark, printable or not"]),
    ("preflight-inspector", "Preflight Inspector", "Printing", "#F59E0B",
     "A focused print preflight with click-to-locate results and a saved text report.",
     ["Missing / modified links, low effective ppi, RGB and Lab images",
      "Overset text, missing fonts, tiny text, hairlines, empty frames",
      "Non-CMYK swatches, spot plates and total ink limit",
      "Objects touching the trim but not reaching the bleed",
      "Text inside the safe zone; save the report as .txt"]),
    ("pdf-print-exporter", "PDF Print Exporter", "Printing", "#D92D20",
     "Press-ready PDFs from any preset, with your own marks, bleed and file naming.",
     ["Start from any PDF preset (PDF/X-1a, X-4, Press Quality…)",
      "Crop, bleed and registration marks, colour bars, page info, slug",
      "Page ranges, spreads, or one PDF per page",
      "Naming patterns with {name} {page} {preset} {date}",
      "Save your settings as a new PDF export preset"]),
    ("step-repeat-imposer", "Step & Repeat Imposer", "Printing", "#0EA58E",
     "Gangs business cards, labels, stickers and tickets onto a sheet.",
     ["Across × down with horizontal and vertical gaps",
      "Auto-fit: calculates the most copies that fit (and tells you if rotating fits more)",
      "Centre on the sheet or start at the margins; build on a new page",
      "Cut marks around the whole sheet"]),
    ("ink-manager", "Ink Manager", "Printing", "#00AEEF",
     "Makes swatches safe for offset and digital presses.",
     ["Swatch audit with colour chips, colour space, spot plates and ink totals",
      "Convert RGB / Lab swatches (and optionally spot) to CMYK process",
      "Fix swatches over the total ink limit (TAC) while keeping black",
      "Rich black builder; apply it to large black areas"]),
    ("bleed-extender", "Bleed Extender", "Printing", "#EC008C",
     "Ends white slivers at the trim by pushing edge objects into the bleed.",
     ["Detects images, fills and (optionally) text frames touching the trim",
      "Extends exactly to each page's bleed, respecting inside / outside on spreads",
      "Skips the spine of facing pages",
      "Re-fills images after extending; preview before changing anything"]),
    ("print-setup-studio", "Print Setup Studio", "Printing", "#475569",
     "Desktop and proof printing set up from one panel, with reusable presets.",
     ["Printer, paper size, orientation, scale to fit or custom %",
      "Copies, collate, reverse order, spreads, blank pages, thumbnails",
      "Crop / bleed / registration marks, colour bars, page info, bleed and slug",
      "Composite CMYK / RGB / grey or separations; text as black; simulate overprint",
      "Print with or without the dialog; load and save printer presets"]),
    ("typescale-studio", "TypeScale Studio", "Typography", "#10B981",
     "Builds a harmonious typographic hierarchy as ready-to-use paragraph styles.",
     ["Musical and golden-ratio scales from any body size",
      "H1–H6, Body, Caption and Small styles in their own style group",
      "Leading rounded to the baseline grid; space above headings in lines",
      "Optional fonts for body and headings; type specimen page"]),
    ("style-sweeper", "Style Sweeper", "Cleanup", "#64748B",
     "Cleans documents before hand-off or packaging.",
     ["Unused paragraph, character and object styles (keeps based-on parents)",
      "Unused swatches, empty layers and unused parent pages",
      "Scan first, then remove; empty style groups are cleaned too",
      "Clear local overrides in the selection or the whole document"]),
    ("typo-cleaner", "Typo Cleaner", "Typography", "#84CC16",
     "Fixes the typical mess of text pasted from Word, email or the web.",
     ["Double spaces, spaces before punctuation, leading / trailing spaces, empty paragraphs",
      "Smart quotes and apostrophes, em / en dashes, ellipses",
      "No-break spaces between numbers and units; Arabic commas",
      "Custom GREP find / change; preview counts before changing"]),
    ("placeholder-kit", "Placeholder Kit", "Mock-ups", "#737373",
     "Fast mock-ups with realistic dummy content.",
     ["Placeholder text in English, Arabic (right-to-left), Latin and French",
      "Fills a frame exactly, with no overset",
      "Grey image placeholders with a cross and size / ratio / pixel label",
      "Remove all placeholder marks in one click"]),
    ("image-fitter", "Image Fitter", "Images", "#F97316",
     "Fits and sizes placed images in bulk.",
     ["Fill, fit, content-aware fit, centre, frame to content",
      "Reference point and Auto-Fit for frames you resize later",
      "Effective-ppi report with click-to-locate",
      "Scale images to a target resolution, or reset to 100%"]),
    ("table-styler", "Table Styler", "Tables", "#06B6D4",
     "Turns plain tables into readable, consistent ones.",
     ["Tab / comma / semicolon text → table",
      "Header rows with fill, bold and white text",
      "Zebra stripes, rules, vertical rules and cell insets",
      "Equal column widths that fill the frame; one table or all"]),
    ("folio-numbering", "Folio & Sections", "Pages", "#8B5CF6",
     "Page numbering done properly, on parent pages.",
     ["Inside, outside or centred numbers at the top or bottom",
      "Running heads with the section marker; ‘3 / 24’ totals",
      "Your own paragraph style and distance from the margin",
      "Sections with start number, roman / letter numbering, prefix and marker"]),
    ("color-harmony", "Color Harmony", "Colour", "#F43F5E",
     "Colour palettes from colour theory, straight into the Swatches panel.",
     ["Complementary, split, triadic, tetradic, analogous, monochrome, tints, shades",
      "Start from a hex code or the selected object's fill",
      "CMYK (via InDesign colour management) or RGB swatches",
      "Grouped in a colour group, with live preview chips"]),
    ("layer-commander", "Layer Commander", "Layers", "#3B82F6",
     "Layer templates and quick layer actions.",
     ["Templates: print, editorial, packaging (dieline + varnish spots), bilingual Arabic / English, UI",
      "Move the selection to a layer",
      "Solo, show all, lock others, unlock all",
      "Layer overview with item counts; merge layers"]),
    ("smart-captions", "Smart Captions", "Images", "#EAB308",
     "Captions and credits written from image file names and metadata.",
     ["Templates with {n} {name} {title} {description} {author} {copyright} {ppi}",
      "Reads XMP from Photoshop, Lightroom and Bridge",
      "Below, above, left or right; auto height; figure numbering in reading order",
      "Group with the image or keep on a Captions layer"]),
    ("qr-code-studio", "QR Code Studio", "Printing", "#111827",
     "Native, vector QR codes that print crisply at any size.",
     ["Website, text, email, phone, SMS, Wi-Fi and contact card (vCard)",
      "Any swatch colour; place at page centre, corner or into a frame",
      "Batch: one code per line, laid out in a grid with labels"]),
]


def link_button(text, url, color, width):
    p = Paragraph('<link href="%s" color="white">%s</link>' % (url, text), S["btn"])
    t = Table([[p]], colWidths=[width], rowHeights=[8 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), color),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ROUNDEDCORNERS", [4, 4, 4, 4]),
    ]))
    return t


def plugin_card(i, p, base):
    file, title, cat, hexcol, summary, feats = p
    col = colors.HexColor(hexcol)
    url = base + file + ".ccx"
    folder = "%02d-%s" % (i + 1, file)
    head = Table([[
        Paragraph("<b>%02d</b>" % (i + 1), ParagraphStyle("n", parent=S["h3"], fontSize=10.5, textColor=colors.white, alignment=1)),
        Paragraph('<a name="p%d"/>%s' % (i + 1, title), S["h3"]),
        Paragraph(cat.upper(), ParagraphStyle("c", parent=S["small"], alignment=2, textColor=col, fontName=BOLD)),
    ]], colWidths=[12 * mm, 93 * mm, 65 * mm])
    head.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, 0), col),
        ("LEFTPADDING", (0, 0), (0, 0), 0),
        ("RIGHTPADDING", (0, 0), (0, 0), 0),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (1, 0), (1, 0), 8),
        ("ROUNDEDCORNERS", [3, 3, 3, 3]),
    ]))
    left = [Paragraph(summary, S["body"]), Spacer(1, 3)] + [Paragraph(f, ParagraphStyle("b", parent=S["body"], leftIndent=9, bulletIndent=0, spaceAfter=1.5), bulletText="•") for f in feats]
    right = [
        link_button("Download .ccx", url, col, 48 * mm),
        Spacer(1, 3),
        Paragraph('<link href="%s" color="#2D7FF9">View source code</link>' % (SOURCE_BASE + folder), ParagraphStyle("s", parent=S["small"], alignment=1)),
        Spacer(1, 2),
        Paragraph("Plugins ▸ " + title, ParagraphStyle("s2", parent=S["small"], alignment=1)),
    ]
    body = Table([[left, right]], colWidths=[118 * mm, 52 * mm])
    body.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (0, 0), 0), ("TOPPADDING", (0, 0), (-1, -1), 5)]))
    return KeepTogether([head, body, Spacer(1, 4), Table([[""]], colWidths=[170 * mm], rowHeights=[0.6], style=[("LINEABOVE", (0, 0), (-1, -1), 0.5, LINE)]), Spacer(1, 6)])


def on_page(canvas, doc):
    canvas.saveState()
    canvas.setFont(FONT, 7.5)
    canvas.setFillColor(MUTED)
    canvas.drawString(20 * mm, 12 * mm, "InDesign Plug-in Collection: user guide")
    canvas.drawRightString(190 * mm, 12 * mm, "Page %d" % doc.page)
    canvas.setStrokeColor(LINE)
    canvas.line(20 * mm, 15 * mm, 190 * mm, 15 * mm)
    canvas.restoreState()


def on_cover(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(INK)
    canvas.rect(0, h - 95 * mm, w, 95 * mm, stroke=0, fill=1)
    # colour strip: one block per plug-in
    bw = w / len(PLUGINS)
    for i, p in enumerate(PLUGINS):
        canvas.setFillColor(colors.HexColor(p[3]))
        canvas.rect(i * bw, h - 99 * mm, bw + 0.5, 4 * mm, stroke=0, fill=1)
    canvas.setFillColor(colors.white)
    canvas.setFont(BOLD, 34)
    canvas.drawString(20 * mm, h - 45 * mm, "20 InDesign Plug-ins")
    canvas.setFont(FONT, 14)
    canvas.drawString(20 * mm, h - 56 * mm, "Layout · Grids · Printing · Typography · Images · Colour")
    canvas.setFont(FONT, 10)
    canvas.setFillColor(colors.HexColor("#9CA3AF"))
    canvas.drawString(20 * mm, h - 66 * mm, "UXP plug-ins for Adobe InDesign 2023 (v18.5) and later, on macOS and Windows")
    canvas.restoreState()
    on_page(canvas, doc)


def build(out, base):
    doc = BaseDocTemplate(out, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm, bottomMargin=20 * mm,
                          title="InDesign Plug-in Collection: User Guide", author="Ibrahim Kilany",
                          subject="20 UXP plug-ins for Adobe InDesign (macOS & Windows)")
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="f")
    cover_frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height - 92 * mm, id="c")
    doc.addPageTemplates([PageTemplate("cover", [cover_frame], onPage=on_cover), PageTemplate("page", [frame], onPage=on_page)])

    st = [NextPageTemplate("page")]
    st.append(Paragraph("Twenty plug-ins that each do a different job: from horizontal and vertical layouts and grid systems to "
                        "press-ready printing. Each one opens as a panel inside InDesign. Every action is a single undo step, "
                        "and measurements follow the unit you choose in the panel.", S["lead"]))
    st.append(Spacer(1, 8))
    st.append(Table([[link_button("Download all 20 (zip)", base + "indesign-plugins-all.zip", ACCENT, 70 * mm),
                      link_button("Source code on GitHub", REPO + "/tree/" + BRANCH + "/indesign-plugins", INK, 70 * mm)]],
                    colWidths=[85 * mm, 85 * mm], style=[("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    st.append(Spacer(1, 4))
    st.append(Paragraph("Contents", S["h2"]))
    rows = []
    for i, p in enumerate(PLUGINS):
        rows.append([
            Paragraph('<link href="#p%d" color="#111827"><b>%02d</b>  %s</link>' % (i + 1, i + 1, p[1]), S["toc"]),
            Paragraph(p[2], ParagraphStyle("tc", parent=S["small"], textColor=colors.HexColor(p[3]))),
            Paragraph('<link href="%s" color="#2D7FF9">Download</link>' % (base + p[0] + ".ccx"), ParagraphStyle("td", parent=S["small"], alignment=2)),
        ])
    toc = Table(rows, colWidths=[75 * mm, 65 * mm, 30 * mm])
    toc.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("TOPPADDING", (0, 0), (-1, -1), 1.6), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.6), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    st.append(toc)

    # install page
    st.append(PageBreak())
    st.append(Paragraph("Installing", S["h2"]))
    steps = [
        ("1  Download", "Click a <b>Download</b> button in this guide. You get a <b>.ccx</b> file, the standard package for InDesign plug-ins on both macOS and Windows."),
        ("2  Double-click", "Double-click the .ccx file. The <b>Creative Cloud desktop app</b> opens and installs it. These plug-ins are not from the Adobe marketplace, so confirm the third-party warning."),
        ("3  Restart InDesign", "Quit and reopen InDesign (2023 / v18.5 or newer)."),
        ("4  Open the panel", "Choose <b>Plugins ▸ plug-in name</b> from the menu bar. Dock the panel wherever you like; it remembers your settings."),
    ]
    for t, d in steps:
        st.append(Table([[Paragraph("<b>%s</b>" % t, S["body"]), Paragraph(d, S["body"])]], colWidths=[38 * mm, 132 * mm],
                        style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("BOTTOMPADDING", (0, 0), (-1, -1), 6), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    st.append(Spacer(1, 10))
    st.append(Paragraph("If double-clicking does nothing", S["h3"]))
    st.append(Spacer(1, 4))
    st.append(Paragraph("Install from the command line with Adobe's own installer:", S["body"]))
    st.append(Spacer(1, 4))
    st.append(Paragraph("<b>macOS (Terminal)</b>", S["small"]))
    st.append(Spacer(1, 5))
    st.append(Paragraph('"/Library/Application Support/Adobe/Adobe Desktop Common/RemoteComponents/UPI/<br/>'
                        'UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent.app/Contents/MacOS/<br/>'
                        'UnifiedPluginInstallerAgent" --install ~/Downloads/layoutflow.ccx', S["code"]))
    st.append(Spacer(1, 6))
    st.append(Paragraph("<b>Windows (Command Prompt)</b>", S["small"]))
    st.append(Spacer(1, 5))
    st.append(Paragraph('"C:\\Program Files\\Common Files\\Adobe\\Adobe Desktop Common\\RemoteComponents\\UPI\\<br/>'
                        'UnifiedPluginInstallerAgent\\UnifiedPluginInstallerAgent.exe" /install %USERPROFILE%\\Downloads\\layoutflow.ccx', S["code"]))
    st.append(Spacer(1, 8))
    st.append(Paragraph("<b>For developers:</b> install the free <b>UXP Developer Tool</b> from the Creative Cloud app, choose "
                        "<b>Add Plugin</b>, select the plug-in's <i>manifest.json</i> and press <b>Load</b>.", S["body"]))
    st.append(Spacer(1, 10))
    st.append(Paragraph("Using the panels", S["h3"]))
    st.append(Spacer(1, 4))
    for t in ["Open a document first: most buttons act on the active document, page or selection.",
              "Choose <b>mm, cm, in, pt or pc</b> in the Units menu at the top of a panel. It is independent of the document's rulers.",
              "Every button is one step in <b>Edit ▸ Undo</b>.",
              "Lists of results (preflight, swatches, layers, images) are clickable and jump to the object.",
              "Marks, stamps and placeholders go on their own layers, so you can hide, lock or delete them in one go.",
              "The status line at the bottom of each panel reports what happened, or what to fix."]:
        st.append(Paragraph(t, ParagraphStyle("u", parent=S["body"], leftIndent=9, spaceAfter=2), bulletText="•"))

    # plug-ins
    st.append(PageBreak())
    st.append(Paragraph("The plug-ins", S["h2"]))
    st.append(Spacer(1, 2))
    for i, p in enumerate(PLUGINS):
        st.append(plugin_card(i, p, base))

    # troubleshooting
    st.append(PageBreak())
    st.append(Paragraph("Troubleshooting", S["h2"]))
    faq = [
        ("The Plugins menu does not show the plug-in", "Check you are on InDesign 2023 (18.5) or later, then restart InDesign. In the Creative Cloud app, open <b>Stock &amp; Marketplace ▸ Plugins ▸ Manage plugins</b> and make sure it is enabled."),
        ("“Open a document first.”", "Every tool except Color Harmony's preview works on an open document. Click into the document window and try again."),
        ("Printer's marks don't appear in the PDF", "PrintMarks Pro draws its marks in the slug. Tick <b>Include slug area</b> in PDF Print Exporter or in InDesign's Export dialog."),
        ("Export asks for a folder every time", "UXP plug-ins may only write where you allow them to, so the folder picker is a security feature of the platform."),
        ("Arabic placeholder text or Arabic page numbers look wrong", "Right-to-left composition and Arabic-Indic numbering need the Middle-Eastern / World-Ready features of InDesign. Turn on the Adobe World-Ready Paragraph Composer for the text."),
        ("Something went wrong", "Use <b>Edit ▸ Undo</b> once to reverse the whole action. The status line shows the error message."),
    ]
    for q, a in faq:
        st.append(KeepTogether([Paragraph(q, S["h3"]), Spacer(1, 2), Paragraph(a, S["body"]), Spacer(1, 8)]))
    st.append(Spacer(1, 6))
    st.append(link_button("Download all 20 plug-ins (zip)", base + "indesign-plugins-all.zip", ACCENT, 80 * mm))
    doc.build(st)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default=DEFAULT_BASE, help="where the .ccx files are downloaded from (ends with /)")
    ap.add_argument("--out", default=os.path.join(ROOT, "InDesign-Plugins-Guide.pdf"))
    a = ap.parse_args()
    build(a.out, a.base_url)
    print("wrote", a.out)
