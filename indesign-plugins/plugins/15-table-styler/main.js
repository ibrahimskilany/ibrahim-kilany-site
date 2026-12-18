/* Table Styler — header rows, zebra stripes, rules and column widths in one pass. */
const K = require("./lib.js");
const { indesign } = K;

function swatchNames() {
  try { return K.toArray(K.app.activeDocument.swatches).map((s) => s.name).filter((n) => n !== "Registration"); } catch (e) { return ["None", "Paper", "Black"]; }
}

function tablesFrom(doc) {
  if (K.get("scope") === "doc") {
    const out = [];
    K.toArray(doc.stories).forEach((s) => K.toArray(s.tables).forEach((t) => out.push(t)));
    if (!out.length) throw new Error("The document has no tables.");
    return out;
  }
  const out = [];
  K.selection().forEach((s) => {
    let x = s;
    for (let i = 0; i < 6 && x; i++) {
      const t = K.typeName(x);
      if (t === "Table") { out.push(x); return; }
      if (t === "Cell" || t === "Row" || t === "Column") { out.push(x.parent); return; }
      if (x.tables && x.tables.length && t !== "Document") { K.toArray(x.tables).forEach((tb) => out.push(tb)); return; }
      if (t === "TextFrame" && x.parentStory) { K.toArray(x.parentStory.tables).forEach((tb) => out.push(tb)); return; }
      try { x = x.parent; } catch (e) { x = null; }
    }
  });
  if (!out.length) throw new Error("Put the cursor in a table, select a table or its text frame, or choose “All tables”.");
  return out;
}

function sw(doc, name) {
  return K.swatch(doc, name) || K.swatch(doc, "None");
}

function style(doc) {
  const tables = tablesFrom(doc);
  const headerRows = Math.max(0, K.int("headerRows"));
  const headFill = sw(doc, K.get("headFill"));
  const stripe = sw(doc, K.get("stripe"));
  const rule = sw(doc, K.get("rule"));
  const ruleW = K.get("ruleWeight");
  const inset = K.len("inset");

  tables.forEach((t) => {
    // header rows
    const rows = K.toArray(t.rows);
    const n = Math.min(headerRows, Math.max(0, rows.length - 1));
    try { if (n > 0) t.headerRowCount = n; } catch (e) { rows.slice(0, n).forEach((r) => { try { r.rowType = indesign.RowTypes.HEADER_ROW; } catch (e2) { /* ok */ } }); }
    // zebra stripes
    if (K.get("zebra")) {
      try {
        t.alternatingFills = indesign.AlternatingFillsTypes.ALTERNATING_ROWS;
        t.startRowFillColor = stripe;
        t.startRowFillTint = K.get("stripeTint");
        t.startRowFillCount = 1;
        t.endRowFillColor = sw(doc, "None");
        t.endRowFillCount = 1;
        t.skipFirstAlternatingFillRows = 0;
      } catch (e) { console.warn(e); }
    } else {
      try { t.alternatingFills = indesign.AlternatingFillsTypes.NO_ALTERNATING_PATTERN; } catch (e) { /* ok */ }
    }
    // cells: rules + inset
    const cells = K.toArray(t.cells);
    cells.forEach((c) => {
      try {
        c.topInset = c.bottomInset = c.leftInset = c.rightInset = inset;
        c.leftEdgeStrokeWeight = K.get("vRules") ? ruleW : 0;
        c.rightEdgeStrokeWeight = K.get("vRules") ? ruleW : 0;
        c.topEdgeStrokeWeight = ruleW;
        c.bottomEdgeStrokeWeight = ruleW;
        c.topEdgeStrokeColor = c.bottomEdgeStrokeColor = c.leftEdgeStrokeColor = c.rightEdgeStrokeColor = rule;
        c.verticalJustification = indesign.VerticalJustification.CENTER_ALIGN;
      } catch (e) { /* ok */ }
    });
    // header look
    rows.slice(0, Math.max(n, K.get("styleFirst") ? 1 : 0)).forEach((r) => {
      K.toArray(r.cells).forEach((c) => {
        try {
          c.fillColor = headFill;
          c.fillTint = 100;
          c.bottomEdgeStrokeWeight = ruleW * 2;
          const txt = c.texts.item(0);
          if (K.get("headBold")) { try { txt.fontStyle = "Bold"; } catch (e) { /* font lacks Bold */ } }
          if (K.get("headWhite")) txt.fillColor = sw(doc, "Paper");
        } catch (e) { /* ok */ }
      });
    });
    if (K.get("equalCols")) equalize(t);
  });
  return "Styled " + tables.length + " table(s).";
}

function equalize(t) {
  let frame;
  try { frame = t.parent; } catch (e) { return; }
  if (!frame || !frame.geometricBounds) return;
  let insets = 0;
  try {
    const i = frame.textFramePreferences.insetSpacing;
    insets = Array.isArray(i) ? i[1] + i[3] : i * 2;
  } catch (e) { /* ok */ }
  let colsInFrame = 1, gutter = 0;
  try { colsInFrame = frame.textFramePreferences.textColumnCount; gutter = frame.textFramePreferences.textColumnGutter; } catch (e) { /* ok */ }
  const g = frame.geometricBounds;
  const avail = (K.width(g) - insets - gutter * (colsInFrame - 1)) / colsInFrame;
  const cols = K.toArray(t.columns);
  cols.forEach((c) => { c.width = avail / cols.length; });
}

function textToTable(doc) {
  const sel = K.selection()[0];
  if (!sel || !sel.convertToTable || sel.geometricBounds) throw new Error("Select tab-separated text first.");
  const sep = K.get("sep") === "comma" ? "," : K.get("sep") === "semicolon" ? ";" : "\t";
  sel.convertToTable(sep, "\r");
  return "Converted the selection to a table. Click inside it and press “Style tables”.";
}

K.startPanel(() => ({
  id: "tablestyler",
  title: "Table Styler",
  subtitle: "Readable tables in one click",
  sections: [
    {
      title: "Convert",
      fields: [{ id: "sep", type: "select", label: "Column separator", value: "tab", options: [["tab", "Tab"], ["comma", "Comma"], ["semicolon", "Semicolon"]] }],
      actions: [{ label: "Text → table", run: textToTable }],
    },
    {
      title: "Style",
      fields: [
        { id: "scope", type: "select", label: "Tables", value: "sel", options: [["sel", "Selected table"], ["doc", "All tables in document"]] },
        { type: "row", fields: [
          { id: "headerRows", type: "number", label: "Header rows", value: 1, min: 0 },
          { id: "headFill", type: "select", label: "Header fill", value: "Black", options: swatchNames },
        ] },
        { type: "row", fields: [
          { id: "headBold", type: "checkbox", label: "Bold header", value: true },
          { id: "headWhite", type: "checkbox", label: "White header text", value: true },
        ] },
        { id: "styleFirst", type: "checkbox", label: "Style first row even without header rows", value: true },
        { type: "row", fields: [
          { id: "zebra", type: "checkbox", label: "Zebra stripes", value: true },
          { id: "stripe", type: "select", label: "Stripe", value: "Black", options: swatchNames },
          { id: "stripeTint", type: "number", label: "Tint %", value: 8 },
        ] },
        { type: "row", fields: [
          { id: "rule", type: "select", label: "Rules", value: "Black", options: swatchNames },
          { id: "ruleWeight", type: "number", label: "Weight", suffix: "pt", value: 0.5 },
        ] },
        { type: "row", fields: [
          { id: "vRules", type: "checkbox", label: "Vertical rules", value: false },
          { id: "inset", type: "number", label: "Cell inset", unit: true, value: 1.5 },
        ] },
        { id: "equalCols", type: "checkbox", label: "Equal column widths to fill the frame", value: true },
      ],
      actions: [{ label: "Style tables", cta: true, run: style }],
    },
  ],
}));
