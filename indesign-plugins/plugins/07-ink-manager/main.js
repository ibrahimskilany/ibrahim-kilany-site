/* Ink Manager — CMYK conversion, spot colours, rich black and total ink limits. */
const K = require("./lib.js");
const { indesign } = K;

function userColors(doc) {
  return K.toArray(doc.colors).filter((c) => {
    try { return c.name && K.PROTECTED_SWATCHES.indexOf(c.name) < 0; } catch (e) { return false; }
  });
}

function spaceName(c) {
  if (K.enumIs(c.space, indesign.ColorSpace.CMYK)) return "CMYK";
  if (K.enumIs(c.space, indesign.ColorSpace.RGB)) return "RGB";
  if (K.enumIs(c.space, indesign.ColorSpace.LAB)) return "Lab";
  return String(c.space);
}

function previewHex(c) {
  try {
    const v = c.colorValue;
    const sp = spaceName(c);
    let r, g, b;
    if (sp === "RGB") [r, g, b] = v;
    else if (sp === "CMYK") {
      const [C, M, Y, Kk] = v.map((x) => x / 100);
      r = 255 * (1 - C) * (1 - Kk); g = 255 * (1 - M) * (1 - Kk); b = 255 * (1 - Y) * (1 - Kk);
    } else return "#888888";
    return "#" + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
  } catch (e) { return "#888888"; }
}

function analyze(doc) {
  const limit = K.get("tac");
  const items = [];
  let rgb = 0, spot = 0, over = 0;
  userColors(doc).forEach((c) => {
    const sp = spaceName(c);
    const isSpot = K.enumIs(c.model, indesign.ColorModel.SPOT);
    const v = c.colorValue.map((x) => Math.round(x));
    let level = "ok";
    let note = "";
    if (sp !== "CMYK") { level = "warn"; note = " — not CMYK"; rgb++; }
    if (isSpot) { level = level === "ok" ? "info" : level; note += " — spot plate"; spot++; }
    if (sp === "CMYK") {
      const tac = v.reduce((a, b) => a + b, 0);
      if (tac > limit) { level = "err"; note += " — " + tac + "% ink"; over++; }
    }
    items.push({ text: c.name + "  [" + sp + " " + v.join("/") + "]" + note, level, swatch: previewHex(c) });
  });
  K.list("audit", items, "No custom colour swatches.");
  return items.length + " swatches: " + rgb + " non-CMYK, " + spot + " spot, " + over + " over " + limit + "% ink.";
}

function convert(doc) {
  const includeSpot = K.get("spotToProcess");
  let n = 0;
  userColors(doc).forEach((c) => {
    try {
      const isSpot = K.enumIs(c.model, indesign.ColorModel.SPOT);
      if (isSpot && !includeSpot) return;
      if (!K.enumIs(c.space, indesign.ColorSpace.CMYK)) { c.space = indesign.ColorSpace.CMYK; n++; }
      if (isSpot) { c.model = indesign.ColorModel.PROCESS; n++; }
    } catch (e) { console.warn("Skipped " + c.name, e); }
  });
  try { analyze(doc); } catch (e) { /* ok */ }
  return "Converted " + n + " swatch setting(s) to CMYK process (using the document's colour profiles).";
}

function fixTac(doc) {
  const limit = K.get("tac");
  let n = 0;
  userColors(doc).forEach((c) => {
    if (!K.enumIs(c.space, indesign.ColorSpace.CMYK)) return;
    const [C, M, Y, Kk] = c.colorValue;
    const tac = C + M + Y + Kk;
    if (tac <= limit) return;
    const cmy = C + M + Y;
    const room = Math.max(0, limit - Kk);
    const f = cmy > 0 ? room / cmy : 0;
    try { c.colorValue = [C * f, M * f, Y * f, Kk]; n++; } catch (e) { /* locked */ }
  });
  try { analyze(doc); } catch (e) { /* ok */ }
  return n ? "Reduced CMY in " + n + " swatch(es) to stay within " + limit + "% (black kept)." : "All swatches are within " + limit + "%.";
}

function richBlack(doc) {
  const name = K.get("rbName") || "Rich Black";
  const v = [K.get("rbC"), K.get("rbM"), K.get("rbY"), K.get("rbK")];
  const c = K.ensureColor(doc, name, v, { update: true });
  let applied = 0;
  if (K.get("rbApply")) {
    const minArea = Math.pow(K.len("rbMin"), 2);
    K.toArray(doc.allPageItems).forEach((it) => {
      try {
        if (!it.fillColor || it.fillColor.name !== "Black") return;
        const tint = it.fillTint;
        if (tint !== -1 && tint < 100) return;
        const g = it.geometricBounds;
        if (K.width(g) * K.height(g) >= minArea) { it.fillColor = c; applied++; }
      } catch (e) { /* ok */ }
    });
  }
  return "“" + name + "” = C" + v[0] + " M" + v[1] + " Y" + v[2] + " K" + v[3] + (K.get("rbApply") ? "; applied to " + applied + " large black fill(s)." : ".");
}

function spotList(doc) {
  const items = userColors(doc).filter((c) => K.enumIs(c.model, indesign.ColorModel.SPOT)).map((c) => ({ text: c.name, level: "info", swatch: previewHex(c) }));
  K.list("audit", items, "No spot colours — the job prints in CMYK only.");
  return items.length + " spot colour plate(s).";
}

K.startPanel(() => ({
  id: "inkmanager",
  title: "Ink Manager",
  subtitle: "Swatches ready for the press",
  sections: [
    {
      title: "Audit",
      fields: [
        { id: "tac", type: "number", label: "Total ink limit (TAC) %", value: 300, min: 100, max: 400 },
        { id: "audit", type: "output" },
      ],
      actions: [
        { label: "Analyse swatches", cta: true, readOnly: true, run: analyze },
        { label: "List spot plates", readOnly: true, run: spotList },
      ],
    },
    {
      title: "Convert",
      fields: [{ id: "spotToProcess", type: "checkbox", label: "Also convert spot colours to process", value: false }],
      actions: [
        { label: "Convert to CMYK", run: convert },
        { label: "Fix ink limit", run: fixTac },
      ],
    },
    {
      title: "Rich black",
      fields: [
        { id: "rbName", type: "text", label: "Swatch name", value: "Rich Black" },
        { type: "row", fields: [
          { id: "rbC", type: "number", label: "C", value: 60 },
          { id: "rbM", type: "number", label: "M", value: 40 },
          { id: "rbY", type: "number", label: "Y", value: 40 },
          { id: "rbK", type: "number", label: "K", value: 100 },
        ] },
        { type: "row", fields: [
          { id: "rbApply", type: "checkbox", label: "Apply to large black fills", value: false },
          { id: "rbMin", type: "number", label: "Min side", unit: true, value: 30 },
        ] },
        { type: "note", text: "Small text and thin rules should stay 100 K to avoid misregistration." },
      ],
      actions: [{ label: "Create rich black", run: richBlack }],
    },
  ],
}));
