/* Bleed Extender — push objects that touch the trim out to the bleed edge. */
const K = require("./lib.js");
const { indesign } = K;

function candidates(doc) {
  if (K.get("onlySel")) {
    const s = K.selectedItems();
    if (!s.length) throw new Error("Nothing selected.");
    return s.map((it) => ({ it, page: it.parentPage })).filter((x) => x.page);
  }
  const out = [];
  K.toArray(doc.pages).forEach((page) => K.toArray(page.pageItems).forEach((it) => out.push({ it, page })));
  return out;
}

function eligible(it) {
  const kind = K.typeName(it);
  if (it.locked) return false;
  if (kind === "Group") return false;
  if (kind === "TextFrame") return K.get("incText");
  if (kind === "GraphicLine") return false;
  try {
    if (it.allGraphics.length) return K.get("incImages");
  } catch (e) { /* ok */ }
  return K.get("incFills");
}

/** Edges of a page that sit on the spine of a spread (no bleed there). */
function spineEdges(doc, page) {
  if (!K.isFacing(doc) || !K.get("skipSpine")) return { left: false, right: false };
  try {
    const n = page.parent.pages.length;
    if (n < 2) return { left: false, right: false };
  } catch (e) { return { left: false, right: false }; }
  return K.isLeftPage(page) ? { left: false, right: true } : { left: true, right: false };
}

function plan(doc) {
  const tol = K.len("tol");
  const result = [];
  candidates(doc).forEach(({ it, page }) => {
    if (!eligible(it)) return;
    const g = it.geometricBounds;
    const pb = page.bounds;
    const bb = K.bleedBox(doc, page);
    const spine = spineEdges(doc, page);
    const n = g.slice();
    const edges = [];
    if (g[0] <= pb[0] + tol && g[0] > bb[0] + 0.01) { n[0] = bb[0]; edges.push("top"); }
    if (!spine.left && g[1] <= pb[1] + tol && g[1] > bb[1] + 0.01) { n[1] = bb[1]; edges.push("left"); }
    if (g[2] >= pb[2] - tol && g[2] < bb[2] - 0.01) { n[2] = bb[2]; edges.push("bottom"); }
    if (!spine.right && g[3] >= pb[3] - tol && g[3] < bb[3] - 0.01) { n[3] = bb[3]; edges.push("right"); }
    if (edges.length) result.push({ it, page, bounds: n, edges });
  });
  return result;
}

function report(doc) {
  const p = plan(doc);
  K.list("out", p.map((x) => ({ text: K.typeName(x.it) + " on p." + x.page.name + " → " + x.edges.join(", "), level: "warn", onClick: () => K.reveal(x.it) })), "Every edge object already reaches the bleed.");
  return p.length + " object(s) would be extended.";
}

function extend(doc) {
  const dp = doc.documentPreferences;
  if (dp.documentBleedTopOffset <= 0 && dp.documentBleedBottomOffset <= 0 && dp.documentBleedInsideOrLeftOffset <= 0 && dp.documentBleedOutsideOrRightOffset <= 0) {
    throw new Error("The document has no bleed. Set it in File › Document Setup (or PrintMarks Pro) first.");
  }
  const p = plan(doc);
  let refit = 0;
  p.forEach((x) => {
    x.it.geometricBounds = x.bounds;
    if (K.get("refit")) {
      try {
        if (x.it.allGraphics.length) { x.it.fit(indesign.FitOptions.FILL_PROPORTIONALLY); refit++; }
      } catch (e) { /* ok */ }
    }
  });
  K.list("out", p.map((x) => ({ text: "✔ " + K.typeName(x.it) + " on p." + x.page.name + " → " + x.edges.join(", "), level: "ok", onClick: () => K.reveal(x.it) })), "Nothing needed extending.");
  return "Extended " + p.length + " object(s) to the bleed" + (refit ? "; re-filled " + refit + " image(s)." : ".");
}

K.startPanel(() => ({
  id: "bleedextender",
  title: "Bleed Extender",
  subtitle: "No more white slivers at the trim",
  sections: [
    {
      title: "What to extend",
      fields: [
        { id: "tol", type: "number", label: "Treat as touching the trim within", unit: true, value: 1 },
        { id: "incImages", type: "checkbox", label: "Image frames", value: true },
        { id: "incFills", type: "checkbox", label: "Filled shapes", value: true },
        { id: "incText", type: "checkbox", label: "Text frames (backgrounds)", value: false },
        { id: "onlySel", type: "checkbox", label: "Selected objects only", value: false },
        { id: "skipSpine", type: "checkbox", label: "Don't extend into the spine of spreads", value: true },
        { id: "refit", type: "checkbox", label: "Re-fill images after extending", value: true },
      ],
      actions: [
        { label: "Preview", readOnly: true, run: report },
        { label: "Extend to bleed", cta: true, run: extend },
      ],
    },
    { title: "Objects", fields: [{ id: "out", type: "output" }] },
  ],
}));
