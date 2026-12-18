/* Pantone Converter — Pantone ↔ CMYK / RGB / HEX / Lab, nearest-Pantone matching. */
const K = require("./lib.js");
const C = require("./color.js");
const { indesign } = K;

let matches = [];

/** Run with the active document when there is one (for profile-accurate conversion), else without. */
function maybeDoc(name, fn) {
  return () => {
    const doc = K.app.documents.length ? K.activeDoc() : null;
    return doc ? K.undoable(name, () => fn(doc)) : fn(null);
  };
}

function libStatus() {
  const lib = C.library();
  return lib && lib.colors.length ? lib.colors.length + " colours · " + lib.name : "No colour book loaded yet.";
}

function showLib() {
  K.list("libOut", [{ text: libStatus(), level: C.library() ? "ok" : "warn" }]);
}

/* ---------------- library ---------------- */

async function importBook(replace) {
  const r = await C.importLibraryFile(replace);
  showLib();
  return "Added " + r.added + " colours; library now holds " + r.total + ".";
}

async function harvest() {
  const doc = K.activeDoc();
  const lib = K.undoable("Read Pantone swatches", () => C.harvestDocument(doc, K.get("allSpots")));
  if (!lib.colors.length) throw new Error("No Pantone swatches in this document. Add some from Swatches ▸ New Color Swatch ▸ Color Mode (or Pantone Connect) first.");
  const r = await C.mergeLibrary(lib, doc.name, false);
  showLib();
  return "Added " + r.added + " swatch(es) from " + doc.name + "; library holds " + r.total + ".";
}

async function clearLib() {
  await C.saveLibrary({ name: "", sources: [], colors: [] });
  showLib();
  return "Library cleared.";
}

/* ---------------- colour → Pantone ---------------- */

function inputLab(doc) {
  const src = K.get("src");
  const v = String(K.get("value") || "").trim();
  if (src === "sel" || src === "swatch") {
    if (!doc) throw new Error("Open a document first.");
    let sw;
    if (src === "sel") {
      const it = K.selection()[0];
      if (!it) throw new Error("Select an object or text.");
      sw = it.fillColor;
    } else sw = doc.swatches.itemByName(K.get("swatch"));
    const d = C.describe(doc, sw);
    if (!d) throw new Error("The colour is None, a gradient or a mixed ink.");
    return { lab: d.lab, label: d.name + " " + d.hex };
  }
  const nums = v.split(/[\s,;/]+/).filter(Boolean).map(Number);
  if (src === "hex") return { lab: C.rgbToLab(C.hexToRgb(v)), label: C.rgbToHex(C.hexToRgb(v)) };
  if (src === "rgb") { if (nums.length < 3) throw new Error("Enter R G B, e.g. 30 111 217."); return { lab: C.rgbToLab(nums), label: "RGB " + nums.join(" ") }; }
  if (src === "lab") { if (nums.length < 3) throw new Error("Enter L a b, e.g. 47 12 -65."); return { lab: nums.slice(0, 3), label: "Lab " + nums.join(" ") }; }
  if (src === "cmyk") {
    if (nums.length < 4) throw new Error("Enter C M Y K, e.g. 100 60 0 0.");
    // through the document's CMYK profile when a document is open
    const lab = doc ? C.convertValues(doc, "CMYK", nums.slice(0, 4), "LAB") : C.rgbToLab(C.cmykToRgbNaive(nums));
    return { lab, label: "CMYK " + nums.join(" ") };
  }
  throw new Error("Choose an input.");
}

function findNearest(doc) {
  const { lab, label } = inputLab(doc);
  matches = C.nearest(lab, K.int("count"));
  K.list("matchOut", matches.map((m, i) => ({
    text: (i + 1) + ". " + m.name + "  ΔE " + K.round(m.dE, 2) + " (" + C.dEWord(m.dE) + ")   " + C.rgbToHex(C.labToRgb(m.lab)),
    swatch: C.rgbToHex(C.labToRgb(m.lab)), level: m.dE < 2 ? "ok" : m.dE < 4 ? "info" : "warn",
    onClick: () => { K.set("pms", m.name); K.status("“" + m.name + "” copied to the Pantone field below.", "ok"); },
  })));
  return "Nearest to " + label + ": " + matches[0].name + " (ΔE2000 " + K.round(matches[0].dE, 2) + "). Click a match to use it.";
}

/* ---------------- Pantone → values ---------------- */

function lookup(name) {
  if (!String(name || "").trim()) throw new Error("Type a Pantone name, e.g. 286 C, or click a match above.");
  const found = C.findByName(name);
  if (!found.length) throw new Error("“" + name + "” is not in the loaded library.");
  return found[0];
}

function pantoneValues(doc) {
  const q = String(K.get("pms") || "").trim();
  if (!q) throw new Error("Type a Pantone name, e.g. 286 C, or click a match above.");
  const found = C.findByName(q);
  if (!found.length) throw new Error("“" + q + "” is not in the loaded library.");
  const p = found[0];
  const rgb = doc ? C.convertValues(doc, "LAB", p.lab, "RGB") : C.labToRgb(p.lab);
  const cmyk = doc ? C.convertValues(doc, "LAB", p.lab, "CMYK") : null;
  const rows = [
    { text: p.name, level: "ok", swatch: C.rgbToHex(rgb) },
    { text: "HEX  " + C.rgbToHex(rgb), level: "info" },
    { text: "RGB  " + C.fmt(rgb), level: "info" },
    { text: "CMYK " + (cmyk ? C.fmt(cmyk) : "open a document to convert with its profile"), level: "info" },
    { text: "Lab  " + C.fmt(p.lab, 1), level: "info" },
  ];
  if (found.length > 1) rows.push({ text: (found.length - 1) + " more match(es): " + found.slice(1, 6).map((f) => f.name).join(", "), level: "warn" });
  K.list("valOut", rows);
  return p.name + " → HEX " + C.rgbToHex(rgb) + (cmyk ? " · CMYK " + C.fmt(cmyk) : "") + ". CMYK uses the document's colour settings.";
}

function addSwatch(doc, asSpot) {
  const p = lookup(K.get("pms"));
  let c = doc.colors.itemByName(p.name);
  if (!K.isValid(c)) {
    c = doc.colors.add();
    c.name = p.name;
  }
  c.model = asSpot ? indesign.ColorModel.SPOT : indesign.ColorModel.PROCESS;
  c.space = indesign.ColorSpace.LAB;
  c.colorValue = p.lab;
  if (!asSpot && K.get("processSpace") !== "LAB") c.space = indesign.ColorSpace[K.get("processSpace")];
  const sel = K.selectedItems();
  if (K.get("applySel") && sel.length) sel.forEach((it) => { try { it.fillColor = c; } catch (e) { /* ok */ } });
  return "Swatch “" + p.name + "” added as " + (asSpot ? "spot (Lab)" : "process " + K.get("processSpace")) + (K.get("applySel") && sel.length ? " and applied." : ".");
}

/* ---------------- document conversions ---------------- */

function pantoneSwatches(doc) {
  return K.toArray(doc.colors).filter((c) => { try { return /pantone/i.test(c.name) || (K.get("convAllSpots") && K.enumIs(c.model, indesign.ColorModel.SPOT)); } catch (e) { return false; } });
}

function toProcess(doc) {
  const target = K.get("convSpace");
  const list = pantoneSwatches(doc);
  if (!list.length) throw new Error("No Pantone swatches in this document.");
  const rows = [];
  list.forEach((c) => {
    const before = c.name;
    try {
      if (K.get("keepSpot")) {
        // keep the spot and add a process twin next to it
        const v = C.convert(doc, c, target);
        const twin = K.ensureColor(doc, before + " (" + target + ")", v.map((x) => K.round(x, 1)), { space: target === "RGB" ? "RGB" : undefined, update: true });
        if (target === "LAB") { twin.space = indesign.ColorSpace.LAB; twin.colorValue = v; }
        rows.push({ text: before + " → " + twin.name + "  " + C.fmt(v), level: "ok" });
      } else {
        c.model = indesign.ColorModel.PROCESS;
        c.space = indesign.ColorSpace[target];
        rows.push({ text: before + " → process " + target + "  " + C.fmt(c.colorValue), level: "ok" });
      }
    } catch (e) { rows.push({ text: before + ": " + e.message, level: "err" }); }
  });
  K.list("docOut", rows);
  return "Converted " + rows.filter((r) => r.level === "ok").length + " Pantone swatch(es) to " + target + ".";
}

function matchDocument(doc) {
  if (!C.library()) throw new Error("Load a Pantone colour book first.");
  const replace = K.get("replaceWithPms");
  const rows = [];
  K.toArray(doc.colors).forEach((c) => {
    try {
      if (K.PROTECTED_SWATCHES.indexOf(c.name) >= 0 || !c.name || ["Cyan", "Magenta", "Yellow"].indexOf(c.name) >= 0) return;
      if (/pantone/i.test(c.name)) return;
      const lab = C.convert(doc, c, "LAB");
      const m = C.nearest(lab, 1)[0];
      rows.push({ text: c.name + " ≈ " + m.name + "  ΔE " + K.round(m.dE, 2) + " (" + C.dEWord(m.dE) + ")", level: m.dE < 2 ? "ok" : m.dE < 4 ? "info" : "warn", swatch: C.rgbToHex(C.labToRgb(m.lab)) });
      if (replace && m.dE <= K.get("maxDE")) {
        let p = doc.colors.itemByName(m.name);
        if (!K.isValid(p)) { p = doc.colors.add(); p.name = m.name; p.model = indesign.ColorModel.SPOT; p.space = indesign.ColorSpace.LAB; p.colorValue = m.lab; }
        c.remove(p); // InDesign re-colours everything that used c with the Pantone swatch
      }
    } catch (e) { /* skip */ }
  });
  K.list("docOut", rows, "No process swatches to match.");
  return rows.length + " swatch(es) matched" + (replace ? "; those within ΔE " + K.get("maxDE") + " were replaced by Pantone spots." : ".");
}

K.startPanel(() => ({
  id: "pantone",
  title: "Pantone Converter",
  subtitle: "Pantone ↔ CMYK · RGB · HEX · Lab",
  onMount() { C.restoreLibrary().then(showLib); },
  sections: [
    {
      title: "Pantone library",
      hint: "Pantone colour data is licensed, so none is bundled. Load the books you own (.acb / .ase from Photoshop, Illustrator or Pantone Connect, or CSV), or read Pantone swatches from an open document. The library is saved on this computer.",
      fields: [
        { id: "allSpots", type: "checkbox", label: "When reading a document, include all spot colours", value: false },
        { id: "libOut", type: "output" },
      ],
      actions: [
        { label: "Add colour book…", noDoc: true, run: () => importBook(false) },
        { label: "From document", noDoc: true, run: harvest },
        { label: "Clear", noDoc: true, quiet: true, run: clearLib },
      ],
    },
    {
      title: "Colour → nearest Pantone",
      fields: [
        { type: "row", fields: [
          { id: "src", type: "select", label: "From", value: "hex", options: [["hex", "HEX"], ["rgb", "RGB"], ["cmyk", "CMYK"], ["lab", "Lab"], ["sel", "Selected object"], ["swatch", "Swatch"]] },
          { id: "count", type: "number", label: "Matches", value: 5, min: 1, max: 20 },
        ] },
        { id: "value", type: "text", label: "Value", value: "#1E6FD9", placeholder: "#1E6FD9 · 30 111 217 · 100 60 0 0" },
        { id: "swatch", type: "select", label: "Swatch (when From = Swatch)", options: () => K.toArray(K.app.activeDocument.swatches).map((s) => s.name) },
        { id: "matchOut", type: "output" },
      ],
      actions: [{ label: "Find Pantone", cta: true, noDoc: true, run: maybeDoc("Find Pantone", findNearest) }],
    },
    {
      title: "Pantone → values",
      fields: [
        { id: "pms", type: "text", label: "Pantone name", placeholder: "PANTONE 286 C" },
        { id: "valOut", type: "output" },
        { type: "row", fields: [
          { id: "processSpace", type: "select", label: "Process swatch as", value: "CMYK", options: [["CMYK", "CMYK"], ["RGB", "RGB"], ["LAB", "Lab"]] },
          { id: "applySel", type: "checkbox", label: "Apply to selection", value: true },
        ] },
      ],
      actions: [
        { label: "Convert", cta: true, noDoc: true, run: maybeDoc("Convert Pantone", pantoneValues) },
        { label: "Add as spot", run: (doc) => addSwatch(doc, true) },
        { label: "Add as process", run: (doc) => addSwatch(doc, false) },
      ],
    },
    {
      title: "Whole document",
      fields: [
        { type: "row", fields: [
          { id: "convSpace", type: "select", label: "Pantone swatches to", value: "CMYK", options: [["CMYK", "CMYK"], ["RGB", "RGB"], ["LAB", "Lab"]] },
          { id: "keepSpot", type: "checkbox", label: "Keep spots, add process twins", value: false },
        ] },
        { id: "convAllSpots", type: "checkbox", label: "Include non-Pantone spot colours", value: false },
        { type: "row", fields: [
          { id: "replaceWithPms", type: "checkbox", label: "Replace process swatches with Pantone", value: false },
          { id: "maxDE", type: "number", label: "Max ΔE", value: 2 },
        ] },
        { id: "docOut", type: "output" },
      ],
      actions: [
        { label: "Pantone → process", run: toProcess },
        { label: "Match swatches to Pantone", run: matchDocument },
      ],
    },
  ],
}));
