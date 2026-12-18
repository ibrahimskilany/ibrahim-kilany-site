/* Color Specs — auto-fill colour codes (HEX, RGB, CMYK, Lab) with or without Pantone. */
const K = require("./lib.js");
const C = require("./color.js");
const { indesign } = K;

const LAYER = "Color Specs";
const KEY_FOR = "colorSpecFor";
const KEY_TPL = "colorSpecTemplate";
const TOKENS = ["name", "hex", "rgb", "cmyk", "lab", "pantone", "pantone-de", "r", "g", "b", "c", "m", "y", "k"];

function paraStyles() {
  try { return [["", "(7 pt default)"]].concat(K.toArray(K.app.activeDocument.allParagraphStyles).map((s) => [s.name, s.name])); } catch (e) { return [["", "(7 pt default)"]]; }
}

/** Pantone reference for a colour: exact when the swatch is Pantone, else nearest from the library. */
function pantoneFor(d) {
  const mode = K.get("pms");
  if (mode === "off") return null;
  if (d.pantone) return { name: d.pantone + (d.tint < 100 ? " " + Math.round(d.tint) + "%" : ""), exact: true };
  if (mode === "exact") return null;
  if (!C.library() || !C.library().colors.length) return { name: "— (load a Pantone book)", exact: false, missing: true };
  const m = C.nearest(d.lab, 1)[0];
  return { name: m.name, exact: false, dE: m.dE };
}

function values(d) {
  const p = pantoneFor(d);
  const cm = d.cmyk ? d.cmyk.map((v) => Math.round(v)) : null;
  const rgb = d.rgb.map((v) => Math.round(v));
  const approx = p && !p.exact && !p.missing ? (K.get("approx") ? "≈ " : "") : "";
  return {
    name: d.name,
    hex: d.hex,
    rgb: rgb.join(" "),
    cmyk: cm ? cm.join(" ") : "—",
    lab: d.lab.map((v) => Math.round(v)).join(" "),
    pantone: p ? approx + p.name : "",
    "pantone-de": p && p.dE !== undefined ? "ΔE " + K.round(p.dE, 1) : "",
    r: rgb[0], g: rgb[1], b: rgb[2],
    c: cm ? cm[0] : "", m: cm ? cm[1] : "", y: cm ? cm[2] : "", k: cm ? cm[3] : "",
  };
}

function specText(d) {
  const v = values(d);
  const parts = [];
  if (K.get("showName")) parts.push(["", v.name]);
  if (K.get("pms") !== "off" && v.pantone) parts.push(["PANTONE", v.pantone.replace(/^PANTONE\s+/i, "") + (K.get("showDE") && v["pantone-de"] ? "  (" + v["pantone-de"] + ")" : "")]);
  if (K.get("showCmyk")) parts.push(["CMYK", v.cmyk]);
  if (K.get("showRgb")) parts.push(["RGB", v.rgb]);
  if (K.get("showHex")) parts.push(["HEX", v.hex]);
  if (K.get("showLab")) parts.push(["LAB", v.lab]);
  const lines = parts.map(([label, val]) => (label ? label + (K.get("layout") === "lines" ? "\t" : " ") : "") + val);
  return lines.join(K.get("layout") === "lines" ? "\r" : "  ·  ");
}

function styleText(doc, tf) {
  const name = K.get("pstyle");
  const t = tf.texts.item(0);
  if (name) {
    const s = K.toArray(doc.allParagraphStyles).filter((x) => x.name === name)[0];
    if (s) { t.appliedParagraphStyle = s; return; }
  }
  t.pointSize = 7;
  t.leading = 9;
  // align values after the labels (CMYK⇥100 60 0 0)
  try { t.tabList = [{ position: 32, alignment: indesign.TabStopAlignment.LEFT_ALIGN }]; } catch (e) { /* ok */ }
}

/* ---------------- colour source of an object ---------------- */

function fillOf(it) {
  try {
    const f = it.fillColor;
    if (f && f.name !== "None" && ["Gradient", "MixedInk"].indexOf(K.typeName(f)) < 0) return f;
  } catch (e) { /* ok */ }
  return null;
}

function colourSourceForText(tf) {
  // 1. a filled shape grouped with the text frame
  try {
    const parent = tf.parent;
    if (K.typeName(parent) === "Group") {
      for (const s of K.toArray(parent.pageItems)) if (!K.sameObj(s, tf) && K.typeName(s) !== "TextFrame" && fillOf(s)) return fillOf(s);
    }
  } catch (e) { /* ok */ }
  // 2. the frame's own fill
  if (fillOf(tf)) return fillOf(tf);
  // 3. a filled shape touching the frame (directly above it, or to the left)
  try {
    const g = tf.geometricBounds;
    const near = K.toArray(tf.parentPage.pageItems).filter((s) => K.typeName(s) !== "TextFrame" && fillOf(s)).map((s) => {
      const b = s.geometricBounds;
      const above = Math.abs(b[2] - g[0]) < 30 && b[1] < g[3] && b[3] > g[1];
      const left = Math.abs(b[3] - g[1]) < 30 && b[0] < g[2] && b[2] > g[0];
      return above || left ? { s, d: Math.min(Math.abs(b[2] - g[0]), Math.abs(b[3] - g[1])) } : null;
    }).filter(Boolean).sort((a, b) => a.d - b.d);
    if (near.length) return fillOf(near[0].s);
  } catch (e) { /* ok */ }
  // 4. the colour of the text itself
  try { return tf.texts.item(0).characters.item(0).fillColor; } catch (e) { return null; }
}

/* ---------------- actions ---------------- */

function placeSpec(doc, chip, layer) {
  const d = C.describe(doc, fillOf(chip));
  if (!d) return false;
  const g = chip.geometricBounds;
  const gap = K.len("gap");
  const pos = K.get("pos");
  const w = pos === "right" ? K.len("sideW") : g[3] - g[1];
  const b = pos === "right" ? [g[0], g[3] + gap, g[0] + 40, g[3] + gap + w] : pos === "inside" ? [g[0] + gap, g[1] + gap, g[2] - gap, g[3] - gap] : [g[2] + gap, g[1], g[2] + gap + 40, g[3]];

  // reuse an existing spec frame for this chip
  let tf = null;
  K.toArray(doc.allPageItems).some((x) => {
    try { if (x.extractLabel(KEY_FOR) === String(chip.id)) { tf = x; return true; } } catch (e) { /* ok */ }
    return false;
  });
  if (!tf) {
    tf = K.makeText(chip.parentPage, b, "", layer);
    tf.insertLabel(KEY_FOR, String(chip.id));
    tf.label = "color-spec";
  }
  tf.contents = specText(d);
  styleText(doc, tf);
  if (pos === "inside") {
    try { tf.texts.item(0).fillColor = C.luminance(d.rgb) < 0.35 ? K.swatch(doc, "Paper") : K.swatch(doc, "Black"); } catch (e) { /* ok */ }
  } else {
    try {
      tf.textFramePreferences.autoSizingType = indesign.AutoSizingTypeEnum.HEIGHT_ONLY;
      tf.textFramePreferences.autoSizingReferencePoint = indesign.AutoSizingReferenceEnum.TOP_LEFT_POINT;
    } catch (e) { /* ok */ }
  }
  return true;
}

function labelChips(doc) {
  const chips = K.selectedItems().filter((it) => K.typeName(it) !== "TextFrame" && fillOf(it));
  if (!chips.length) throw new Error("Select one or more shapes filled with a colour (your colour chips).");
  const layer = K.get("ownLayer") ? K.ensureLayer(doc, LAYER, { top: true }) : null;
  let n = 0;
  chips.forEach((c) => { if (placeSpec(doc, c, layer)) n++; });
  return "Wrote colour codes for " + n + " chip(s) " + (K.get("pms") === "off" ? "without" : "with") + " Pantone.";
}

function fillTokens(doc) {
  const scope = K.get("tokScope");
  const frames = (scope === "sel" ? K.selectedItems() : scope === "page" ? K.toArray(K.activePage().allPageItems) : K.toArray(doc.allPageItems))
    .filter((x) => K.typeName(x) === "TextFrame");
  const rx = new RegExp("\\{(" + TOKENS.map((t) => t.replace("-", "\\-")).join("|") + ")\\}", "gi");
  const has = new RegExp(rx.source, "i");
  let n = 0;
  frames.forEach((tf) => {
    let tpl = "";
    try { tpl = tf.extractLabel(KEY_TPL); } catch (e) { /* ok */ }
    if (!tpl) {
      const s = String(tf.parentStory.contents);
      if (!has.test(s)) return;
      tpl = s;
      tf.insertLabel(KEY_TPL, tpl);
    }
    const src = colourSourceForText(tf);
    const d = C.describe(doc, src);
    if (!d) return;
    const v = values(d);
    const out = tpl.replace(rx, (m, k) => String(v[k.toLowerCase()] === undefined ? m : v[k.toLowerCase()]));
    // replace text but keep the formatting of the first character
    const story = tf.parentStory;
    story.texts.item(0).contents = out;
    n++;
  });
  if (!n) throw new Error("No text frames with tokens like {hex} {cmyk} {pantone} in the chosen scope.");
  return "Filled colour codes in " + n + " text frame(s). Run again after changing colours to update.";
}

function updateAll(doc) {
  let a = 0, t = 0;
  const layer = K.findLayer(doc, LAYER);
  K.toArray(doc.allPageItems).forEach((x) => {
    try {
      const id = x.extractLabel(KEY_FOR);
      if (id) {
        const chip = K.toArray(doc.allPageItems).filter((c) => String(c.id) === id)[0];
        if (chip) { placeSpec(doc, chip, layer); a++; } else { x.remove(); }
      }
    } catch (e) { /* ok */ }
  });
  const before = K.get("tokScope");
  K.set("tokScope", "doc");
  try { fillTokens(doc); t = 1; } catch (e) { /* no tokens */ }
  K.set("tokScope", before);
  return "Updated " + a + " chip label(s)" + (t ? " and all token frames." : ".");
}

function swatchSheet(doc) {
  const filter = K.get("sheetFilter");
  const skip = ["None", "Registration"].concat(K.get("sheetPaper") ? [] : ["Paper"]);
  let list = K.toArray(doc.swatches).filter((s) => skip.indexOf(s.name) < 0);
  list = list.filter((s) => {
    const t = K.typeName(s);
    if (t === "Gradient" || t === "MixedInk" || t === "MixedInkGroup") return false;
    if (t === "Tint" && !K.get("sheetTints")) return false;
    let spot = false;
    try { spot = K.enumIs((t === "Tint" ? s.baseColor : s).model, indesign.ColorModel.SPOT); } catch (e) { /* ok */ }
    if (filter === "spot") return spot;
    if (filter === "process") return !spot;
    if (filter === "brand") return ["Black", "Cyan", "Magenta", "Yellow", "Paper"].indexOf(s.name) < 0;
    return true;
  });
  if (!list.length) throw new Error("No swatches match the filter.");
  const page = K.get("sheetNew") ? doc.pages.add() : K.activePage();
  const box = K.marginBox(page);
  const cols = Math.max(1, K.int("sheetCols"));
  const gx = K.len("sheetGap");
  const cw = (K.width(box) - gx * (cols - 1)) / cols;
  const ch = K.len("chipH");
  const textH = K.len("textH");
  const layer = K.get("ownLayer") ? K.ensureLayer(doc, LAYER, { top: true }) : null;
  let row = 0, col = 0, n = 0, pg = page, b = box;
  list.forEach((s) => {
    let top = b[0] + row * (ch + textH + gx);
    if (top + ch + textH > b[2]) { pg = doc.pages.add(); b = K.marginBox(pg); row = 0; top = b[0]; }
    const left = b[1] + col * (cw + gx);
    const chip = K.makeRect(pg, [top, left, top + ch, left + cw], layer, { fillColor: s, strokeWeight: s.name === "Paper" ? 0.25 : 0 });
    if (s.name === "Paper") { try { chip.strokeColor = K.swatch(doc, "Black"); } catch (e) { /* ok */ } }
    if (placeSpec(doc, chip, layer)) n++;
    col++;
    if (col >= cols) { col = 0; row++; }
  });
  return "Swatch sheet with " + n + " colour(s) " + (K.get("pms") === "off" ? "without" : "with") + " Pantone references.";
}

async function loadBook() {
  const r = await C.importLibraryFile(false);
  libNote();
  return "Pantone library: " + r.total + " colours.";
}

async function fromDoc() {
  const doc = K.activeDoc();
  const lib = K.undoable("Read Pantone swatches", () => C.harvestDocument(doc, false));
  if (!lib.colors.length) throw new Error("No Pantone swatches in this document.");
  const r = await C.mergeLibrary(lib, doc.name, false);
  libNote();
  return "Pantone library: " + r.total + " colours.";
}

function libNote() {
  const lib = C.library();
  K.list("libOut", [{ text: lib && lib.colors.length ? lib.colors.length + " Pantone colours · " + lib.name : "No Pantone book loaded: exact Pantone swatches still work, nearest matches need a book.", level: lib && lib.colors.length ? "ok" : "warn" }]);
}

K.startPanel(() => ({
  id: "colorspecs",
  title: "Color Specs",
  subtitle: "Colour codes auto-filled, with or without Pantone",
  onMount() { C.restoreLibrary().then(libNote); },
  sections: [
    {
      title: "Codes",
      fields: [
        { id: "pms", type: "select", label: "Pantone", value: "nearest", options: [["off", "Without Pantone"], ["exact", "With Pantone (only Pantone swatches)"], ["nearest", "With Pantone (exact or nearest match)"]] },
        { type: "row", fields: [
          { id: "showName", type: "checkbox", label: "Name", value: true },
          { id: "showCmyk", type: "checkbox", label: "CMYK", value: true },
          { id: "showRgb", type: "checkbox", label: "RGB", value: true },
        ] },
        { type: "row", fields: [
          { id: "showHex", type: "checkbox", label: "HEX", value: true },
          { id: "showLab", type: "checkbox", label: "Lab", value: false },
          { id: "showDE", type: "checkbox", label: "ΔE", value: false },
        ] },
        { id: "approx", type: "checkbox", label: "Mark nearest Pantone matches with ≈", value: true },
        { type: "row", fields: [
          { id: "layout", type: "select", label: "Layout", value: "lines", options: [["lines", "One per line"], ["inline", "Single line"]] },
          { id: "pstyle", type: "select", label: "Paragraph style", value: "", options: paraStyles },
        ] },
      ],
    },
    {
      title: "Label colour chips",
      hint: "Select filled shapes; their codes are written next to them and stay linked for updates.",
      fields: [
        { type: "row", fields: [
          { id: "pos", type: "select", label: "Position", value: "below", options: [["below", "Below"], ["right", "Right"], ["inside", "Inside"]] },
          { id: "gap", type: "number", label: "Gap", unit: true, value: 2 },
          { id: "sideW", type: "number", label: "Width (right)", unit: true, value: 40 },
        ] },
        { id: "ownLayer", type: "checkbox", label: "Put labels on a “Color Specs” layer", value: false },
      ],
      actions: [
        { label: "Label selected chips", cta: true, run: labelChips },
        { label: "Update all", run: updateAll },
      ],
    },
    {
      title: "Fill tokens in your own layout",
      hint: "Type {name} {pantone} {cmyk} {rgb} {hex} {lab} {c} {m} {y} {k} {r} {g} {b} in a text frame grouped with (or right under / beside) a colour chip.",
      fields: [{ id: "tokScope", type: "select", label: "Where", value: "page", options: [["sel", "Selected frames"], ["page", "Active page"], ["doc", "Whole document"]] }],
      actions: [{ label: "Fill tokens", run: fillTokens }],
    },
    {
      title: "Swatch sheet",
      fields: [
        { type: "row", fields: [
          { id: "sheetFilter", type: "select", label: "Swatches", value: "brand", options: [["brand", "Custom swatches"], ["all", "All"], ["spot", "Spot / Pantone only"], ["process", "Process only"]] },
          { id: "sheetCols", type: "number", label: "Columns", value: 4, min: 1 },
        ] },
        { type: "row", fields: [
          { id: "chipH", type: "number", label: "Chip height", unit: true, value: 30 },
          { id: "textH", type: "number", label: "Text space", unit: true, value: 22 },
          { id: "sheetGap", type: "number", label: "Gap", unit: true, value: 5 },
        ] },
        { id: "sheetTints", type: "checkbox", label: "Include tint swatches", value: false },
        { id: "sheetPaper", type: "checkbox", label: "Include Paper", value: false },
        { id: "sheetNew", type: "checkbox", label: "Build on a new page", value: true },
      ],
      actions: [{ label: "Build swatch sheet", run: swatchSheet }],
    },
    {
      title: "Pantone library",
      hint: "Needed only for nearest-Pantone matches. Load .acb / .ase / CSV books you own, or read Pantone swatches from this document.",
      fields: [{ id: "libOut", type: "output" }],
      actions: [
        { label: "Add colour book…", noDoc: true, run: loadBook },
        { label: "From document", noDoc: true, run: fromDoc },
      ],
    },
  ],
}));
