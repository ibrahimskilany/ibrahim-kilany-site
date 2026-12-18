/* Placeholder Kit — dummy text in several languages and labelled image placeholders. */
const K = require("./lib.js");
const { indesign } = K;

const TEXT = {
  english: [
    "Good design is as little design as possible. It concentrates on the essential aspects, and the products are not burdened with non-essentials.",
    "A grid gives a page its rhythm. Columns, margins and gutters create a structure that the reader feels long before they notice it.",
    "Typography is the craft of endowing human language with a durable visual form. Every choice of size, weight and spacing changes how a sentence is heard.",
    "White space is not empty space. It frames the content, guides the eye and gives each element on the page room to breathe.",
  ],
  arabic: [
    "التصميم الجيد هو أقل قدر ممكن من التصميم، فهو يركز على الجوانب الأساسية ولا يثقل المنتج بما ليس ضرورياً.",
    "تمنح الشبكة الصفحة إيقاعها، فالأعمدة والهوامش والفواصل تخلق بنية يشعر بها القارئ قبل أن يلاحظها.",
    "الطباعة فن إعطاء اللغة شكلاً بصرياً يدوم، وكل اختيار للحجم والوزن والمسافات يغيّر الطريقة التي تُقرأ بها الجملة.",
    "المساحة البيضاء ليست فراغاً، بل هي إطار للمحتوى يوجّه العين ويمنح كل عنصر في الصفحة مساحة للتنفس.",
  ],
  latin: [
    "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
    "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
    "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.",
    "Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
  ],
  french: [
    "Le bon design, c'est le moins de design possible. Il se concentre sur l'essentiel et n'encombre pas le produit de superflu.",
    "La grille donne son rythme à la page : colonnes, marges et gouttières créent une structure que le lecteur ressent avant de la voir.",
  ],
};

function frames(doc, kind) {
  const scope = K.get("scope");
  let items;
  if (scope === "sel") items = K.selectedItems();
  else if (scope === "page") items = K.toArray(K.activePage().allPageItems);
  else items = K.toArray(doc.allPageItems);
  return items.filter((it) => {
    const t = K.typeName(it);
    if (kind === "text") return t === "TextFrame" && (scope === "sel" || !String(it.parentStory.contents).length);
    if (!/Rectangle|Oval|Polygon/.test(t)) return false;
    try { return it.allGraphics.length === 0 && (scope === "sel" || it.fillColor.name === "None"); } catch (e) { return false; }
  });
}

function fillText(doc) {
  const lang = K.get("lang");
  const list = frames(doc, "text");
  if (!list.length) throw new Error("No empty text frames found (or none selected).");
  list.forEach((tf) => {
    if (lang === "builtin") {
      tf.contents = indesign.TextFrameContents.PLACEHOLDER_TEXT;
      return;
    }
    const paras = TEXT[lang];
    const story = tf.parentStory;
    let i = 0;
    story.contents = paras[0];
    if (K.get("fit")) {
      // add paragraphs until the frame overflows, then trim back word by word
      while (!tf.overflows && i < 60) { i++; story.insertionPoints.item(-1).contents = "\r" + paras[i % paras.length]; }
      let guard = 0;
      while (tf.overflows && guard++ < 400) {
        const words = story.words;
        if (!words.length) break;
        words.item(-1).remove();
      }
      // tidy the last paragraph's end
      const txt = String(story.contents).replace(/[\s,;:]+$/, "");
      if (!/[.!?؟]$/.test(txt)) story.insertionPoints.item(-1).contents = ".";
      while (tf.overflows && story.characters.length > 1) story.characters.item(-2).remove();
    } else {
      for (let p = 1; p < K.int("paras"); p++) story.insertionPoints.item(-1).contents = "\r" + paras[p % paras.length];
    }
    if (lang === "arabic") {
      try {
        story.texts.item(0).paragraphDirection = indesign.ParagraphDirectionOptions.RIGHT_TO_LEFT_DIRECTION;
        story.texts.item(0).composer = "Adobe World-Ready Paragraph Composer";
        story.texts.item(0).justification = indesign.Justification.RIGHT_ALIGN;
      } catch (e) { /* ME features unavailable */ }
    }
  });
  return "Filled " + list.length + " text frame(s).";
}

function imagePlaceholders(doc) {
  const list = frames(doc, "graphic");
  if (!list.length) throw new Error("No empty graphic frames found (or none selected).");
  const gray = K.ensureColor(doc, "Placeholder Grey", [0, 0, 0, 15]);
  const dark = K.ensureColor(doc, "Placeholder Line", [0, 0, 0, 45]);
  const layer = K.ensureLayer(doc, "Placeholders", { top: true });
  const label = K.get("label");
  let n = 0;
  list.forEach((fr) => {
    const page = fr.parentPage;
    if (!page) return;
    fr.fillColor = gray;
    const g = fr.geometricBounds;
    if (K.get("cross")) {
      K.makeLine(page, g[1], g[0], g[3], g[2], layer, { strokeColor: dark, strokeWeight: 0.5 });
      K.makeLine(page, g[3], g[0], g[1], g[2], layer, { strokeColor: dark, strokeWeight: 0.5 });
    }
    if (label !== "none") {
      const w = K.width(g), hh = K.height(g);
      let txt = K.fmtLen(w, 1) + " × " + K.fmtLen(hh, 1);
      if (label === "ratio") { const r = w / hh; txt += "  (" + (r >= 1 ? K.round(r, 2) + ":1" : "1:" + K.round(1 / r, 2)) + ")"; }
      if (label === "px") txt = Math.round(w / 72 * 300) + " × " + Math.round(hh / 72 * 300) + " px @300 ppi";
      const cy = (g[0] + g[2]) / 2;
      const tf = K.makeText(page, [cy - 8, g[1] + 4, cy + 8, g[3] - 4], txt, layer);
      try {
        const t = tf.texts.item(0);
        t.pointSize = Math.max(5, Math.min(10, (g[3] - g[1]) / 14));
        t.justification = indesign.Justification.CENTER_ALIGN;
        t.fillColor = dark;
        tf.textFramePreferences.verticalJustification = indesign.VerticalJustification.CENTER_ALIGN;
        tf.fillColor = gray;
      } catch (e) { /* ok */ }
    }
    n++;
  });
  return "Marked " + n + " image placeholder(s). Placing an image later keeps the frame; delete the “Placeholders” layer to clean up.";
}

function removeMarks(doc) {
  const l = K.findLayer(doc, "Placeholders");
  if (l) l.remove();
  const gray = K.swatch(doc, "Placeholder Grey");
  let n = 0;
  if (gray) {
    K.toArray(doc.allPageItems).forEach((it) => {
      try { if (it.fillColor && it.fillColor.name === "Placeholder Grey") { it.fillColor = K.swatch(doc, "None"); n++; } } catch (e) { /* ok */ }
    });
  }
  return "Removed placeholder marks" + (n ? " and grey fill from " + n + " frame(s)." : ".");
}

K.startPanel(() => ({
  id: "placeholderkit",
  title: "Placeholder Kit",
  subtitle: "Dummy text & image placeholders for mock-ups",
  sections: [
    {
      title: "Scope",
      fields: [{ id: "scope", type: "select", label: "Fill", value: "sel", options: [["sel", "Selected frames"], ["page", "Empty frames on this page"], ["doc", "Empty frames in document"]] }],
    },
    {
      title: "Placeholder text",
      fields: [
        { id: "lang", type: "select", label: "Language", value: "english", options: [["english", "English"], ["arabic", "Arabic (RTL)"], ["latin", "Lorem ipsum"], ["french", "French"], ["builtin", "InDesign built-in"]] },
        { type: "row", fields: [
          { id: "fit", type: "checkbox", label: "Fill frame exactly", value: true },
          { id: "paras", type: "number", label: "Else paragraphs", value: 2, min: 1 },
        ] },
      ],
      actions: [{ label: "Fill text", cta: true, run: fillText }],
    },
    {
      title: "Image placeholders",
      fields: [
        { type: "row", fields: [
          { id: "cross", type: "checkbox", label: "Draw ×", value: true },
          { id: "label", type: "select", label: "Label", value: "size", options: [["size", "Size"], ["ratio", "Size + ratio"], ["px", "Pixels @300 ppi"], ["none", "None"]] },
        ] },
      ],
      actions: [
        { label: "Mark frames", cta: true, run: imagePlaceholders },
        { label: "Remove marks", run: removeMarks },
      ],
    },
  ],
}));
