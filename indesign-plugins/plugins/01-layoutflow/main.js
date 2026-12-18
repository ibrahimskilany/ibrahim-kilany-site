/* LayoutFlow — horizontal & vertical layout tools. */
const K = require("./lib.js");
const { indesign } = K;

function pagesFor(doc, scope) {
  return scope === "active" ? [K.activePage()] : K.toArray(doc.pages);
}

function needSelection(min) {
  const items = K.selectedItems();
  if (items.length < (min || 1)) throw new Error("Select at least " + (min || 1) + " object" + ((min || 1) > 1 ? "s" : "") + ".");
  return items;
}

/* ---------------- Orientation ---------------- */
function switchOrientation(doc) {
  const target = K.get("orient");
  const mode = K.get("contentMode");
  const swapMargins = K.get("swapMargins");
  const dp = doc.documentPreferences;
  const oldW = dp.pageWidth, oldH = dp.pageHeight;
  const landscape = oldW > oldH;
  let wantLandscape = target === "toggle" ? !landscape : target === "landscape";
  if (wantLandscape === landscape && oldW !== oldH) return "Already " + (landscape ? "landscape" : "portrait") + ".";

  // remember geometry relative to each page before resizing
  const records = [];
  K.toArray(doc.pages).forEach((page) => {
    const pb = page.bounds;
    const pw = K.width(pb), ph = K.height(pb);
    K.toArray(page.pageItems).forEach((it) => {
      if (it.locked) return;
      const g = it.geometricBounds;
      records.push({ it, page, rel: [(g[0] - pb[0]) / ph, (g[1] - pb[1]) / pw, (g[2] - pb[0]) / ph, (g[3] - pb[1]) / pw] });
    });
    if (swapMargins) {
      const m = page.marginPreferences;
      const t = m.top, b = m.bottom, l = m.left, r = m.right;
      m.top = l; m.bottom = r; m.left = t; m.right = b;
    }
  });

  dp.pageWidth = oldH;
  dp.pageHeight = oldW;

  let moved = 0;
  if (mode !== "none") {
    records.forEach(({ it, page, rel }) => {
      const pb = page.bounds;
      const pw = K.width(pb), ph = K.height(pb);
      const g = it.geometricBounds;
      if (mode === "scale") {
        try {
          it.geometricBounds = [pb[0] + rel[0] * ph, pb[1] + rel[1] * pw, pb[0] + rel[2] * ph, pb[1] + rel[3] * pw];
          moved++;
          return;
        } catch (e) { /* groups etc: fall back to reposition */ }
      }
      const cy = pb[0] + ((rel[0] + rel[2]) / 2) * ph;
      const cx = pb[1] + ((rel[1] + rel[3]) / 2) * pw;
      K.moveBy(it, cx - (g[1] + g[3]) / 2, cy - (g[0] + g[2]) / 2);
      moved++;
    });
  }
  return "Pages are now " + (wantLandscape ? "landscape (horizontal)" : "portrait (vertical)") + "; " + moved + " objects adjusted.";
}

/* ---------------- Stack ---------------- */
function stack(doc) {
  const items = needSelection(2);
  const horizontal = K.get("stackDir") === "h";
  const gap = K.len("stackGap");
  const align = K.get("stackAlign");
  const sorted = items.slice().sort((a, b) => horizontal ? a.geometricBounds[1] - b.geometricBounds[1] : a.geometricBounds[0] - b.geometricBounds[0]);
  const u = K.unionBounds(sorted);
  let cursor = horizontal ? sorted[0].geometricBounds[1] : sorted[0].geometricBounds[0];
  sorted.forEach((it) => {
    const g = it.geometricBounds;
    const w = K.width(g), hgt = K.height(g);
    let top, left;
    if (horizontal) {
      left = cursor;
      top = align === "start" ? u[0] : align === "end" ? u[2] - hgt : (u[0] + u[2]) / 2 - hgt / 2;
      cursor += w + gap;
    } else {
      top = cursor;
      left = align === "start" ? u[1] : align === "end" ? u[3] - w : (u[1] + u[3]) / 2 - w / 2;
      cursor += hgt + gap;
    }
    if (align === "keep") { if (horizontal) top = g[0]; else left = g[1]; }
    K.moveTo(it, top, left);
  });
  return "Stacked " + sorted.length + " objects " + (horizontal ? "horizontally" : "vertically") + ".";
}

/* ---------------- Distribute ---------------- */
function areaFor(doc, items, within) {
  const page = items[0].parentPage || K.activePage();
  if (within === "page") return page.bounds;
  if (within === "margins") return K.marginBox(page);
  if (within === "bleed") return K.bleedBox(doc, page);
  return K.unionBounds(items);
}

function distribute(doc) {
  const items = needSelection(1);
  const horizontal = K.get("distDir") === "h";
  const area = areaFor(doc, items, K.get("distWithin"));
  const sorted = items.slice().sort((a, b) => horizontal ? a.geometricBounds[1] - b.geometricBounds[1] : a.geometricBounds[0] - b.geometricBounds[0]);
  const sizes = sorted.map((it) => horizontal ? K.width(it.geometricBounds) : K.height(it.geometricBounds));
  const total = sizes.reduce((s, v) => s + v, 0);
  const span = horizontal ? K.width(area) : K.height(area);
  const start = horizontal ? area[1] : area[0];
  if (sorted.length === 1) {
    const g = sorted[0].geometricBounds;
    if (horizontal) K.moveTo(sorted[0], g[0], start + (span - sizes[0]) / 2);
    else K.moveTo(sorted[0], start + (span - sizes[0]) / 2, g[1]);
    return "Centred the object.";
  }
  const gap = (span - total) / (sorted.length - 1);
  let cursor = start;
  sorted.forEach((it, i) => {
    const g = it.geometricBounds;
    if (horizontal) K.moveTo(it, g[0], cursor); else K.moveTo(it, cursor, g[1]);
    cursor += sizes[i] + gap;
  });
  return "Distributed " + sorted.length + " objects; gap " + K.fmtLen(gap) + (gap < 0 ? " (overlapping)" : "") + ".";
}

/* ---------------- Flow grid ---------------- */
function flowGrid(doc) {
  const items = needSelection(2);
  const per = Math.max(1, K.int("flowCount"));
  const rowMajor = K.get("flowDir") === "h";
  const gx = K.len("flowGapX"), gy = K.len("flowGapY");
  const sorted = items.slice().sort((a, b) => {
    const ga = a.geometricBounds, gb = b.geometricBounds;
    return rowMajor ? (ga[0] - gb[0]) || (ga[1] - gb[1]) : (ga[1] - gb[1]) || (ga[0] - gb[0]);
  });
  const u = K.unionBounds(sorted);
  const cellW = Math.max(...sorted.map((i) => K.width(i.geometricBounds)));
  const cellH = Math.max(...sorted.map((i) => K.height(i.geometricBounds)));
  sorted.forEach((it, i) => {
    const major = Math.floor(i / per), minor = i % per;
    const col = rowMajor ? minor : major, row = rowMajor ? major : minor;
    const g = it.geometricBounds;
    const top = u[0] + row * (cellH + gy) + (cellH - K.height(g)) / 2;
    const left = u[1] + col * (cellW + gx) + (cellW - K.width(g)) / 2;
    K.moveTo(it, top, left);
  });
  return "Arranged " + sorted.length + " objects, " + per + (rowMajor ? " per row." : " per column.");
}

/* ---------------- Bands ---------------- */
function bands(doc) {
  const horizontal = K.get("bandDir") === "h"; // side by side columns
  const n = Math.max(1, K.int("bandCount"));
  const gutter = K.len("bandGutter");
  const kind = K.get("bandKind");
  const pages = pagesFor(doc, K.get("bandScope"));
  const layer = K.ensureLayer(doc, "Layout Bands");
  let made = 0;
  pages.forEach((page) => {
    const box = K.marginBox(page);
    const span = horizontal ? K.width(box) : K.height(box);
    const size = (span - gutter * (n - 1)) / n;
    if (size <= 0) throw new Error("Gutter too large for " + n + " bands.");
    for (let i = 0; i < n; i++) {
      const a = (horizontal ? box[1] : box[0]) + i * (size + gutter);
      const b = horizontal ? [box[0], a, box[2], a + size] : [a, box[1], a + size, box[3]];
      if (kind === "text") K.makeText(page, b, "", layer);
      else {
        const r = K.makeRect(page, b, layer);
        if (kind === "graphic") { try { r.contentType = indesign.ContentType.GRAPHIC_TYPE; } catch (e) { /* ok */ } }
      }
      made++;
    }
  });
  return "Created " + made + " " + (horizontal ? "vertical columns (horizontal flow)" : "horizontal rows (vertical flow)") + ".";
}

/* ---------------- Mirror / flip layout ---------------- */
function mirror(doc) {
  const horizontal = K.get("mirrorDir") === "h";
  const pages = pagesFor(doc, K.get("mirrorScope"));
  let n = 0;
  pages.forEach((page) => {
    const pb = page.bounds;
    K.toArray(page.pageItems).forEach((it) => {
      if (it.locked) return;
      const g = it.geometricBounds;
      if (horizontal) K.moveBy(it, (pb[1] + pb[3]) - (g[1] + g[3]), 0);
      else K.moveBy(it, 0, (pb[0] + pb[2]) - (g[0] + g[2]));
      n++;
    });
  });
  return "Mirrored the positions of " + n + " objects " + (horizontal ? "left ↔ right (useful for RTL / Arabic layouts)." : "top ↕ bottom.");
}

K.startPanel(() => ({
  id: "layoutflow",
  title: "LayoutFlow",
  subtitle: "Horizontal & vertical layout tools",
  sections: [
    {
      title: "Page orientation",
      hint: "Switch every page between portrait (vertical) and landscape (horizontal) and carry the layout across.",
      fields: [
        { type: "row", fields: [
          { id: "orient", type: "select", label: "Make pages", value: "toggle", options: [["toggle", "Toggle"], ["landscape", "Landscape"], ["portrait", "Portrait"]] },
          { id: "contentMode", type: "select", label: "Content", value: "move", options: [["move", "Reposition"], ["scale", "Reflow frames"], ["none", "Leave"]] },
        ] },
        { id: "swapMargins", type: "checkbox", label: "Rotate margins with the page", value: true },
      ],
      actions: [{ label: "Switch orientation", cta: true, run: switchOrientation }],
    },
    {
      title: "Stack selection",
      fields: [
        { type: "row", fields: [
          { id: "stackDir", type: "select", label: "Direction", value: "h", options: [["h", "Horizontal →"], ["v", "Vertical ↓"]] },
          { id: "stackGap", type: "number", label: "Gap", unit: true, value: 5 },
        ] },
        { id: "stackAlign", type: "select", label: "Cross-axis alignment", value: "start", options: [["start", "Top / left"], ["center", "Centre"], ["end", "Bottom / right"], ["keep", "Keep"]] },
      ],
      actions: [{ label: "Stack", cta: true, run: stack }],
    },
    {
      title: "Distribute",
      fields: [
        { type: "row", fields: [
          { id: "distDir", type: "select", label: "Direction", value: "h", options: [["h", "Horizontal"], ["v", "Vertical"]] },
          { id: "distWithin", type: "select", label: "Within", value: "margins", options: [["margins", "Margins"], ["page", "Page"], ["bleed", "Bleed"], ["selection", "Selection"]] },
        ] },
      ],
      actions: [{ label: "Distribute evenly", run: distribute }],
    },
    {
      title: "Flow into rows / columns",
      fields: [
        { type: "row", fields: [
          { id: "flowDir", type: "select", label: "Flow", value: "h", options: [["h", "Rows (horizontal)"], ["v", "Columns (vertical)"]] },
          { id: "flowCount", type: "number", label: "Items per line", value: 3, min: 1 },
        ] },
        { type: "row", fields: [
          { id: "flowGapX", type: "number", label: "H gap", unit: true, value: 5 },
          { id: "flowGapY", type: "number", label: "V gap", unit: true, value: 5 },
        ] },
      ],
      actions: [{ label: "Arrange", run: flowGrid }],
    },
    {
      title: "Split page into bands",
      fields: [
        { type: "row", fields: [
          { id: "bandDir", type: "select", label: "Bands", value: "h", options: [["h", "Side by side"], ["v", "Stacked"]] },
          { id: "bandCount", type: "number", label: "Count", value: 3, min: 1 },
        ] },
        { type: "row", fields: [
          { id: "bandGutter", type: "number", label: "Gutter", unit: true, value: 5 },
          { id: "bandKind", type: "select", label: "Frames", value: "text", options: [["text", "Text"], ["graphic", "Graphic"], ["rect", "Plain"]] },
        ] },
        { id: "bandScope", type: "select", label: "Pages", value: "active", options: [["active", "Active page"], ["all", "All pages"]] },
      ],
      actions: [{ label: "Create bands", run: bands }],
    },
    {
      title: "Mirror layout",
      fields: [
        { type: "row", fields: [
          { id: "mirrorDir", type: "select", label: "Axis", value: "h", options: [["h", "Left ↔ right"], ["v", "Top ↕ bottom"]] },
          { id: "mirrorScope", type: "select", label: "Pages", value: "active", options: [["active", "Active page"], ["all", "All pages"]] },
        ] },
      ],
      actions: [{ label: "Mirror", run: mirror }],
    },
  ],
}));
