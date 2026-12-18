/* PDF Print Exporter — press-ready PDF export with marks, bleed and naming. */
const K = require("./lib.js");
const { indesign, app } = K;

// Properties shared by PDF presets and app.pdfExportPreferences.
const PRESET_KEYS = [
  "acrobatCompatibility", "standardsCompliance", "pdfXProfile", "pdfColorSpace", "pdfDestinationProfile",
  "includeICCProfiles", "outputCondition", "outputConditionIdentifier",
  "colorBitmapSampling", "colorBitmapSamplingDPI", "colorBitmapCompression", "colorBitmapQuality", "thresholdToCompressColor",
  "grayscaleBitmapSampling", "grayscaleBitmapSamplingDPI", "grayscaleBitmapCompression", "grayscaleBitmapQuality", "thresholdToCompressGray",
  "monochromeBitmapSampling", "monochromeBitmapSamplingDPI", "monochromeBitmapCompression", "thresholdToCompressMonochrome",
  "compressionType", "compressTextAndLineArt", "cropImagesToFrames", "subsetFontsBelow", "optimizePDF",
  "simulateOverprint", "exportGuidesAndGrids", "exportLayers", "exportNonprintingObjects", "generateThumbnails",
  "includeBookmarks", "includeHyperlinks", "includeStructure", "omitBitmaps", "omitEPS", "omitPDF",
  "pdfMarkType", "printerMarkWeight", "pageMarksOffset",
];

function presetNames() {
  return K.toArray(app.pdfExportPresets).map((p) => p.name);
}

function applyPreset(prefs, preset) {
  PRESET_KEYS.forEach((k) => {
    try { prefs[k] = preset[k]; } catch (e) { /* not supported in this version */ }
  });
}

function applyOptions(prefs) {
  const set = (k, v) => { try { prefs[k] = v; } catch (e) { console.warn("Could not set " + k); } };
  set("useDocumentBleedWithPDF", K.get("useBleed"));
  set("cropMarks", K.get("crop"));
  set("bleedMarks", K.get("bleedMarks"));
  set("registrationMarks", K.get("reg"));
  set("colorBars", K.get("bars"));
  set("pageInformationMarks", K.get("info"));
  set("includeSlugWithPDF", K.get("slug"));
  set("exportReaderSpreads", K.get("spreads"));
  set("viewPDF", K.get("open"));
  if (K.get("crop") || K.get("reg") || K.get("bars") || K.get("info")) set("pageMarksOffset", K.len("markOffset") + "pt");
}

function fileName(pattern, doc, extra) {
  const base = doc.name.replace(/\.indd$/i, "");
  const d = new Date();
  const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const name = (pattern || "{name}")
    .replace(/\{name\}/g, base)
    .replace(/\{page\}/g, extra.page || "")
    .replace(/\{preset\}/g, String(extra.preset || "").replace(/[\[\]]/g, ""))
    .replace(/\{date\}/g, date);
  return K.safeFileName(name) + ".pdf";
}

async function exportPdf(doc) {
  const presetName = K.get("preset");
  const preset = app.pdfExportPresets.itemByName(presetName);
  if (!K.isValid(preset)) throw new Error("Choose a PDF preset.");
  const folder = await K.pickFolder();
  const prefs = app.pdfExportPreferences;
  applyPreset(prefs, preset);
  applyOptions(prefs);

  const pattern = K.get("pattern");
  const range = String(K.get("range") || "").trim();
  let count = 0;

  if (K.get("perPage")) {
    try { prefs.exportReaderSpreads = false; } catch (e) { /* ok */ }
    const pages = K.toArray(doc.pages);
    for (let i = 0; i < pages.length; i++) {
      prefs.pageRange = "+" + (i + 1);
      const name = fileName(pattern.indexOf("{page}") >= 0 ? pattern : pattern + "_{page}", doc, { page: pages[i].name, preset: presetName });
      await doExport(doc, folder, name);
      count++;
    }
  } else {
    prefs.pageRange = range ? range : indesign.PageRange.ALL_PAGES;
    await doExport(doc, folder, fileName(pattern, doc, { page: range || "all", preset: presetName }));
    count = 1;
  }
  return "Exported " + count + " PDF" + (count > 1 ? "s" : "") + " to " + (folder.nativePath || folder.name) + ".";
}

async function doExport(doc, folder, name) {
  const path = K.joinPath(folder, name);
  try {
    doc.exportFile(indesign.ExportFormat.PDF_TYPE, path, false);
  } catch (e) {
    // fall back to a UXP file entry for hosts that do not take a path string
    const entry = await folder.createFile(name, { overwrite: true });
    doc.exportFile(indesign.ExportFormat.PDF_TYPE, entry, false);
  }
}

function savePreset() {
  const name = String(K.get("newPreset") || "").trim();
  if (!name) throw new Error("Enter a name for the new preset.");
  const base = app.pdfExportPresets.itemByName(K.get("preset"));
  const prefs = app.pdfExportPreferences;
  if (K.isValid(base)) applyPreset(prefs, base);
  applyOptions(prefs);
  let p = app.pdfExportPresets.itemByName(name);
  if (!K.isValid(p)) { p = app.pdfExportPresets.add(); p.name = name; }
  PRESET_KEYS.concat(["useDocumentBleedWithPDF", "cropMarks", "bleedMarks", "registrationMarks", "colorBars", "pageInformationMarks", "includeSlugWithPDF", "exportReaderSpreads"]).forEach((k) => {
    try { p[k] = prefs[k]; } catch (e) { /* ok */ }
  });
  K.refreshSelects();
  K.set("preset", name);
  return "Saved preset “" + name + "”.";
}

K.startPanel(() => ({
  id: "pdfexport",
  title: "PDF Print Exporter",
  subtitle: "Press-ready PDFs in one click",
  sections: [
    {
      title: "Preset",
      fields: [
        { id: "preset", type: "select", label: "Base PDF preset", value: "[PDF/X-4:2008]", options: presetNames },
        { type: "row", fields: [
          { id: "range", type: "text", label: "Pages (blank = all)", placeholder: "e.g. 1-4, 7" },
          { id: "spreads", type: "checkbox", label: "Spreads", value: false },
        ] },
        { id: "perPage", type: "checkbox", label: "One PDF per page", value: false },
        { id: "pattern", type: "text", label: "File name ({name} {page} {preset} {date})", value: "{name}_{preset}_{date}" },
        { id: "open", type: "checkbox", label: "Open PDF after export", value: false },
      ],
    },
    {
      title: "Marks & bleed",
      fields: [
        { id: "useBleed", type: "checkbox", label: "Use document bleed", value: true },
        { id: "slug", type: "checkbox", label: "Include slug area", value: false },
        { id: "crop", type: "checkbox", label: "Crop marks", value: true },
        { id: "bleedMarks", type: "checkbox", label: "Bleed marks", value: false },
        { id: "reg", type: "checkbox", label: "Registration marks", value: false },
        { id: "bars", type: "checkbox", label: "Colour bars", value: false },
        { id: "info", type: "checkbox", label: "Page information", value: false },
        { id: "markOffset", type: "number", label: "Mark offset", unit: true, value: 3 },
      ],
      actions: [{ label: "Export PDF…", cta: true, async: true, run: exportPdf }],
    },
    {
      title: "Save as preset",
      fields: [{ id: "newPreset", type: "text", label: "New preset name", placeholder: "Press — X-4 with marks" }],
      actions: [{ label: "Save preset", noDoc: true, run: savePreset }],
    },
  ],
}));
