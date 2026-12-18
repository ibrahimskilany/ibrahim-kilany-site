/* Preflight Inspector — print-readiness checks with click-to-locate results. */
const K = require("./lib.js");
const { indesign } = K;

let lastReport = [];

function issue(level, text, obj) {
  return { level, text, obj };
}

function pageLabel(obj) {
  try {
    let o = obj;
    if (!o.parentPage && o.parentTextFrames && o.parentTextFrames.length) o = o.parentTextFrames[0];
    const p = o.parentPage;
    return p ? "p." + p.name : "pasteboard";
  } catch (e) { return "?"; }
}

function checkLinks(doc, out) {
  const minPpi = K.get("minPpi");
  K.toArray(doc.links).forEach((link) => {
    const g = link.parent;
    const name = link.name;
    try {
      if (K.enumIs(link.status, indesign.LinkStatus.LINK_MISSING) || K.enumIs(link.status, indesign.LinkStatus.LINK_INACCESSIBLE)) {
        out.push(issue("err", "Missing link: " + name, g));
        return;
      }
      if (K.enumIs(link.status, indesign.LinkStatus.LINK_OUT_OF_DATE)) out.push(issue("warn", "Modified link: " + name, g));
    } catch (e) { /* ok */ }
    if (K.get("chkPpi")) {
      try {
        const ppi = g.effectivePpi;
        if (ppi && ppi.length && Math.min(ppi[0], ppi[1]) < minPpi) {
          out.push(issue("err", "Low resolution " + Math.round(Math.min(ppi[0], ppi[1])) + " ppi: " + name + " (" + pageLabel(g) + ")", g));
        }
      } catch (e) { /* vector or no ppi */ }
    }
    if (K.get("chkRgb")) {
      try {
        const space = String(g.space || "");
        if (/RGB|LAB/i.test(space)) out.push(issue("warn", space + " image: " + name + " (" + pageLabel(g) + ")", g));
      } catch (e) { /* ok */ }
    }
  });
}

function checkOverset(doc, out) {
  K.toArray(doc.stories).forEach((s) => {
    try {
      if (s.overflows) {
        const tc = K.toArray(s.textContainers);
        const last = tc[tc.length - 1] || s;
        out.push(issue("err", "Overset text: “" + String(s.contents).slice(0, 30).replace(/\s+/g, " ") + "…” (" + pageLabel(last) + ")", last));
      }
    } catch (e) { /* ok */ }
  });
}

function checkFonts(doc, out) {
  K.toArray(doc.fonts).forEach((f) => {
    try {
      if (!K.enumIs(f.status, indesign.FontStatus.INSTALLED)) out.push(issue("err", "Font not available: " + f.name, null));
    } catch (e) { /* ok */ }
  });
}

function checkSwatches(doc, out) {
  K.toArray(doc.colors).forEach((c) => {
    try {
      if (K.PROTECTED_SWATCHES.indexOf(c.name) >= 0 || !c.name) return;
      if (K.enumIs(c.space, indesign.ColorSpace.RGB) || K.enumIs(c.space, indesign.ColorSpace.LAB)) {
        out.push(issue("warn", "Non-CMYK swatch: " + c.name, null));
      }
      if (K.enumIs(c.model, indesign.ColorModel.SPOT)) out.push(issue("info", "Spot colour (extra plate): " + c.name, null));
      if (K.enumIs(c.space, indesign.ColorSpace.CMYK)) {
        const tac = c.colorValue.reduce((a, b) => a + b, 0);
        if (tac > K.get("tac")) out.push(issue("warn", "Ink coverage " + Math.round(tac) + "% > limit: " + c.name, null));
      }
    } catch (e) { /* ok */ }
  });
}

function checkPages(doc, out) {
  const tol = K.len("edgeTol");
  const safe = K.len("safe");
  const minPt = K.get("minSize");
  K.toArray(doc.pages).forEach((page) => {
    const pb = page.bounds;
    const bb = K.bleedBox(doc, page);
    K.toArray(page.pageItems).forEach((it) => {
      let g;
      try { g = it.geometricBounds; } catch (e) { return; }
      const kind = K.typeName(it);
      const isText = kind === "TextFrame";

      if (K.get("chkBleed") && !isText) {
        const short = [];
        if (g[0] <= pb[0] + tol && g[0] > bb[0] + 0.5) short.push("top");
        if (g[1] <= pb[1] + tol && g[1] > bb[1] + 0.5) short.push("left");
        if (g[2] >= pb[2] - tol && g[2] < bb[2] - 0.5) short.push("bottom");
        if (g[3] >= pb[3] - tol && g[3] < bb[3] - 0.5) short.push("right");
        if (short.length) out.push(issue("warn", kind + " touches trim but not bleed (" + short.join(", ") + ") on p." + page.name, it));
      }
      if (K.get("chkSafe") && isText) {
        if (g[0] < pb[0] + safe || g[1] < pb[1] + safe || g[2] > pb[2] - safe || g[3] > pb[3] - safe) {
          if (String(it.contents || "").trim()) out.push(issue("warn", "Text inside the safe zone on p." + page.name, it));
        }
      }
      if (K.get("chkHair")) {
        try {
          if (it.strokeWeight > 0 && it.strokeWeight < 0.25 && K.isValid(it.strokeColor) && it.strokeColor.name !== "None") {
            out.push(issue("warn", "Hairline " + it.strokeWeight + " pt on p." + page.name, it));
          }
        } catch (e) { /* ok */ }
      }
      if (K.get("chkEmpty")) {
        try {
          if (isText && !String(it.contents).length && !it.previousTextFrame && !it.nextTextFrame) out.push(issue("info", "Empty text frame on p." + page.name, it));
          else if (kind === "Rectangle" && it.allGraphics.length === 0 && it.fillColor.name === "None" && (it.strokeWeight === 0 || it.strokeColor.name === "None")) {
            out.push(issue("info", "Empty frame on p." + page.name, it));
          }
        } catch (e) { /* ok */ }
      }
    });
  });

  if (K.get("chkSmall")) {
    K.toArray(doc.stories).forEach((s) => {
      K.toArray(s.textStyleRanges).forEach((r) => {
        try {
          if (r.pointSize < minPt && String(r.contents).trim()) out.push(issue("warn", "Text " + r.pointSize + " pt (< " + minPt + "): “" + String(r.contents).slice(0, 20) + "”", r));
        } catch (e) { /* ok */ }
      });
    });
  }
}

function run(doc) {
  const out = [];
  if (K.get("chkLinks")) checkLinks(doc, out);
  if (K.get("chkOverset")) checkOverset(doc, out);
  if (K.get("chkFonts")) checkFonts(doc, out);
  if (K.get("chkSwatches")) checkSwatches(doc, out);
  checkPages(doc, out);

  const order = { err: 0, warn: 1, info: 2 };
  out.sort((a, b) => order[a.level] - order[b.level]);
  lastReport = out;
  K.list("report", out.map((i) => ({
    text: (i.level === "err" ? "✖ " : i.level === "warn" ? "▲ " : "• ") + i.text,
    level: i.level,
    onClick: i.obj ? () => K.reveal(i.obj) : null,
  })), "✔ No problems found.");
  const errs = out.filter((i) => i.level === "err").length;
  const warns = out.filter((i) => i.level === "warn").length;
  return errs + " error(s), " + warns + " warning(s), " + (out.length - errs - warns) + " note(s). Click a line to jump to it.";
}

async function exportReport(doc) {
  if (!lastReport.length) throw new Error("Run the preflight first.");
  const lines = [
    "Preflight report — " + doc.name,
    new Date().toString(),
    "",
    ...lastReport.map((i) => "[" + i.level.toUpperCase() + "] " + i.text),
  ];
  const f = await K.saveTextFile(K.safeFileName(doc.name.replace(/\.indd$/i, "")) + "-preflight.txt", lines.join("\n"));
  return "Saved " + f.name + ".";
}

K.startPanel(() => ({
  id: "preflight",
  title: "Preflight Inspector",
  subtitle: "Catch print problems before they reach the press",
  sections: [
    {
      title: "Checks",
      fields: [
        { id: "chkLinks", type: "checkbox", label: "Missing / modified links", value: true },
        { type: "row", fields: [
          { id: "chkPpi", type: "checkbox", label: "Low-res images", value: true },
          { id: "minPpi", type: "number", label: "Min effective ppi", value: 250 },
        ] },
        { id: "chkRgb", type: "checkbox", label: "RGB / Lab images", value: true },
        { id: "chkOverset", type: "checkbox", label: "Overset text", value: true },
        { id: "chkFonts", type: "checkbox", label: "Missing fonts", value: true },
        { type: "row", fields: [
          { id: "chkSwatches", type: "checkbox", label: "Swatches (RGB, spot, ink)", value: true },
          { id: "tac", type: "number", label: "Ink limit %", value: 300 },
        ] },
        { type: "row", fields: [
          { id: "chkBleed", type: "checkbox", label: "Objects short of bleed", value: true },
          { id: "edgeTol", type: "number", label: "Edge tolerance", unit: true, value: 1 },
        ] },
        { type: "row", fields: [
          { id: "chkSafe", type: "checkbox", label: "Text near trim", value: true },
          { id: "safe", type: "number", label: "Safe zone", unit: true, value: 3 },
        ] },
        { type: "row", fields: [
          { id: "chkSmall", type: "checkbox", label: "Tiny text", value: true },
          { id: "minSize", type: "number", label: "Min size pt", value: 5 },
        ] },
        { id: "chkHair", type: "checkbox", label: "Hairlines (< 0.25 pt)", value: true },
        { id: "chkEmpty", type: "checkbox", label: "Empty frames", value: false },
      ],
      actions: [
        { label: "Run preflight", cta: true, readOnly: true, run },
        { label: "Save report…", async: true, run: exportReport },
      ],
    },
    { title: "Results", fields: [{ id: "report", type: "output" }] },
  ],
}));
