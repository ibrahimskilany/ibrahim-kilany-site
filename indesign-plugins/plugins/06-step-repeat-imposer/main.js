/* Step & Repeat Imposer — gang business cards, labels and tickets N-up with cut marks. */
const K = require("./lib.js");

function selectionInfo() {
  const items = K.selectedItems();
  if (!items.length) throw new Error("Select the artwork to repeat (one object or a group).");
  const u = K.unionBounds(items);
  return { items, u, w: K.width(u), h: K.height(u) };
}

function area(doc, page) {
  const within = K.get("within");
  if (within === "page") return page.bounds;
  return K.marginBox(page);
}

function autoFit(doc) {
  const { w, h } = selectionInfo();
  const page = K.activePage();
  const a = area(doc, page);
  const gx = K.len("gapX"), gy = K.len("gapY");
  const cols = Math.max(1, Math.floor((K.width(a) + gx) / (w + gx)));
  const rows = Math.max(1, Math.floor((K.height(a) + gy) / (h + gy)));
  K.set("cols", cols);
  K.set("rows", rows);
  // try the artwork rotated too and report which gives more
  const rc = Math.floor((K.width(a) + gx) / (h + gx)) * Math.floor((K.height(a) + gy) / (w + gy));
  return cols + " × " + rows + " = " + cols * rows + " up." + (rc > cols * rows ? " Rotated 90° would give " + rc + " up." : "");
}

function impose(doc) {
  const { items, u, w, h } = selectionInfo();
  const cols = Math.max(1, K.int("cols")), rows = Math.max(1, K.int("rows"));
  const gx = K.len("gapX"), gy = K.len("gapY");
  let page = items[0].parentPage || K.activePage();
  if (K.get("newPage")) {
    page = doc.pages.add();
    const moved = items.map((it) => it.duplicate(page));
    items.splice(0, items.length, ...moved);
  }
  const a = area(doc, page);
  const totalW = cols * w + (cols - 1) * gx;
  const totalH = rows * h + (rows - 1) * gy;
  if (totalW > K.width(page.bounds) + 0.5 || totalH > K.height(page.bounds) + 0.5) {
    throw new Error("A " + cols + " × " + rows + " sheet (" + K.fmtLen(totalW) + " × " + K.fmtLen(totalH) + ") does not fit on the page.");
  }
  const left0 = K.get("center") ? (a[1] + a[3]) / 2 - totalW / 2 : a[1];
  const top0 = K.get("center") ? (a[0] + a[2]) / 2 - totalH / 2 : a[0];

  // move the original into the first cell
  const cur = K.unionBounds(items);
  items.forEach((it) => K.moveBy(it, left0 - cur[1], top0 - cur[0]));

  let copies = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === 0 && c === 0) continue;
      items.forEach((it) => {
        const d = it.duplicate();
        K.moveBy(d, c * (w + gx), r * (h + gy));
      });
      copies++;
    }
  }

  let marks = 0;
  if (K.get("cutMarks")) marks = cutMarks(doc, page, left0, top0, w, h, cols, rows, gx, gy);
  return "Imposed " + (copies + 1) + " up (" + cols + " × " + rows + ")" + (marks ? " with " + marks + " cut marks." : ".");
}

function cutMarks(doc, page, left0, top0, w, h, cols, rows, gx, gy) {
  const len = K.len("markLen"), off = K.len("markOff");
  const layer = K.ensureLayer(doc, "Cut Marks", { top: true, color: "RED" });
  const reg = K.swatch(doc, "Registration");
  const props = { strokeWeight: 0.25, strokeColor: reg };
  const xs = new Set(), ys = new Set();
  for (let c = 0; c < cols; c++) { xs.add(+(left0 + c * (w + gx)).toFixed(3)); xs.add(+(left0 + c * (w + gx) + w).toFixed(3)); }
  for (let r = 0; r < rows; r++) { ys.add(+(top0 + r * (h + gy)).toFixed(3)); ys.add(+(top0 + r * (h + gy) + h).toFixed(3)); }
  const top = top0, bottom = top0 + rows * h + (rows - 1) * gy;
  const left = left0, right = left0 + cols * w + (cols - 1) * gx;
  let n = 0;
  xs.forEach((x) => {
    K.makeLine(page, x, top - off, x, top - off - len, layer, props);
    K.makeLine(page, x, bottom + off, x, bottom + off + len, layer, props);
    n += 2;
  });
  ys.forEach((y) => {
    K.makeLine(page, left - off, y, left - off - len, y, layer, props);
    K.makeLine(page, right + off, y, right + off + len, y, layer, props);
    n += 2;
  });
  return n;
}

K.startPanel(() => ({
  id: "steprepeat",
  title: "Step & Repeat Imposer",
  subtitle: "N-up sheets for cards, labels & tickets",
  sections: [
    {
      title: "Layout",
      hint: "Select the artwork (include its bleed if the gaps leave room for it).",
      fields: [
        { type: "row", fields: [
          { id: "cols", type: "number", label: "Across", value: 2, min: 1 },
          { id: "rows", type: "number", label: "Down", value: 5, min: 1 },
        ] },
        { type: "row", fields: [
          { id: "gapX", type: "number", label: "H gap", unit: true, value: 0 },
          { id: "gapY", type: "number", label: "V gap", unit: true, value: 0 },
        ] },
        { type: "row", fields: [
          { id: "within", type: "select", label: "Fit inside", value: "margins", options: [["margins", "Margins"], ["page", "Page"]] },
          { id: "center", type: "checkbox", label: "Centre on sheet", value: true },
        ] },
        { id: "newPage", type: "checkbox", label: "Build on a new page", value: false },
      ],
      actions: [
        { label: "Auto-fit count", readOnly: true, run: autoFit },
        { label: "Impose", cta: true, run: impose },
      ],
    },
    {
      title: "Cut marks",
      fields: [
        { id: "cutMarks", type: "checkbox", label: "Add cut marks around the sheet", value: true },
        { type: "row", fields: [
          { id: "markLen", type: "number", label: "Length", unit: true, value: 5 },
          { id: "markOff", type: "number", label: "Offset", unit: true, value: 3 },
        ] },
      ],
    },
  ],
}));
