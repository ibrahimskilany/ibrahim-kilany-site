/* Folio & Sections — page numbers, running heads and numbering sections. */
const K = require("./lib.js");
const { indesign } = K;

const LABEL = "folio-kit";

function parentNames() {
  try { return [["*", "All parent pages"]].concat(K.toArray(K.app.activeDocument.masterSpreads).map((m) => [m.name, m.name])); } catch (e) { return [["*", "All parent pages"]]; }
}

function parents(doc) {
  const which = K.get("parent");
  const all = K.toArray(doc.masterSpreads);
  if (which === "*") return all;
  const m = all.filter((x) => x.name === which);
  if (!m.length) throw new Error("Parent page not found; press ↻.");
  return m;
}

function frameFor(page, pos, offset, h) {
  const pb = page.bounds;
  const mb = K.marginBox(page);
  const top = pos.indexOf("top") === 0;
  const y1 = top ? mb[0] - offset - h : mb[2] + offset;
  return [y1, mb[1], y1 + h, mb[3]];
}

function justify(page, pos) {
  const left = K.isLeftPage(page);
  if (/center/.test(pos)) return indesign.Justification.CENTER_ALIGN;
  const outside = /outside/.test(pos);
  // outside on a left page is the left edge
  if (outside) return left ? indesign.Justification.LEFT_ALIGN : indesign.Justification.RIGHT_ALIGN;
  return left ? indesign.Justification.RIGHT_ALIGN : indesign.Justification.LEFT_ALIGN;
}

function addFolios(doc) {
  const pos = K.get("pos");
  const offset = K.len("offset");
  const size = K.get("size");
  const prefix = K.get("prefix");
  const layer = K.ensureLayer(doc, "Folios", { top: true });
  let n = 0;
  parents(doc).forEach((ms) => {
    // replace earlier folios on this parent
    K.toArray(ms.pageItems).forEach((it) => { try { if (it.label === LABEL) it.remove(); } catch (e) { /* ok */ } });
    K.toArray(ms.pages).forEach((page) => {
      const tf = K.makeText(page, frameFor(page, pos, offset, size * 1.6), "", layer);
      tf.label = LABEL;
      const ip = () => tf.parentStory.insertionPoints.item(-1);
      if (K.get("withSection")) { ip().contents = indesign.SpecialCharacters.SECTION_MARKER; ip().contents = "  ·  "; }
      if (prefix) ip().contents = prefix;
      ip().contents = indesign.SpecialCharacters.AUTO_PAGE_NUMBER;
      if (K.get("ofTotal")) {
        ip().contents = " / ";
        try {
          const v = doc.textVariables.itemByName("Last Page Number");
          if (K.isValid(v)) ip().textVariableInstances.add({ associatedTextVariable: v });
        } catch (e) {
          try { const v = doc.textVariables.itemByName("Last Page Number"); const inst = ip().textVariableInstances.add(); inst.associatedTextVariable = v; } catch (e2) { /* ok */ }
        }
      }
      const t = tf.texts.item(0);
      t.pointSize = size;
      t.justification = justify(page, pos);
      tf.textFramePreferences.verticalJustification = pos.indexOf("top") === 0 ? indesign.VerticalJustification.BOTTOM_ALIGN : indesign.VerticalJustification.TOP_ALIGN;
      const style = K.get("pstyle");
      if (style) {
        const ps = doc.paragraphStyles.itemByName(style);
        if (K.isValid(ps)) { t.appliedParagraphStyle = ps; t.justification = justify(page, pos); }
      }
      n++;
    });
  });
  return "Added " + n + " folio frame(s) on parent pages.";
}

function removeFolios(doc) {
  let n = 0;
  K.toArray(doc.masterSpreads).forEach((ms) => K.toArray(ms.pageItems).forEach((it) => { try { if (it.label === LABEL) { it.remove(); n++; } } catch (e) { /* ok */ } }));
  return "Removed " + n + " folio frame(s).";
}

function section(doc) {
  const page = K.activePage();
  let sec = null;
  K.toArray(doc.sections).forEach((s) => { if (K.sameObj(s.pageStart, page)) sec = s; });
  if (!sec) sec = doc.sections.add(page);
  const start = K.int("start");
  const styleMap = { arabic: "ARABIC", upperRoman: "UPPER_ROMAN", lowerRoman: "LOWER_ROMAN", upperLetters: "UPPER_LETTERS", lowerLetters: "LOWER_LETTERS", arabicIndic: "ARABIC_ABJAD" };
  sec.continueNumbering = K.get("continue");
  if (!K.get("continue")) sec.pageNumberStart = start;
  try {
    const st = styleMap[K.get("numStyle")];
    if (st === "ARABIC_ABJAD") {
      // Arabic-Indic digits (١٢٣) are only on Middle-Eastern builds
      try { sec.pageNumberStyle = indesign.PageNumberStyle.ARABIC_ALIF_BA_TAH; } catch (e) { sec.pageNumberStyle = indesign.PageNumberStyle.ARABIC; }
    } else sec.pageNumberStyle = indesign.PageNumberStyle[st];
  } catch (e) { /* ok */ }
  sec.marker = K.get("marker") || "";
  sec.sectionPrefix = K.get("secPrefix") || "";
  try { sec.includeSectionPrefix = !!K.get("secPrefix"); } catch (e) { /* ok */ }
  return "Section starts on page " + page.name + ".";
}

function paraStyles() {
  try { return [["", "(none)"]].concat(K.toArray(K.app.activeDocument.allParagraphStyles).map((s) => [s.name, s.name])); } catch (e) { return [["", "(none)"]]; }
}

K.startPanel(() => ({
  id: "folio",
  title: "Folio & Sections",
  subtitle: "Page numbers, running heads & numbering",
  sections: [
    {
      title: "Page numbers",
      fields: [
        { id: "parent", type: "select", label: "Parent page", value: "*", options: parentNames },
        { id: "pos", type: "select", label: "Position", value: "bottom-outside", options: [
          ["bottom-outside", "Bottom outside"], ["bottom-center", "Bottom centre"], ["bottom-inside", "Bottom inside"],
          ["top-outside", "Top outside"], ["top-center", "Top centre"], ["top-inside", "Top inside"],
        ] },
        { type: "row", fields: [
          { id: "offset", type: "number", label: "Distance from margin", unit: true, value: 4 },
          { id: "size", type: "number", label: "Size", suffix: "pt", value: 8 },
        ] },
        { id: "prefix", type: "text", label: "Text before number", value: "" },
        { id: "withSection", type: "checkbox", label: "Running head: section marker before the number", value: false },
        { id: "ofTotal", type: "checkbox", label: "Show total (“3 / 24”)", value: false },
        { id: "pstyle", type: "select", label: "Paragraph style", value: "", options: paraStyles },
      ],
      actions: [
        { label: "Add folios", cta: true, run: addFolios },
        { label: "Remove", run: removeFolios },
      ],
    },
    {
      title: "Section at active page",
      fields: [
        { type: "row", fields: [
          { id: "start", type: "number", label: "Start at", value: 1, min: 1 },
          { id: "numStyle", type: "select", label: "Style", value: "arabic", options: [["arabic", "1, 2, 3"], ["lowerRoman", "i, ii, iii"], ["upperRoman", "I, II, III"], ["lowerLetters", "a, b, c"], ["upperLetters", "A, B, C"], ["arabicIndic", "أ، ب، ج (ME)"]] },
        ] },
        { id: "continue", type: "checkbox", label: "Continue from previous section", value: false },
        { type: "row", fields: [
          { id: "marker", type: "text", label: "Section marker", placeholder: "Chapter 1" },
          { id: "secPrefix", type: "text", label: "Prefix", placeholder: "A-" },
        ] },
      ],
      actions: [{ label: "Apply section", run: section }],
    },
  ],
}));
