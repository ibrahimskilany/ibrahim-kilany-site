/* Contrast Checker — WCAG 2.x contrast ratios for text and graphics, with fixes. */
const K = require("./lib.js");
const C = require("./color.js");
const { indesign } = K;

const LEVELS = [
  ["AA · body text", 4.5], ["AA · large text", 3], ["AAA · body text", 7], ["AAA · large text", 4.5], ["Graphics & UI", 3],
];

function swatchOptions() {
  try {
    const doc = K.app.activeDocument;
    return [["", "— hex below —"]].concat(K.toArray(doc.swatches).map((s) => s.name).filter((n) => n !== "None" && n !== "Registration").map((n) => [n, n]));
  } catch (e) { return [["", "— hex below —"]]; }
}

function isLarge(pt, bold) { return pt >= 18 || (bold && pt >= 14); }

function isBold(t) {
  try { return /bold|black|heavy|semibold|demi/i.test(String(t.fontStyle)); } catch (e) { return false; }
}

/** Colour of a field pair: swatch if chosen, else hex. Returns { rgb, label }. */
function pick(doc, which) {
  const sw = K.get(which + "Swatch");
  if (sw && doc) {
    const d = C.describe(doc, doc.swatches.itemByName(sw));
    if (!d) throw new Error("“" + sw + "” is not a solid colour.");
    return { rgb: d.rgb, label: sw + " " + d.hex };
  }
  const hex = K.get(which + "Hex");
  return { rgb: C.hexToRgb(hex), label: C.rgbToHex(C.hexToRgb(hex)) };
}

function verdictRows(ratio, large) {
  return LEVELS.map(([name, need]) => {
    const relevant = large === undefined || (/large/.test(name) ? large : /body/.test(name) ? !large : true);
    const pass = ratio >= need;
    return { text: (pass ? "✔ " : "✖ ") + name + " — needs " + need + ":1", level: pass ? "ok" : relevant ? "err" : "warn" };
  });
}

/** Lightness search: the closest colour to `fg` (same hue) that reaches `target` against `bg`. */
function suggest(fg, bg, target) {
  const [h, s, l] = C.rgbToHsl(fg);
  let best = null;
  for (const dir of [-1, 1]) {
    for (let step = 0; step <= 100; step++) {
      const nl = l + dir * step / 100;
      if (nl < 0 || nl > 1) break;
      const rgb = C.hslToRgb([h, s, nl]);
      if (C.contrast(rgb, bg) >= target) {
        if (!best || step < best.step) best = { rgb, step };
        break;
      }
    }
  }
  return best ? best.rgb : null;
}

let lastSuggestion = null;

function check(doc) {
  const fg = pick(doc, "fg");
  const bg = pick(doc, "bg");
  const ratio = C.contrast(fg.rgb, bg.rgb);
  const pt = K.get("pt");
  const large = isLarge(pt, K.get("bold"));
  const target = parseFloat(K.get("target"));
  const rows = [{ text: "Ratio " + K.round(ratio, 2) + ":1   ·   " + fg.label + " on " + bg.label, level: "info", swatch: C.rgbToHex(fg.rgb) },
    { text: "Background", level: "info", swatch: C.rgbToHex(bg.rgb) }].concat(verdictRows(ratio, large));
  lastSuggestion = null;
  if (ratio < target) {
    const s = suggest(fg.rgb, bg.rgb, target);
    if (s) {
      lastSuggestion = s;
      rows.push({ text: "Suggested text colour " + C.rgbToHex(s) + " → " + K.round(C.contrast(s, bg.rgb), 2) + ":1", level: "ok", swatch: C.rgbToHex(s) });
    }
    const sb = suggest(bg.rgb, fg.rgb, target);
    if (sb) rows.push({ text: "Or background " + C.rgbToHex(sb) + " → " + K.round(C.contrast(fg.rgb, sb), 2) + ":1", level: "ok", swatch: C.rgbToHex(sb) });
  }
  K.list("result", rows);
  return K.round(ratio, 2) + ":1 — " + (ratio >= target ? "passes" : "fails") + " the " + target + ":1 target (" + (large ? "large" : "body") + " text).";
}

/* --------- background detection for text in the layout --------- */

function contains(b, x, y) { return y >= b[0] && y <= b[2] && x >= b[1] && x <= b[3]; }

function solidFill(it) {
  try {
    const f = it.fillColor;
    if (!f || f.name === "None") return null;
    const t = K.typeName(f);
    if (t === "Gradient" || t === "MixedInk") return "complex";
    return f;
  } catch (e) { return null; }
}

/** What is behind a text frame: its own fill, the first filled object under its centre, or paper. */
function backgroundOf(doc, tf) {
  const own = solidFill(tf);
  if (own && own !== "complex") return { swatch: own, how: "frame fill" };
  if (own === "complex") return { complex: true };
  const page = tf.parentPage;
  if (!page) return { swatch: K.swatch(doc, "Paper"), how: "paper" };
  const g = tf.geometricBounds;
  const cx = (g[1] + g[3]) / 2, cy = (g[0] + g[2]) / 2;
  const items = K.toArray(page.allPageItems); // front to back
  let behind = false;
  for (const it of items) {
    if (K.sameObj(it, tf)) { behind = true; continue; }
    if (!behind) continue;
    try {
      if (!it.itemLayer.visible || !contains(it.geometricBounds, cx, cy)) continue;
      if (it.allGraphics && it.allGraphics.length) return { image: true };
      const f = solidFill(it);
      if (f === "complex") return { complex: true };
      if (f) return { swatch: f, how: K.typeName(it).toLowerCase() };
    } catch (e) { /* ok */ }
  }
  return { swatch: K.swatch(doc, "Paper"), how: "paper" };
}

function fromSelection(doc) {
  const sel = K.selection()[0];
  if (!sel) throw new Error("Select some text or a text frame.");
  const tf = sel.geometricBounds ? sel : (sel.parentTextFrames && sel.parentTextFrames[0]);
  if (!tf || K.typeName(tf) !== "TextFrame") throw new Error("Select some text or a text frame.");
  const text = sel.geometricBounds ? tf.texts.item(0) : sel;
  const fgSw = text.fillColor;
  const fg = C.describe(doc, fgSw);
  const bgInfo = backgroundOf(doc, tf);
  if (bgInfo.image) throw new Error("The text sits on an image: contrast varies across the picture. Check it visually or sample a colour.");
  if (bgInfo.complex) throw new Error("The background is a gradient or mixed ink. Pick a representative swatch manually.");
  const bg = C.describe(doc, bgInfo.swatch);
  if (!fg || !bg) throw new Error("Could not read the colours of the selection.");
  K.set("fgSwatch", ""); K.set("bgSwatch", "");
  K.set("fgHex", fg.hex); K.set("bgHex", bg.hex);
  try { K.set("pt", K.round(text.pointSize, 1)); K.set("bold", isBold(text)); } catch (e) { /* ok */ }
  const msg = check(doc);
  return "From selection (" + fg.name + " on " + bg.name + ", " + bgInfo.how + "). " + msg;
}

function applySuggestion(doc) {
  if (!lastSuggestion) throw new Error("Run a check that fails first; a suggestion appears in the results.");
  const sel = K.selection()[0];
  const hex = C.rgbToHex(lastSuggestion);
  const sw = K.ensureColor(doc, "Accessible " + hex, lastSuggestion.map(Math.round), { space: "RGB" });
  if (K.get("asCmyk")) { try { sw.space = indesign.ColorSpace.CMYK; } catch (e) { /* ok */ } }
  if (sel) {
    const t = sel.geometricBounds ? (sel.texts ? sel.texts.item(0) : null) : sel;
    if (t) t.fillColor = sw;
  }
  return "Created swatch “" + sw.name + "”" + (sel ? " and applied it to the selected text." : ".");
}

function scan(doc) {
  const target = { body: parseFloat(K.get("target")), large: Math.min(3, parseFloat(K.get("target"))) };
  if (parseFloat(K.get("target")) >= 7) target.large = 4.5;
  const rows = [];
  const cache = {};
  let checked = 0, fails = 0, skipped = 0;
  const key = (sw) => { try { return sw.name + "/" + (sw.tintValue || 100); } catch (e) { return String(Math.random()); } };
  const desc = (sw) => { const k = key(sw); if (!(k in cache)) cache[k] = C.describe(doc, sw); return cache[k]; };

  const frames = K.get("scanScope") === "page" ? K.toArray(K.activePage().allPageItems) : K.toArray(doc.allPageItems);
  frames.filter((f) => K.typeName(f) === "TextFrame").forEach((tf) => {
    if (!String(tf.contents).trim()) return;
    const bgInfo = backgroundOf(doc, tf);
    if (bgInfo.image || bgInfo.complex) {
      skipped++;
      rows.push({ text: "? On " + (bgInfo.image ? "an image" : "a gradient") + ": “" + String(tf.contents).slice(0, 24).replace(/\s+/g, " ") + "…” — check visually", level: "warn", onClick: () => K.reveal(tf) });
      return;
    }
    const bg = desc(bgInfo.swatch);
    if (!bg) return;
    K.toArray(tf.texts.item(0).textStyleRanges).forEach((r) => {
      const s = String(r.contents).trim();
      if (!s) return;
      const fg = desc(r.fillColor);
      if (!fg) return;
      checked++;
      const large = isLarge(r.pointSize, isBold(r));
      const need = large ? target.large : target.body;
      const ratio = C.contrast(fg.rgb, bg.rgb);
      if (ratio < need) {
        fails++;
        rows.push({
          text: K.round(ratio, 2) + ":1 < " + need + " · " + K.round(r.pointSize, 1) + "pt " + fg.hex + " on " + bg.hex + " · “" + s.slice(0, 22) + "”" + (tf.parentPage ? " p." + tf.parentPage.name : ""),
          level: "err", swatch: fg.hex, onClick: () => K.reveal(r),
        });
      }
    });
  });
  K.list("scanOut", rows, "✔ All " + checked + " text runs pass.");
  return checked + " text runs checked: " + fails + " fail" + (skipped ? ", " + skipped + " on images/gradients to check by eye." : ".");
}

function pairs(doc) {
  const min = parseFloat(K.get("target"));
  const sw = K.toArray(doc.swatches).filter((s) => ["None", "Registration"].indexOf(s.name) < 0).map((s) => C.describe(doc, s)).filter(Boolean);
  const rows = [];
  for (let i = 0; i < sw.length; i++) {
    for (let j = i + 1; j < sw.length; j++) {
      const r = C.contrast(sw[i].rgb, sw[j].rgb);
      if (r >= min) rows.push({ r, text: K.round(r, 2) + ":1   " + sw[i].name + " ⇄ " + sw[j].name, level: r >= 7 ? "ok" : "info", swatch: sw[i].hex });
    }
  }
  rows.sort((a, b) => b.r - a.r);
  K.list("pairOut", rows, "No swatch pair reaches " + min + ":1.");
  return rows.length + " swatch pairs reach " + min + ":1 or more.";
}

K.startPanel(() => ({
  id: "contrast",
  title: "Contrast Checker",
  subtitle: "WCAG contrast for text, graphics & swatches",
  sections: [
    {
      title: "Colours",
      fields: [
        { type: "row", fields: [
          { id: "fgSwatch", type: "select", label: "Text swatch", value: "", options: swatchOptions },
          { id: "fgHex", type: "text", label: "or hex", value: "#767676" },
        ] },
        { type: "row", fields: [
          { id: "bgSwatch", type: "select", label: "Background swatch", value: "", options: swatchOptions },
          { id: "bgHex", type: "text", label: "or hex", value: "#FFFFFF" },
        ] },
        { type: "row", fields: [
          { id: "pt", type: "number", label: "Text size", suffix: "pt", value: 10 },
          { id: "bold", type: "checkbox", label: "Bold", value: false },
        ] },
        { id: "target", type: "select", label: "Target", value: "4.5", options: [["4.5", "WCAG AA · 4.5:1"], ["7", "WCAG AAA · 7:1"], ["3", "Large text / graphics · 3:1"]] },
        { id: "result", type: "output" },
      ],
      actions: [
        { label: "Check", cta: true, noDoc: true, run: () => {
          // works without a document when both colours are hex codes
          const doc = K.app.documents.length ? K.activeDoc() : null;
          return doc ? K.undoable("Contrast check", () => check(doc)) : check(null);
        } },
        { label: "From selection", run: fromSelection },
      ],
    },
    {
      title: "Fix",
      fields: [{ id: "asCmyk", type: "checkbox", label: "Create the suggested swatch as CMYK", value: false }],
      actions: [{ label: "Apply suggested colour", run: applySuggestion }],
    },
    {
      title: "Scan layout",
      hint: "Checks every text run against its frame fill, the object behind it, or the paper.",
      fields: [
        { id: "scanScope", type: "select", label: "Where", value: "doc", options: [["doc", "Whole document"], ["page", "Active page"]] },
        { id: "scanOut", type: "output" },
      ],
      actions: [{ label: "Scan text", run: scan }],
    },
    {
      title: "Accessible swatch pairs",
      fields: [{ id: "pairOut", type: "output" }],
      actions: [{ label: "List pairs", run: pairs }],
    },
  ],
}));
