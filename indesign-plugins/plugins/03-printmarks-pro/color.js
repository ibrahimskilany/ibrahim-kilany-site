/*
 * Shared colour science + Pantone library support.
 * Copied into every plug-in by tools/build.py; edit it here in _shared/.
 *
 * No Pantone colour data ships with these plug-ins (it is licensed by Pantone).
 * The library is built from colour books the user owns: Adobe .acb / .ase files,
 * CSV / JSON exports, or Pantone swatches already in a document (e.g. from Pantone Connect).
 */
"use strict";

const K = require("./lib.js");
const { indesign } = K;

/* ------------------------------------------------------------------ */
/* Pure conversions (sRGB, HSL, Lab D50, WCAG, ΔE2000)                 */
/* ------------------------------------------------------------------ */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function hexToRgb(hex) {
  const m = String(hex).trim().replace(/^#/, "").match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) throw new Error("“" + hex + "” is not a hex colour (e.g. #1E6FD9).");
  let s = m[1];
  if (s.length === 3) s = s.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(s.substr(i, 2), 16));
}

function rgbToHex(rgb) {
  return "#" + rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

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

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const gam = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/** sRGB (D65) → CIE Lab (D50, Bradford), the reference used by Adobe and Pantone books. */
function rgbToLab(rgb) {
  const [r, g, b] = rgb.map(lin);
  // sRGB → XYZ D50 (Bradford-adapted matrix)
  const X = 0.4360747 * r + 0.3850649 * g + 0.1430804 * b;
  const Y = 0.2225045 * r + 0.7168786 * g + 0.0606169 * b;
  const Z = 0.0139322 * r + 0.0971045 * g + 0.7141733 * b;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(X / 0.96422), fy = f(Y / 1.0), fz = f(Z / 0.82521);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labToRgb([L, a, bb]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - bb / 200;
  const inv = (t) => (t * t * t > 216 / 24389 ? t * t * t : (116 * t - 16) / (24389 / 27));
  const X = inv(fx) * 0.96422, Y = inv(fy), Z = inv(fz) * 0.82521;
  const r = 3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z;
  const g = -0.9787684 * X + 1.9161415 * Y + 0.0334540 * Z;
  const b = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z;
  return [r, g, b].map((v) => clamp(gam(clamp(v, 0, 1)), 0, 255));
}

/** Naive CMYK → RGB, only for previews when InDesign's colour engine is unavailable. */
function cmykToRgbNaive([c, m, y, k]) {
  return [c, m, y].map((v) => 255 * (1 - v / 100) * (1 - k / 100));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio (1–21). */
function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** CIEDE2000 colour difference. */
function deltaE(l1, l2) {
  const [L1, a1, b1] = l1, [L2, a2, b2] = l2;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cb, 7) / (Math.pow(Cb, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h = (b, a) => { if (b === 0 && a === 0) return 0; const t = Math.atan2(b, a) / rad; return t < 0 ? t + 360 : t; };
  const h1p = h(b1, a1p), h2p = h(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) { if (Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360; hbp /= 2; }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hbp - 275) / 25, 2));
  const Rc = 2 * Math.sqrt(Math.pow(Cbp, 7) / (Math.pow(Cbp, 7) + Math.pow(25, 7)));
  const Sl = 1 + (0.015 * Math.pow(Lbp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbp - 50, 2));
  const Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2) + Rt * (dCp / Sc) * (dHp / Sh));
}

/* ------------------------------------------------------------------ */
/* InDesign colours → numbers, through the document's colour management */
/* ------------------------------------------------------------------ */

const SPACES = { CMYK: "CMYK", RGB: "RGB", LAB: "LAB" };

function spaceEnum(name) { return indesign.ColorSpace[name]; }

function spaceOf(c) {
  if (K.enumIs(c.space, indesign.ColorSpace.CMYK)) return "CMYK";
  if (K.enumIs(c.space, indesign.ColorSpace.RGB)) return "RGB";
  if (K.enumIs(c.space, indesign.ColorSpace.LAB)) return "LAB";
  return String(c.space);
}

/**
 * Convert a document Color to another colour space with InDesign's own colour engine
 * (document profiles, rendering intent). Uses a short-lived temporary swatch.
 */
function convert(doc, color, target) {
  if (spaceOf(color) === target) return Array.from(color.colorValue);
  const t = doc.colors.add();
  try {
    t.model = indesign.ColorModel.PROCESS;
    t.space = color.space;
    t.colorValue = Array.from(color.colorValue);
    t.space = spaceEnum(target);
    return Array.from(t.colorValue);
  } finally {
    try { t.remove(); } catch (e) { /* ignore */ }
  }
}

/** Convert raw values (e.g. RGB from a hex code) into another space with InDesign. */
function convertValues(doc, fromSpace, values, target) {
  if (fromSpace === target) return values.slice();
  const t = doc.colors.add();
  try {
    t.model = indesign.ColorModel.PROCESS;
    t.space = spaceEnum(fromSpace);
    t.colorValue = values;
    t.space = spaceEnum(target);
    return Array.from(t.colorValue);
  } finally {
    try { t.remove(); } catch (e) { /* ignore */ }
  }
}

/**
 * Describe any swatch (Color, Tint, Paper…) as { name, rgb, lab, cmyk, hex, spot, pantone }.
 * Returns null for None, gradients and mixed inks.
 */
function describe(doc, sw) {
  if (!sw || !K.isValid(sw)) return null;
  const type = K.typeName(sw);
  let name = "";
  try { name = sw.name; } catch (e) { /* ok */ }
  if (name === "None") return null;
  let base = sw, tint = 100;
  if (type === "Tint") { base = sw.baseColor; tint = sw.tintValue; }
  else if (type !== "Color" && type !== "Swatch" && !sw.colorValue) return null;
  if (!base.colorValue) return null;

  let rgb, lab, cmyk;
  try {
    rgb = convert(doc, base, "RGB");
    lab = convert(doc, base, "LAB");
    cmyk = convert(doc, base, "CMYK");
  } catch (e) {
    // Paper / Registration / locked swatches cannot be duplicated: compute directly
    const v = Array.from(base.colorValue);
    const sp = spaceOf(base);
    rgb = sp === "RGB" ? v : sp === "LAB" ? labToRgb(v) : cmykToRgbNaive(v);
    lab = sp === "LAB" ? v : rgbToLab(rgb);
    cmyk = sp === "CMYK" ? v : null;
  }
  if (tint < 100 && tint >= 0) {
    const t = tint / 100;
    rgb = rgb.map((v) => 255 - (255 - v) * t);
    lab = rgbToLab(rgb);
    if (cmyk) cmyk = cmyk.map((v) => v * t);
  }
  const spot = (() => { try { return K.enumIs(base.model, indesign.ColorModel.SPOT); } catch (e) { return false; } })();
  const baseName = (() => { try { return base.name; } catch (e) { return name; } })();
  return {
    name: name || baseName,
    tint,
    rgb, lab, cmyk,
    hex: rgbToHex(rgb),
    spot,
    pantone: /pantone/i.test(baseName) ? baseName : null,
  };
}

/* ------------------------------------------------------------------ */
/* Pantone library: parse, store, search                               */
/* ------------------------------------------------------------------ */

const LIB_FILE = "pantone-library.json";
let LIB = null; // { name, source, colors: [{ name, lab:[L,a,b], hex? }] }

function library() { return LIB; }

function readUStr(dv, o) {
  const len = dv.getUint32(o); o += 4;
  let s = "";
  for (let i = 0; i < len; i++) { s += String.fromCharCode(dv.getUint16(o)); o += 2; }
  return [s.replace(/\u0000+$/, ""), o];
}

function cleanAcbString(s) {
  // Adobe books use localisation keys like "$$$/colorbook/PANTONE/Prefix=PANTONE "
  const i = s.indexOf("=");
  return s.indexOf("$$$") === 0 && i >= 0 ? s.slice(i + 1) : s;
}

/** Parse an Adobe Color Book (.acb). */
function parseAcb(buf) {
  const dv = new DataView(buf);
  let o = 0;
  const sig = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (sig !== "8BCB") throw new Error("Not an Adobe Color Book (.acb) file.");
  o = 4;
  o += 2; // version
  o += 2; // book id
  let title, prefix, suffix;
  [title, o] = readUStr(dv, o);
  [prefix, o] = readUStr(dv, o);
  [suffix, o] = readUStr(dv, o);
  [, o] = readUStr(dv, o); // description
  const count = dv.getUint16(o); o += 2;
  o += 2; // page size
  o += 2; // page selector offset
  const space = dv.getUint16(o); o += 2;
  prefix = cleanAcbString(prefix); suffix = cleanAcbString(suffix); title = cleanAcbString(title);
  const colors = [];
  for (let i = 0; i < count; i++) {
    let name;
    [name, o] = readUStr(dv, o);
    o += 6; // catalogue code
    let lab;
    if (space === 0) { // RGB
      lab = rgbToLab([dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2)]); o += 3;
    } else if (space === 2) { // CMYK, stored inverted 0-255
      const v = [0, 1, 2, 3].map((k) => (255 - dv.getUint8(o + k)) / 2.55); o += 4;
      lab = rgbToLab(cmykToRgbNaive(v));
    } else if (space === 7) { // Lab
      lab = [dv.getUint8(o) / 2.55, dv.getUint8(o + 1) - 128, dv.getUint8(o + 2) - 128]; o += 3;
    } else throw new Error("Unsupported colour space in book: " + space);
    name = cleanAcbString(name).trim();
    if (name) colors.push({ name: (prefix + name + suffix).replace(/\s+/g, " ").trim(), lab });
  }
  return { name: title || "Colour book", colors };
}

/** Parse an Adobe Swatch Exchange (.ase) file. */
function parseAse(buf) {
  const dv = new DataView(buf);
  const sig = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (sig !== "ASEF") throw new Error("Not an Adobe Swatch Exchange (.ase) file.");
  const blocks = dv.getUint32(8);
  let o = 12;
  const colors = [];
  for (let i = 0; i < blocks && o < buf.byteLength; i++) {
    const type = dv.getUint16(o); const len = dv.getUint32(o + 2);
    const start = o + 6;
    if (type === 0x0001) {
      let p = start;
      const nlen = dv.getUint16(p); p += 2;
      let name = "";
      for (let k = 0; k < nlen; k++) { const ch = dv.getUint16(p); p += 2; if (ch) name += String.fromCharCode(ch); }
      const model = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3)); p += 4;
      const f = (k) => dv.getFloat32(p + 4 * k);
      let lab = null;
      if (model === "LAB ") lab = [f(0) * 100, f(1), f(2)];
      else if (model === "RGB ") lab = rgbToLab([f(0) * 255, f(1) * 255, f(2) * 255]);
      else if (model === "CMYK") lab = rgbToLab(cmykToRgbNaive([f(0) * 100, f(1) * 100, f(2) * 100, f(3) * 100]));
      else if (model === "Gray") lab = rgbToLab([f(0) * 255, f(0) * 255, f(0) * 255]);
      if (lab && name) colors.push({ name: name.trim(), lab });
    }
    o = start + len;
  }
  return { name: "Swatch exchange", colors };
}

/** Parse CSV / TSV lines: name,#hex | name,r,g,b | name,L,a,b (with a "lab" header) */
function parseCsv(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let labMode = false;
  const colors = [];
  lines.forEach((line, i) => {
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && cells.some((c) => /^l\*?$/i.test(c))) { labMode = true; return; }
    if (i === 0 && cells.some((c) => /name|hex|red/i.test(c))) return;
    const name = cells[0];
    if (!name) return;
    const hex = cells.find((c) => /^#?[0-9a-f]{6}$/i.test(c));
    if (hex && !labMode) { colors.push({ name, lab: rgbToLab(hexToRgb(hex)) }); return; }
    const nums = cells.slice(1).map(Number).filter((n) => !isNaN(n));
    if (nums.length >= 3) colors.push({ name, lab: labMode ? nums.slice(0, 3) : rgbToLab(nums.slice(0, 3)) });
  });
  return { name: "CSV library", colors };
}

async function dataFile(create) {
  const fs = require("uxp").storage.localFileSystem;
  const folder = await fs.getDataFolder();
  if (create) return folder.createFile(LIB_FILE, { overwrite: true });
  try { return await folder.getEntry(LIB_FILE); } catch (e) { return null; }
}

async function saveLibrary(lib) {
  LIB = lib;
  const f = await dataFile(true);
  await f.write(JSON.stringify(lib));
  return lib;
}

async function restoreLibrary() {
  try {
    const f = await dataFile(false);
    if (!f) return null;
    LIB = JSON.parse(await f.read());
  } catch (e) { LIB = null; }
  return LIB;
}

/** Ask for a colour-book file and merge it into the library. */
async function importLibraryFile(replace) {
  const uxp = require("uxp");
  const fs = uxp.storage.localFileSystem;
  const file = await fs.getFileForOpening({ types: ["acb", "ase", "csv", "tsv", "txt", "json"] });
  if (!file) throw new Error("No file chosen.");
  const ext = file.name.split(".").pop().toLowerCase();
  let lib;
  if (ext === "acb" || ext === "ase") {
    const buf = await file.read({ format: uxp.storage.formats.binary });
    lib = ext === "acb" ? parseAcb(buf) : parseAse(buf);
  } else if (ext === "json") {
    const j = JSON.parse(await file.read());
    const arr = Array.isArray(j) ? j : j.colors;
    lib = { name: j.name || file.name, colors: arr.map((c) => ({ name: c.name, lab: c.lab || rgbToLab(hexToRgb(c.hex)) })) };
  } else {
    lib = parseCsv(await file.read());
  }
  if (!lib.colors.length) throw new Error("No colours found in " + file.name + ".");
  return mergeLibrary(lib, file.name, replace);
}

async function mergeLibrary(lib, source, replace) {
  const base = replace || !LIB ? { name: lib.name, sources: [], colors: [] } : LIB;
  const seen = {};
  base.colors.forEach((c) => { seen[c.name.toUpperCase()] = true; });
  lib.colors.forEach((c) => { if (!seen[c.name.toUpperCase()]) { base.colors.push(c); seen[c.name.toUpperCase()] = true; } });
  base.sources = (base.sources || []).concat(source);
  base.name = base.sources.join(" + ");
  await saveLibrary(base);
  return { added: lib.colors.length, total: base.colors.length };
}

/** Harvest Pantone (or all spot) swatches already in the document into the library. */
function harvestDocument(doc, allSpots) {
  const out = [];
  K.toArray(doc.colors).forEach((c) => {
    try {
      const isSpot = K.enumIs(c.model, indesign.ColorModel.SPOT);
      if (!(/pantone/i.test(c.name) || (allSpots && isSpot))) return;
      out.push({ name: c.name, lab: convert(doc, c, "LAB") });
    } catch (e) { /* skip */ }
  });
  return { name: "Document swatches", colors: out };
}

/** Nearest library colours to a Lab value: [{ name, lab, dE }] */
function nearest(lab, n) {
  if (!LIB || !LIB.colors.length) throw new Error("Load a Pantone colour book first (Pantone library section).");
  return LIB.colors
    .map((c) => ({ name: c.name, lab: c.lab, dE: deltaE(lab, c.lab) }))
    .sort((a, b) => a.dE - b.dE)
    .slice(0, n || 5);
}

function findByName(q) {
  if (!LIB) return [];
  const s = String(q).trim().toUpperCase().replace(/^PANTONE\s*/, "");
  if (!s) return [];
  const exact = LIB.colors.filter((c) => c.name.toUpperCase().replace(/^PANTONE\s*/, "") === s);
  if (exact.length) return exact;
  return LIB.colors.filter((c) => c.name.toUpperCase().indexOf(s) >= 0).slice(0, 25);
}

/** Matching quality wording for a ΔE2000 value. */
function dEWord(dE) {
  if (dE < 1) return "identical";
  if (dE < 2) return "very close";
  if (dE < 3.5) return "close";
  if (dE < 6) return "noticeable";
  return "far";
}

function fmt(arr, d) { return arr.map((v) => K.round(v, d === undefined ? 0 : d)).join(" "); }

module.exports = {
  clamp, hexToRgb, rgbToHex, rgbToHsl, hslToRgb, rgbToLab, labToRgb, cmykToRgbNaive, luminance, contrast, deltaE,
  SPACES, spaceOf, convert, convertValues, describe,
  library, restoreLibrary, saveLibrary, importLibraryFile, mergeLibrary, harvestDocument, nearest, findByName, dEWord,
  parseAcb, parseAse, parseCsv, fmt,
};
