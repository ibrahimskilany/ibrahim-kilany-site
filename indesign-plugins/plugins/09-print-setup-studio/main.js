/* Print Setup Studio — configure, save and send desktop / proof prints. */
const K = require("./lib.js");
const { indesign, app } = K;

function printerPresetNames() {
  return K.toArray(app.printerPresets).map((p) => p.name);
}

function printerNames() {
  const names = [["", "(current printer)"]];
  try {
    const doc = app.activeDocument;
    const list = doc.printPreferences.printerList;
    K.toArray(list).forEach((n) => names.push([String(n), String(n)]));
  } catch (e) { /* not available on this version */ }
  return names;
}

function apply(doc) {
  const pp = doc.printPreferences;
  const set = (k, v) => { try { pp[k] = v; return true; } catch (e) { console.warn("print pref " + k, e); return false; } };
  const warn = [];

  const printer = K.get("printer");
  if (printer) set("printer", printer);

  const paper = K.get("paper");
  if (paper === "driver") set("paperSize", indesign.PaperSizes.DEFINED_BY_DRIVER);
  else if (!set("paperSize", paper)) warn.push("paper size " + paper + " is not offered by this printer");

  const orient = { portrait: "PORTRAIT", landscape: "LANDSCAPE", rlandscape: "REVERSE_LANDSCAPE", rportrait: "REVERSE_PORTRAIT" }[K.get("orientation")];
  set("printPageOrientation", indesign.PrintPageOrientation[orient]);

  set("copies", Math.max(1, K.int("copies")));
  set("collating", K.get("collate"));
  set("reverseOrder", K.get("reverse"));
  set("printSpreads", K.get("spreads"));
  set("printBlankPages", K.get("blank"));
  set("printNonprinting", K.get("nonprinting"));
  const range = String(K.get("range") || "").trim();
  set("pageRange", range ? range : indesign.PageRange.ALL_PAGES);

  const scale = K.get("scale");
  if (scale === "fit") set("scaleMode", indesign.ScaleModes.SCALE_TO_FIT);
  else {
    set("scaleMode", indesign.ScaleModes.SCALE_WIDTH_HEIGHT);
    const pct = scale === "custom" ? K.get("scalePct") : 100;
    set("scaleWidth", pct);
    set("scaleHeight", pct);
    set("scaleProportional", true);
  }
  if (K.get("thumbs") !== "off") {
    set("thumbnails", true);
    set("thumbnailsPerPage", indesign.ThumbsPerPage["K" + K.get("thumbs").replace("x", "X")] || indesign.ThumbsPerPage.K2X2);
  } else set("thumbnails", false);

  set("cropMarks", K.get("crop"));
  set("bleedMarks", K.get("bleedMarks"));
  set("registrationMarks", K.get("reg"));
  set("colorBars", K.get("bars"));
  set("pageInformationMarks", K.get("info"));
  set("markOffset", K.len("markOffset"));
  set("useDocumentBleedToPrint", K.get("useBleed"));
  set("includeSlugToPrint", K.get("slug"));

  const mode = { cmyk: "COMPOSITE_CMYK", gray: "COMPOSITE_GRAY", rgb: "COMPOSITE_RGB", leave: "COMPOSITE_LEAVE_UNCHANGED", seps: "SEPARATIONS" }[K.get("color")];
  if (!set("colorOutput", indesign.ColorOutputModes[mode])) warn.push("colour mode is not supported by this printer");
  set("textAsBlack", K.get("textBlack"));
  set("simulateOverprint", K.get("overprint"));

  return "Print settings applied" + (warn.length ? " (note: " + warn.join("; ") + ")" : "") + ".";
}

function loadPreset(doc) {
  const name = K.get("preset");
  if (!name) throw new Error("No printer preset chosen.");
  doc.printPreferences.activePrinterPreset = name;
  return "Loaded printer preset “" + name + "”.";
}

function savePreset(doc) {
  apply(doc);
  const name = String(K.get("newPreset") || "").trim();
  if (!name) throw new Error("Enter a preset name.");
  let p = app.printerPresets.itemByName(name);
  if (!K.isValid(p)) { p = app.printerPresets.add(); p.name = name; }
  const pp = doc.printPreferences;
  ["printer", "paperSize", "printPageOrientation", "copies", "collating", "reverseOrder", "printSpreads", "printBlankPages", "printNonprinting",
    "scaleMode", "scaleWidth", "scaleHeight", "thumbnails", "thumbnailsPerPage", "cropMarks", "bleedMarks", "registrationMarks", "colorBars",
    "pageInformationMarks", "markOffset", "useDocumentBleedToPrint", "includeSlugToPrint", "colorOutput", "textAsBlack", "simulateOverprint"].forEach((k) => {
    try { p[k] = pp[k]; } catch (e) { /* ok */ }
  });
  K.refreshSelects();
  return "Saved printer preset “" + name + "” (available in File › Print Presets).";
}

function printNow(doc, dialog) {
  apply(doc);
  doc.print(dialog);
  return dialog ? "Print dialog closed." : "Sent to the printer.";
}

K.startPanel(() => ({
  id: "printsetup",
  title: "Print Setup Studio",
  subtitle: "Proofs, desktop prints & printer presets",
  sections: [
    {
      title: "Printer & paper",
      fields: [
        { id: "printer", type: "select", label: "Printer", value: "", options: printerNames },
        { type: "row", fields: [
          { id: "paper", type: "select", label: "Paper", value: "driver", options: [["driver", "Defined by driver"], ["A4", "A4"], ["A3", "A3"], ["Letter", "Letter"], ["Legal", "Legal"], ["Tabloid", "Tabloid"], ["SRA3", "SRA3"]] },
          { id: "orientation", type: "select", label: "Orientation", value: "portrait", options: [["portrait", "Portrait"], ["landscape", "Landscape"], ["rportrait", "Rev. portrait"], ["rlandscape", "Rev. landscape"]] },
        ] },
        { type: "row", fields: [
          { id: "scale", type: "select", label: "Scale", value: "100", options: [["100", "100%"], ["fit", "Scale to fit"], ["custom", "Custom"]] },
          { id: "scalePct", type: "number", label: "Custom %", value: 100 },
        ] },
        { id: "thumbs", type: "select", label: "Thumbnails", value: "off", options: [["off", "Off"], ["1x2", "1 × 2"], ["2x2", "2 × 2"], ["3x3", "3 × 3"], ["4x4", "4 × 4"]] },
      ],
    },
    {
      title: "Pages",
      fields: [
        { type: "row", fields: [
          { id: "copies", type: "number", label: "Copies", value: 1, min: 1 },
          { id: "range", type: "text", label: "Range (blank = all)", placeholder: "1-3, 5" },
        ] },
        { id: "collate", type: "checkbox", label: "Collate", value: true },
        { id: "reverse", type: "checkbox", label: "Reverse order", value: false },
        { id: "spreads", type: "checkbox", label: "Print spreads", value: false },
        { id: "blank", type: "checkbox", label: "Print blank pages", value: false },
        { id: "nonprinting", type: "checkbox", label: "Print non-printing objects", value: false },
      ],
    },
    {
      title: "Marks & bleed",
      fields: [
        { id: "crop", type: "checkbox", label: "Crop marks", value: true },
        { id: "bleedMarks", type: "checkbox", label: "Bleed marks", value: false },
        { id: "reg", type: "checkbox", label: "Registration marks", value: false },
        { id: "bars", type: "checkbox", label: "Colour bars", value: false },
        { id: "info", type: "checkbox", label: "Page information", value: true },
        { id: "markOffset", type: "number", label: "Mark offset", unit: true, value: 3 },
        { id: "useBleed", type: "checkbox", label: "Use document bleed", value: true },
        { id: "slug", type: "checkbox", label: "Include slug", value: false },
      ],
    },
    {
      title: "Colour",
      fields: [
        { id: "color", type: "select", label: "Output", value: "cmyk", options: [["cmyk", "Composite CMYK"], ["rgb", "Composite RGB"], ["gray", "Composite grey"], ["leave", "Leave unchanged"], ["seps", "Separations (PostScript)"]] },
        { id: "textBlack", type: "checkbox", label: "Print all text as black", value: false },
        { id: "overprint", type: "checkbox", label: "Simulate overprint", value: false },
      ],
      actions: [
        { label: "Apply settings", readOnly: true, run: apply },
        { label: "Print…", cta: true, readOnly: true, run: (doc) => printNow(doc, true) },
        { label: "Print now", readOnly: true, run: (doc) => printNow(doc, false) },
      ],
    },
    {
      title: "Printer presets",
      fields: [
        { id: "preset", type: "select", label: "Load preset", options: printerPresetNames },
        { id: "newPreset", type: "text", label: "Save current settings as", placeholder: "Office proof A4 — marks" },
      ],
      actions: [
        { label: "Load", readOnly: true, run: loadPreset },
        { label: "Save preset", readOnly: true, run: savePreset },
      ],
    },
  ],
}));
