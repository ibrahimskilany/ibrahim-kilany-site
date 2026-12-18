/* Color Harmony — generate harmonious swatch palettes from one base colour. */
const K = require("./lib.js");
const { indesign } = K;

function hexToRgb(hex) {
  const m = String(hex).trim().replace("#", "").match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) throw new Error("Enter a hex colour like #1E6FD9.");
  let s = m[1];
  if (s.length === 3) s = s.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(s.substr(i, 2), 16));
}
function rgbToHex(rgb) { return "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase(); }

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hslToRgb([h, s, l]) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb;
  if (h < 60) rgb = [c, x, 0]; else if (h < 120) rgb = [x, c, 0]; else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c]; else if (h < 300) rgb = [x, 0, c]; else rgb = [c, 0, x];
  return rgb.map((v) => (v + m) * 255);
}

function palette() {
  const base = rgbToHsl(hexToRgb(K.get("hex")));
  const [h, s, l] = base;
  const kind = K.get("harmony");
  const n = Math.max(2, Math.min(12, K.int("count")));
  let list;
  switch (kind) {
    case "complementary": list = [[h, s, l], [h + 180, s, l]]; break;
    case "split": list = [[h, s, l], [h + 150, s, l], [h + 210, s, l]]; break;
    case "triadic": list = [[h, s, l], [h + 120, s, l], [h + 240, s, l]]; break;
    case "tetradic": list = [[h, s, l], [h + 90, s, l], [h + 180, s, l], [h + 270, s, l]]; break;
    case "analogous": {
      list = [];
      const spread = 30;
      for (let i = 0; i < n; i++) list.push([h + (i - (n - 1) / 2) * spread, s, l]);
      break;
    }
    case "tints": list = []; for (let i = 0; i < n; i++) list.push([h, s, l + (0.95 - l) * (i / (n - 1))]); break;
    case "shades": list = []; for (let i = 0; i < n; i++) list.push([h, s, l * (1 - 0.8 * (i / (n - 1)))]); break;
    case "mono": list = []; for (let i = 0; i < n; i++) list.push([h, s, 0.12 + 0.76 * (i / (n - 1))]); break;
    default: list = [[h, s, l]];
  }
  return list.map((hsl) => rgbToHex(hslToRgb(hsl)));
}

function preview() {
  const p = palette();
  K.list("out", p.map((hex, i) => ({ text: (K.get("prefix") || "Palette") + " " + (i + 1) + "  " + hex, swatch: hex, level: "info" })));
  return p.length + " colours.";
}

function create(doc) {
  const p = palette();
  const prefix = K.get("prefix") || "Palette";
  const cmyk = K.get("mode") === "cmyk";
  const made = p.map((hex, i) => {
    const name = prefix + " " + (i + 1) + (K.get("hexInName") ? " " + hex : "");
    const c = K.ensureColor(doc, name, hexToRgb(hex), { space: "RGB", update: true });
    // let InDesign's colour management do the RGB → CMYK conversion
    if (cmyk) { try { c.space = indesign.ColorSpace.CMYK; c.colorValue = c.colorValue.map((v) => Math.round(v)); } catch (e) { /* ok */ } }
    return c;
  });
  let grouped = "";
  try {
    const g = doc.colorGroups.add(prefix, made);
    grouped = " in colour group “" + g.name + "”";
  } catch (e) { /* colour groups need CC 2015+ */ }
  preview();
  return "Created " + made.length + " " + (cmyk ? "CMYK" : "RGB") + " swatches" + grouped + ".";
}

function fromSelection() {
  const doc = K.activeDoc();
  const it = K.selectedItems()[0];
  if (!it) throw new Error("Select an object with a fill.");
  const c = it.fillColor;
  if (!c || !c.colorValue) throw new Error("The selection's fill is not a colour swatch.");
  const v = c.colorValue;
  let rgb;
  if (K.enumIs(c.space, indesign.ColorSpace.RGB)) rgb = v;
  else if (K.enumIs(c.space, indesign.ColorSpace.CMYK)) {
    const [C, M, Y, Kk] = v.map((x) => x / 100);
    rgb = [255 * (1 - C) * (1 - Kk), 255 * (1 - M) * (1 - Kk), 255 * (1 - Y) * (1 - Kk)];
  } else throw new Error("Lab colours are not supported as a base.");
  K.set("hex", rgbToHex(rgb));
  preview();
  return "Base colour taken from “" + c.name + "” in " + doc.name + ".";
}

K.startPanel(() => ({
  id: "colorharmony",
  title: "Color Harmony",
  subtitle: "Palettes from colour theory",
  sections: [
    {
      title: "Base colour",
      fields: [{ id: "hex", type: "text", label: "Hex", value: "#1E6FD9" }],
      actions: [{ label: "Use selected object's fill", noDoc: true, run: fromSelection }],
    },
    {
      title: "Harmony",
      fields: [
        { id: "harmony", type: "select", label: "Rule", value: "analogous", options: [
          ["complementary", "Complementary"], ["split", "Split complementary"], ["triadic", "Triadic"], ["tetradic", "Tetradic"],
          ["analogous", "Analogous"], ["mono", "Monochromatic"], ["tints", "Tints"], ["shades", "Shades"],
        ] },
        { id: "count", type: "number", label: "Colours (analogous / mono / tints / shades)", value: 5, min: 2, max: 12 },
        { id: "out", type: "output" },
      ],
      actions: [{ label: "Preview", noDoc: true, run: preview }],
    },
    {
      title: "Swatches",
      fields: [
        { type: "row", fields: [
          { id: "prefix", type: "text", label: "Name", value: "Brand" },
          { id: "mode", type: "select", label: "Mode", value: "cmyk", options: [["cmyk", "CMYK (print)"], ["rgb", "RGB (screen)"]] },
        ] },
        { id: "hexInName", type: "checkbox", label: "Add hex code to swatch names", value: false },
      ],
      actions: [{ label: "Create swatches", cta: true, run: create }],
    },
  ],
}));
