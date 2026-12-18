/* PrintMarks Pro — bleed, slug, custom printer's marks and proof stamps. */
const K = require("./lib.js");
const { indesign } = K;

const MARK_LAYER = "Print Marks";
const STAMP_LAYER = "Proof Stamp";

function bleedSlug(doc) {
  const dp = doc.documentPreferences;
  const bleed = K.len("bleed"), slug = K.len("slug");
  try { dp.documentBleedUniformSize = true; } catch (e) { /* ok */ }
  dp.documentBleedTopOffset = bleed;
  dp.documentBleedBottomOffset = bleed;
  dp.documentBleedInsideOrLeftOffset = bleed;
  dp.documentBleedOutsideOrRightOffset = bleed;
  try { dp.documentSlugUniformSize = true; } catch (e) { /* ok */ }
  dp.slugTopOffset = slug;
  dp.slugBottomOffset = slug;
  dp.slugInsideOrLeftOffset = slug;
  dp.slugRightOrOutsideOffset = slug;
  return "Bleed " + K.fmtLen(bleed) + ", slug " + K.fmtLen(slug) + ".";
}

function processColors(doc) {
  return {
    C: K.ensureColor(doc, "PM Cyan", [100, 0, 0, 0]),
    M: K.ensureColor(doc, "PM Magenta", [0, 100, 0, 0]),
    Y: K.ensureColor(doc, "PM Yellow", [0, 0, 100, 0]),
    K: K.ensureColor(doc, "PM Black", [0, 0, 0, 100]),
    CM: K.ensureColor(doc, "PM Blue", [100, 100, 0, 0]),
    CY: K.ensureColor(doc, "PM Green", [100, 0, 100, 0]),
    MY: K.ensureColor(doc, "PM Red", [0, 100, 100, 0]),
    CMY: K.ensureColor(doc, "PM CMY", [100, 100, 100, 0]),
    K75: K.ensureColor(doc, "PM K75", [0, 0, 0, 75]),
    K50: K.ensureColor(doc, "PM K50", [0, 0, 0, 50]),
    K25: K.ensureColor(doc, "PM K25", [0, 0, 0, 25]),
  };
}

function drawMarks(doc) {
  const len = K.len("markLen");
  const gap = K.len("markGap");
  const weight = K.get("markWeight");
  const reg = K.swatch(doc, "Registration");
  const none = K.swatch(doc, "None");
  const layer = K.ensureLayer(doc, MARK_LAYER, { top: true, color: "RED" });
  const pages = K.get("markScope") === "active" ? [K.activePage()] : K.toArray(doc.pages);

  // make sure the slug is big enough to print the marks
  if (K.get("autoSlug")) {
    const dp = doc.documentPreferences;
    const need = Math.max(dp.documentBleedTopOffset, dp.documentBleedOutsideOrRightOffset) + gap + len + 2;
    ["slugTopOffset", "slugBottomOffset", "slugInsideOrLeftOffset", "slugRightOrOutsideOffset"].forEach((k) => {
      if (dp[k] < need) dp[k] = need;
    });
  }

  const lineProps = { strokeWeight: weight, strokeColor: reg };
  let n = 0;
  const colors = K.get("colorBars") ? processColors(doc) : null;

  pages.forEach((page) => {
    const pb = page.bounds;
    const bo = K.bleedOffsets(doc, page);
    const [t, l, b, r] = pb;
    const line = (x1, y1, x2, y2) => { K.makeLine(page, x1, y1, x2, y2, layer, lineProps); n++; };

    if (K.get("crop")) {
      // horizontal arms sit outside the bleed on the left and right
      line(l - bo.left - gap, t, l - bo.left - gap - len, t);
      line(r + bo.right + gap, t, r + bo.right + gap + len, t);
      line(l - bo.left - gap, b, l - bo.left - gap - len, b);
      line(r + bo.right + gap, b, r + bo.right + gap + len, b);
      // vertical arms above and below
      line(l, t - bo.top - gap, l, t - bo.top - gap - len);
      line(r, t - bo.top - gap, r, t - bo.top - gap - len);
      line(l, b + bo.bottom + gap, l, b + bo.bottom + gap + len);
      line(r, b + bo.bottom + gap, r, b + bo.bottom + gap + len);
    }

    if (K.get("bleedMarks")) {
      const s = len / 2;
      line(l - bo.left, t - bo.top - gap, l - bo.left, t - bo.top - gap - s);
      line(r + bo.right, t - bo.top - gap, r + bo.right, t - bo.top - gap - s);
      line(l - bo.left, b + bo.bottom + gap, l - bo.left, b + bo.bottom + gap + s);
      line(r + bo.right, b + bo.bottom + gap, r + bo.right, b + bo.bottom + gap + s);
    }

    if (K.get("centerMarks")) {
      const cx = (l + r) / 2, cy = (t + b) / 2;
      line(cx, t - bo.top - gap, cx, t - bo.top - gap - len);
      line(cx, b + bo.bottom + gap, cx, b + bo.bottom + gap + len);
      line(l - bo.left - gap, cy, l - bo.left - gap - len, cy);
      line(r + bo.right + gap, cy, r + bo.right + gap + len, cy);
    }

    if (K.get("registration")) {
      const d = Math.min(len, 14);
      const target = (cx, cy) => {
        K.makeOval(page, [cy - d / 3, cx - d / 3, cy + d / 3, cx + d / 3], layer, { strokeWeight: weight, strokeColor: reg, fillColor: none });
        line(cx - d / 2, cy, cx + d / 2, cy);
        line(cx, cy - d / 2, cx, cy + d / 2);
        n++;
      };
      const off = gap + d / 2;
      target((l + r) / 2 + len, t - bo.top - off);
      target((l + r) / 2 + len, b + bo.bottom + off);
      target(l - bo.left - off, (t + b) / 2 + len);
      target(r + bo.right + off, (t + b) / 2 + len);
    }

    if (colors) {
      const order = ["C", "M", "Y", "K", "CM", "CY", "MY", "CMY", "K75", "K50", "K25"];
      const cell = Math.min(len, 12);
      const y1 = b + bo.bottom + gap;
      let x = l + len;
      order.forEach((k) => {
        K.makeRect(page, [y1, x, y1 + cell, x + cell], layer, { fillColor: colors[k], strokeColor: none });
        x += cell;
        n++;
      });
    }

    if (K.get("pageInfo")) {
      const now = new Date();
      const info = [doc.name, "Page " + page.name, now.toLocaleDateString(), now.toLocaleTimeString()].join("   ·   ");
      const y = t - bo.top - gap - 10;
      const tf = K.makeText(page, [y, l + len, y + 9, r - len], info, layer);
      try {
        tf.texts.item(0).pointSize = 6;
        tf.texts.item(0).fillColor = reg;
      } catch (e) { /* ok */ }
      n++;
    }
  });
  try { layer.locked = true; } catch (e) { /* ok */ }
  return "Drew " + n + " mark elements on " + pages.length + " page(s). Tip: tick “Include slug area” when exporting.";
}

function removeLayer(doc, name) {
  const l = K.findLayer(doc, name);
  if (!l) return "No “" + name + "” layer to remove.";
  l.locked = false;
  l.remove();
  return "Removed the “" + name + "” layer.";
}

function stamp(doc) {
  const text = K.get("stampText") || "PROOF";
  const opacity = Math.max(5, Math.min(100, K.get("stampOpacity")));
  const layer = K.ensureLayer(doc, STAMP_LAYER, { top: true, printable: K.get("stampPrints") });
  const color = K.ensureColor(doc, "Proof Red", [0, 90, 85, 0]);
  const pages = K.toArray(doc.pages);
  pages.forEach((page) => {
    const pb = page.bounds;
    const w = K.width(pb), hgt = K.height(pb);
    const cy = pb[0] + hgt / 2, cx = pb[1] + w / 2;
    const tf = K.makeText(page, [cy - w * 0.08, cx - w * 0.45, cy + w * 0.08, cx + w * 0.45], text, layer);
    try {
      const t = tf.texts.item(0);
      t.pointSize = Math.max(12, w / Math.max(4, text.length) * 1.3);
      t.fillColor = color;
      t.justification = indesign.Justification.CENTER_ALIGN;
      tf.textFramePreferences.verticalJustification = indesign.VerticalJustification.CENTER_ALIGN;
      tf.rotationAngle = Math.atan(hgt / w) * 180 / Math.PI;
      tf.transparencySettings.blendingSettings.opacity = opacity;
    } catch (e) { console.warn(e); }
  });
  try { layer.locked = true; } catch (e) { /* ok */ }
  return "Stamped " + pages.length + " page(s)" + (K.get("stampPrints") ? "." : " (non-printing layer).");
}

K.startPanel(() => ({
  id: "printmarks",
  title: "PrintMarks Pro",
  subtitle: "Bleed, slug, custom marks & proof stamps",
  sections: [
    {
      title: "Bleed & slug",
      fields: [{ type: "row", fields: [
        { id: "bleed", type: "number", label: "Bleed", unit: true, value: 3 },
        { id: "slug", type: "number", label: "Slug", unit: true, value: 12 },
      ] }],
      actions: [{ label: "Apply to document", cta: true, run: bleedSlug }],
    },
    {
      title: "Custom printer's marks",
      hint: "Marks are drawn as real objects on a locked “Print Marks” layer, so they print from any printer or PDF.",
      fields: [
        { type: "row", fields: [
          { id: "markLen", type: "number", label: "Mark length", unit: true, value: 5 },
          { id: "markGap", type: "number", label: "Offset", unit: true, value: 2 },
        ] },
        { type: "row", fields: [
          { id: "markWeight", type: "number", label: "Weight", suffix: "pt", value: 0.25 },
          { id: "markScope", type: "select", label: "Pages", value: "all", options: [["all", "All pages"], ["active", "Active page"]] },
        ] },
        { id: "crop", type: "checkbox", label: "Crop marks", value: true },
        { id: "bleedMarks", type: "checkbox", label: "Bleed marks", value: false },
        { id: "centerMarks", type: "checkbox", label: "Centre / fold marks", value: false },
        { id: "registration", type: "checkbox", label: "Registration targets", value: true },
        { id: "colorBars", type: "checkbox", label: "Colour bars (CMYK + tints)", value: true },
        { id: "pageInfo", type: "checkbox", label: "Page information", value: true },
        { id: "autoSlug", type: "checkbox", label: "Enlarge slug so marks print", value: true },
      ],
      actions: [
        { label: "Draw marks", cta: true, run: drawMarks },
        { label: "Remove marks", run: (doc) => removeLayer(doc, MARK_LAYER) },
      ],
    },
    {
      title: "Proof stamp",
      fields: [
        { id: "stampText", type: "text", label: "Text", value: "PROOF — NOT FOR PRINT" },
        { type: "row", fields: [
          { id: "stampOpacity", type: "number", label: "Opacity", suffix: "%", value: 25 },
          { id: "stampPrints", type: "checkbox", label: "Printable", value: true },
        ] },
      ],
      actions: [
        { label: "Stamp all pages", run: stamp },
        { label: "Remove stamp", run: (doc) => removeLayer(doc, STAMP_LAYER) },
      ],
    },
  ],
}));
