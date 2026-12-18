/* GridForge — structures, modular grids and baseline grids. */
const K = require("./lib.js");
const { indesign } = K;

function targetPages(doc, scope) {
  if (scope === "active") return [K.activePage()];
  if (scope === "parent") {
    const p = K.activePage();
    const m = p.appliedMaster;
    if (!m || !K.isValid(m)) throw new Error("The active page has no parent page applied.");
    return K.toArray(m.pages);
  }
  return K.toArray(doc.pages);
}

function clearGuides(pages) {
  let n = 0;
  pages.forEach((p) => {
    K.toArray(p.guides).forEach((g) => { if (!g.locked) { g.remove(); n++; } });
  });
  return n;
}

function setMargins(page, top, bottom, inside, outside) {
  const m = page.marginPreferences;
  m.top = top;
  m.bottom = bottom;
  // marginPreferences.left is the inside margin on facing pages
  m.left = inside;
  m.right = outside;
}

/* ---------------- Modular grid ---------------- */
function buildGrid(doc) {
  const cols = Math.max(1, K.int("cols"));
  const rows = Math.max(1, K.int("rows"));
  const colGut = K.len("colGutter");
  let rowGut = K.len("rowGutter");
  const top = K.len("mTop"), bottom = K.len("mBottom"), inside = K.len("mInside"), outside = K.len("mOutside");
  const lock = K.get("lockBaseline");
  const pages = targetPages(doc, K.get("scope"));
  if (K.get("clear")) clearGuides(pages);

  const leading = doc.gridPreferences.baselineDivision;
  let info = "";
  pages.forEach((page) => {
    let bottomMargin = bottom;
    const pb = page.bounds;
    const ph = K.height(pb);
    let rowH;
    if (lock) {
      // Müller-Brockmann: rows and gutters are whole numbers of baseline lines
      rowGut = leading;
      const lines = Math.floor((ph - top - bottom + rowGut) / leading);
      const linesPerRow = Math.floor((lines + 1) / rows) - 1;
      if (linesPerRow < 1) throw new Error("Not enough baseline lines for " + rows + " rows; reduce rows or leading.");
      rowH = linesPerRow * leading;
      bottomMargin = ph - top - (rows * rowH + (rows - 1) * rowGut);
      info = " Rows: " + linesPerRow + " lines each; bottom margin adjusted to " + K.fmtLen(bottomMargin) + ".";
    } else {
      rowH = (ph - top - bottom - rowGut * (rows - 1)) / rows;
      if (rowH <= 0) throw new Error("Margins and gutters leave no room for rows.");
    }
    setMargins(page, top, bottomMargin, inside, outside);
    const m = page.marginPreferences;
    m.columnCount = cols;
    m.columnGutter = colGut;

    if (rows > 1 && K.get("rowGuides")) {
      for (let r = 1; r < rows; r++) {
        const y = pb[0] + top + r * rowH + (r - 1) * rowGut;
        K.addGuide(page, "h", y, "CYAN");
        if (rowGut > 0) K.addGuide(page, "h", y + rowGut, "CYAN");
      }
    }
  });
  if (lock) {
    doc.gridPreferences.baselineStart = top;
    try { doc.gridPreferences.baselineGridRelativeOption = indesign.BaselineGridRelativeOption.TOP_OF_PAGE_OF_BASELINE_GRID_RELATIVE_OPTION; } catch (e) { /* older versions */ }
  }
  return cols + " × " + rows + " grid on " + pages.length + " page(s)." + info;
}

/* ---------------- Baseline ---------------- */
function baseline(doc) {
  const leading = K.get("leading");
  if (leading <= 0) throw new Error("Leading must be positive.");
  const gp = doc.gridPreferences;
  gp.baselineDivision = leading + "pt";
  const start = K.get("baseStart");
  const page = K.activePage();
  if (start === "margin") {
    try { gp.baselineGridRelativeOption = indesign.BaselineGridRelativeOption.TOP_OF_MARGIN_OF_BASELINE_GRID_RELATIVE_OPTION; } catch (e) { /* ok */ }
    gp.baselineStart = 0;
  } else {
    try { gp.baselineGridRelativeOption = indesign.BaselineGridRelativeOption.TOP_OF_PAGE_OF_BASELINE_GRID_RELATIVE_OPTION; } catch (e) { /* ok */ }
    gp.baselineStart = page.marginPreferences.top;
  }
  gp.baselineGridShown = true;
  if (K.get("snapBody")) {
    const ps = doc.paragraphStyles.itemByName("Body");
    if (K.isValid(ps)) { ps.leading = leading; ps.alignToBaseline = true; }
  }
  return "Baseline grid every " + leading + " pt.";
}

/* ---------------- Classic structures ---------------- */
const STRUCTURES = {
  thirds: "Rule of thirds", golden: "Golden section", center: "Centre lines", quarters: "Quarters",
  fibonacci: "Fibonacci columns", canon: "Van de Graaf canon (margins)", web12: "12-column grid", diagonals: "Diagonals (non-printing lines)",
};

function structure(doc) {
  const kind = K.get("structure");
  const pages = targetPages(doc, K.get("structScope"));
  let layer = null;
  pages.forEach((page) => {
    const pb = page.bounds;
    const w = K.width(pb), hgt = K.height(pb);
    const vg = (f) => K.addGuide(page, "v", pb[1] + w * f, "MAGENTA");
    const hg = (f) => K.addGuide(page, "h", pb[0] + hgt * f, "MAGENTA");
    switch (kind) {
      case "thirds": [1 / 3, 2 / 3].forEach((f) => { vg(f); hg(f); }); break;
      case "golden": [0.381966, 0.618034].forEach((f) => { vg(f); hg(f); }); break;
      case "center": vg(0.5); hg(0.5); break;
      case "quarters": [0.25, 0.5, 0.75].forEach((f) => { vg(f); hg(f); }); break;
      case "canon": {
        // Van de Graaf / Tschichold canon: 2:3:4:6 margins on a 9×9 division
        setMargins(page, hgt / 9, (2 * hgt) / 9, w / 9, (2 * w) / 9);
        break;
      }
      case "fibonacci": {
        const seq = [1, 1, 2, 3, 5, 8, 13];
        const sum = seq.reduce((a, b) => a + b, 0);
        let acc = 0;
        seq.slice(0, -1).forEach((s) => { acc += s; vg(acc / sum); });
        break;
      }
      case "web12": {
        const m = page.marginPreferences;
        m.columnCount = 12;
        m.columnGutter = K.len("structGutter");
        break;
      }
      case "diagonals": {
        layer = layer || K.ensureLayer(doc, "Structure (non-printing)", { printable: false, color: "MAGENTA" });
        const props = { strokeWeight: 0.5, nonprinting: true };
        const reg = K.swatch(doc, "Registration");
        if (reg) props.strokeColor = reg;
        K.makeLine(page, pb[1], pb[0], pb[3], pb[2], layer, props);
        K.makeLine(page, pb[3], pb[0], pb[1], pb[2], layer, props);
        break;
      }
      default: throw new Error("Unknown structure.");
    }
  });
  return "Applied “" + STRUCTURES[kind] + "” to " + pages.length + " page(s).";
}

/* ---------------- Module frames ---------------- */
function moduleFrames(doc) {
  const page = K.activePage();
  const m = page.marginPreferences;
  const box = K.marginBox(page);
  const cols = m.columnCount;
  const colGut = m.columnGutter;
  // row edges come from horizontal guides inside the live area
  const ys = [box[0]];
  K.toArray(page.guides).forEach((g) => {
    if (K.enumIs(g.orientation, indesign.HorizontalOrVertical.HORIZONTAL) && g.location > box[0] + 0.1 && g.location < box[2] - 0.1) ys.push(g.location);
  });
  ys.push(box[2]);
  ys.sort((a, b) => a - b);
  const rowsRanges = [];
  // guides come in pairs when a row gutter exists: [start,end] of each row
  const gutterPairs = (ys.length - 2) % 2 === 0 && ys.length > 2;
  if (gutterPairs) for (let i = 0; i < ys.length; i += 2) rowsRanges.push([ys[i], ys[i + 1]]);
  else for (let i = 0; i < ys.length - 1; i++) rowsRanges.push([ys[i], ys[i + 1]]);

  const colW = (K.width(box) - colGut * (cols - 1)) / cols;
  const layer = K.ensureLayer(doc, "Grid Modules");
  const type = K.get("moduleType");
  let n = 0;
  rowsRanges.forEach(([y1, y2]) => {
    for (let c = 0; c < cols; c++) {
      const x1 = box[1] + c * (colW + colGut);
      const b = [y1, x1, y2, x1 + colW];
      if (type === "text") K.makeText(page, b, "", layer); else K.makeRect(page, b, layer);
      n++;
    }
  });
  return "Created " + n + " module frames (" + cols + " columns × " + rowsRanges.length + " rows).";
}

function clear(doc) {
  const n = clearGuides(targetPages(doc, K.get("clearScope")));
  return "Removed " + n + " ruler guides.";
}

K.startPanel(() => ({
  id: "gridforge",
  title: "GridForge",
  subtitle: "Structures, modular grids & baseline grids",
  sections: [
    {
      title: "Modular grid",
      fields: [
        { type: "row", fields: [
          { id: "cols", type: "number", label: "Columns", value: 6, min: 1 },
          { id: "rows", type: "number", label: "Rows", value: 6, min: 1 },
        ] },
        { type: "row", fields: [
          { id: "colGutter", type: "number", label: "Column gutter", unit: true, value: 4 },
          { id: "rowGutter", type: "number", label: "Row gutter", unit: true, value: 4 },
        ] },
        { type: "row", fields: [
          { id: "mTop", type: "number", label: "Top", unit: true, value: 15 },
          { id: "mBottom", type: "number", label: "Bottom", unit: true, value: 20 },
        ] },
        { type: "row", fields: [
          { id: "mInside", type: "number", label: "Inside", unit: true, value: 15 },
          { id: "mOutside", type: "number", label: "Outside", unit: true, value: 15 },
        ] },
        { id: "scope", type: "select", label: "Apply to", value: "all", options: [["active", "Active page"], ["all", "All pages"], ["parent", "Parent page of active page"]] },
        { id: "rowGuides", type: "checkbox", label: "Add row guides", value: true },
        { id: "lockBaseline", type: "checkbox", label: "Lock rows to the baseline grid", value: false },
        { id: "clear", type: "checkbox", label: "Clear existing guides first", value: true },
      ],
      actions: [{ label: "Build grid", cta: true, run: buildGrid }],
    },
    {
      title: "Baseline grid",
      fields: [
        { type: "row", fields: [
          { id: "leading", type: "number", label: "Leading", suffix: "pt", value: 14 },
          { id: "baseStart", type: "select", label: "Starts at", value: "margin", options: [["margin", "Top margin"], ["page", "Top of page + margin"]] },
        ] },
        { id: "snapBody", type: "checkbox", label: "Set “Body” style leading and align it to the grid", value: false },
      ],
      actions: [{ label: "Set baseline grid", run: baseline }],
    },
    {
      title: "Classic structures",
      fields: [
        { id: "structure", type: "select", label: "Structure", value: "thirds", options: Object.keys(STRUCTURES).map((k) => [k, STRUCTURES[k]]) },
        { type: "row", fields: [
          { id: "structScope", type: "select", label: "Apply to", value: "active", options: [["active", "Active page"], ["all", "All pages"], ["parent", "Parent page"]] },
          { id: "structGutter", type: "number", label: "12-col gutter", unit: true, value: 4 },
        ] },
      ],
      actions: [{ label: "Apply structure", run: structure }],
    },
    {
      title: "Fill grid with frames",
      hint: "Uses the active page's columns and row guides.",
      fields: [
        { id: "moduleType", type: "select", label: "Frame type", value: "rect", options: [["rect", "Empty frames"], ["text", "Text frames"]] },
      ],
      actions: [{ label: "Create module frames", run: moduleFrames }],
    },
    {
      title: "Clean up",
      fields: [{ id: "clearScope", type: "select", label: "Remove guides from", value: "active", options: [["active", "Active page"], ["all", "All pages"], ["parent", "Parent page"]] }],
      actions: [{ label: "Remove guides", run: clear }],
    },
  ],
}));
