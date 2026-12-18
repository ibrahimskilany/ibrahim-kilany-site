/* Smart Captions — captions from file names and image metadata. */
const K = require("./lib.js");
const { indesign } = K;

const LABEL = "smart-caption";

function paraStyles() {
  try { return [["", "Create “Caption”"]].concat(K.toArray(K.app.activeDocument.allParagraphStyles).map((s) => [s.name, s.name])); } catch (e) { return [["", "Create “Caption”"]]; }
}

function frames(doc) {
  const scope = K.get("scope");
  let items;
  if (scope === "sel") items = K.selectedItems();
  else if (scope === "page") items = K.toArray(K.activePage().pageItems);
  else items = K.toArray(doc.allPageItems);
  return items.filter((it) => { try { return it.allGraphics.length > 0 && K.typeName(it) !== "Group" && it.parentPage; } catch (e) { return false; } });
}

function meta(g) {
  const out = { name: "", ext: "", title: "", description: "", author: "", copyright: "", ppi: "" };
  try {
    const link = g.itemLink;
    const n = link.name;
    out.ext = (n.match(/\.([^.]+)$/) || ["", ""])[1];
    out.name = n.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    try {
      const x = link.linkXmp;
      out.title = x.documentTitle || "";
      out.description = x.description || "";
      out.author = x.author || "";
      out.copyright = x.copyrightNotice || "";
    } catch (e) { /* no XMP */ }
  } catch (e) { /* embedded */ }
  try { const p = g.effectivePpi; out.ppi = Math.round(Math.min(p[0], p[1])) + " ppi"; } catch (e) { /* vector */ }
  return out;
}

function captionStyle(doc) {
  const name = K.get("pstyle");
  if (name) {
    const s = doc.paragraphStyles.itemByName(name);
    if (K.isValid(s)) return s;
    const all = K.toArray(doc.allParagraphStyles).filter((x) => x.name === name);
    if (all.length) return all[0];
  }
  let s = doc.paragraphStyles.itemByName("Caption");
  if (!K.isValid(s)) {
    s = doc.paragraphStyles.add();
    s.name = "Caption";
    s.pointSize = 7.5;
    s.leading = 9;
    try { s.fontStyle = "Italic"; } catch (e) { /* ok */ }
  }
  return s;
}

function build(doc) {
  const list = frames(doc);
  if (!list.length) throw new Error("No image frames found in the chosen scope.");
  const tpl = K.get("template");
  const pos = K.get("pos");
  const gap = K.len("gap");
  const h = K.len("height");
  const style = captionStyle(doc);
  const layer = K.get("ownLayer") ? K.ensureLayer(doc, "Captions", { top: true }) : null;
  let num = K.int("startNum");
  let n = 0;

  // sort in reading order so figure numbers run naturally
  list.sort((a, b) => {
    const pa = a.parentPage.documentOffset, pb = b.parentPage.documentOffset;
    if (pa !== pb) return pa - pb;
    const ga = a.geometricBounds, gb = b.geometricBounds;
    return (ga[0] - gb[0]) || (ga[1] - gb[1]);
  });

  list.forEach((fr) => {
    const m = meta(fr.allGraphics[0]);
    const text = tpl
      .replace(/\{n\}/g, String(num))
      .replace(/\{name\}/g, m.name)
      .replace(/\{ext\}/g, m.ext)
      .replace(/\{title\}/g, m.title || m.name)
      .replace(/\{description\}/g, m.description || m.title || m.name)
      .replace(/\{author\}/g, m.author)
      .replace(/\{copyright\}/g, m.copyright)
      .replace(/\{ppi\}/g, m.ppi)
      .replace(/\s+([,·|])\s*$/, "").trim();
    const g = fr.geometricBounds;
    let b;
    if (pos === "below") b = [g[2] + gap, g[1], g[2] + gap + h, g[3]];
    else if (pos === "above") b = [g[0] - gap - h, g[1], g[0] - gap, g[3]];
    else if (pos === "right") b = [g[0], g[3] + gap, g[2], g[3] + gap + K.len("sideWidth")];
    else b = [g[0], g[1] - gap - K.len("sideWidth"), g[2], g[1] - gap];
    const tf = K.makeText(fr.parentPage, b, text, layer);
    tf.label = LABEL;
    tf.texts.item(0).appliedParagraphStyle = style;
    if (pos === "above") tf.textFramePreferences.verticalJustification = indesign.VerticalJustification.BOTTOM_ALIGN;
    if (K.get("autoHeight") && (pos === "below" || pos === "above")) {
      try {
        const tp = tf.textFramePreferences;
        tp.autoSizingType = indesign.AutoSizingTypeEnum.HEIGHT_ONLY;
        // grow away from the image
        tp.autoSizingReferencePoint = pos === "below" ? indesign.AutoSizingReferenceEnum.TOP_CENTER_POINT : indesign.AutoSizingReferenceEnum.BOTTOM_CENTER_POINT;
      } catch (e) { /* ok */ }
    }
    if (K.get("group") && !layer) {
      try { fr.parentPage.groups.add([fr, tf]); } catch (e) { /* ok */ }
    }
    num++;
    n++;
  });
  return "Added " + n + " caption(s).";
}

function remove(doc) {
  let n = 0;
  K.toArray(doc.allPageItems).forEach((it) => { try { if (it.label === LABEL) { it.remove(); n++; } } catch (e) { /* ok */ } });
  return "Removed " + n + " caption(s).";
}

K.startPanel(() => ({
  id: "smartcaptions",
  title: "Smart Captions",
  subtitle: "Captions & credits from image metadata",
  sections: [
    {
      title: "Content",
      fields: [
        { id: "template", type: "text", label: "Template", value: "Fig. {n} — {description}" },
        { type: "note", text: "Tokens: {n} {name} {ext} {title} {description} {author} {copyright} {ppi}. Metadata is read from each image's XMP (Bridge / Lightroom / Photoshop)." },
        { type: "row", fields: [
          { id: "startNum", type: "number", label: "First number", value: 1 },
          { id: "scope", type: "select", label: "Images", value: "sel", options: [["sel", "Selected"], ["page", "Active page"], ["doc", "Whole document"]] },
        ] },
      ],
    },
    {
      title: "Placement",
      fields: [
        { type: "row", fields: [
          { id: "pos", type: "select", label: "Position", value: "below", options: [["below", "Below"], ["above", "Above"], ["right", "Right"], ["left", "Left"]] },
          { id: "gap", type: "number", label: "Gap", unit: true, value: 2 },
        ] },
        { type: "row", fields: [
          { id: "height", type: "number", label: "Height", unit: true, value: 8 },
          { id: "sideWidth", type: "number", label: "Side width", unit: true, value: 35 },
        ] },
        { id: "pstyle", type: "select", label: "Paragraph style", value: "", options: paraStyles },
        { id: "autoHeight", type: "checkbox", label: "Auto-size caption height", value: true },
        { id: "ownLayer", type: "checkbox", label: "Put captions on a “Captions” layer", value: false },
        { id: "group", type: "checkbox", label: "Group caption with its image", value: true },
      ],
      actions: [
        { label: "Add captions", cta: true, run: build },
        { label: "Remove captions", run: remove },
      ],
    },
  ],
}));
