/*
 * Shared kit for the InDesign UXP plug-ins in this collection.
 * Runs unchanged on macOS and Windows (InDesign 18.5 / 2023 and later).
 *
 * This file is copied into every plug-in by tools/build.py: edit it here,
 * in _shared/, then rebuild.
 */
"use strict";

const indesign = require("indesign");
const app = indesign.app;

/* ------------------------------------------------------------------ */
/* Units                                                               */
/* ------------------------------------------------------------------ */

const UNIT_TO_PT = { mm: 72 / 25.4, cm: 72 / 2.54, in: 72, pt: 1, pc: 12 };

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

/** Turn an InDesign collection, array or array-like into a real array. */
function toArray(c) {
  if (!c) return [];
  if (Array.isArray(c)) return c;
  if (typeof c.everyItem === "function") {
    try {
      if (c.length === 0) return [];
      const els = c.everyItem().getElements();
      if (els) return Array.from(els);
    } catch (e) { /* fall through */ }
  }
  const out = [];
  const n = c.length || 0;
  for (let i = 0; i < n; i++) out.push(typeof c.item === "function" ? c.item(i) : c[i]);
  return out;
}

/** Compare InDesign enumeration values: UXP needs equals(), === is not reliable. */
function enumIs(a, b) {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  try { if (typeof a.equals === "function") return !!a.equals(b); } catch (e) { /* fall through */ }
  const s = String(a);
  return s === String(b) && s.indexOf("[object") !== 0;
}

/** Name of the DOM class of an object ("TextFrame", "Rectangle", ...). */
function typeName(o) {
  try {
    return o.constructorName || (o.constructor && o.constructor.name) || "";
  } catch (e) {
    return "";
  }
}

function isValid(o) {
  try { return !!o && o.isValid !== false; } catch (e) { return false; }
}

function sameObj(a, b) {
  try { return !!a && !!b && a.id === b.id && typeName(a) === typeName(b); } catch (e) { return false; }
}

function activeDoc() {
  if (!app.documents.length) throw new Error("Open a document first.");
  return app.activeDocument;
}

function selection() {
  try { return toArray(app.selection); } catch (e) { return []; }
}

/** Selected page items (text selections resolve to their frame). */
function selectedItems() {
  const out = [];
  selection().forEach((s) => {
    if (s && s.geometricBounds) out.push(s);
    else if (s && s.parentTextFrames && s.parentTextFrames.length) out.push(s.parentTextFrames[0]);
  });
  return out;
}

function activePage() {
  try {
    const p = app.activeWindow.activePage;
    if (p) return p;
  } catch (e) { /* no layout window */ }
  return activeDoc().pages.item(0);
}

/** Run fn with the document's rulers in points, restoring them afterwards. */
function withPoints(doc, fn) {
  const vp = doc.viewPreferences;
  const h = vp.horizontalMeasurementUnits;
  const v = vp.verticalMeasurementUnits;
  vp.horizontalMeasurementUnits = indesign.MeasurementUnits.POINTS;
  vp.verticalMeasurementUnits = indesign.MeasurementUnits.POINTS;
  try {
    return fn();
  } finally {
    vp.horizontalMeasurementUnits = h;
    vp.verticalMeasurementUnits = v;
  }
}

async function withPointsAsync(doc, fn) {
  const vp = doc.viewPreferences;
  const h = vp.horizontalMeasurementUnits;
  const v = vp.verticalMeasurementUnits;
  vp.horizontalMeasurementUnits = indesign.MeasurementUnits.POINTS;
  vp.verticalMeasurementUnits = indesign.MeasurementUnits.POINTS;
  try {
    return await fn();
  } finally {
    vp.horizontalMeasurementUnits = h;
    vp.verticalMeasurementUnits = v;
  }
}

/**
 * Run fn as a single Edit > Undo step where InDesign supports it.
 * Some versions reject a function in doScript, others ignore it without an
 * error, so fn is run directly whenever doScript did not start it.
 */
function undoable(name, fn) {
  let started = false;
  let result;
  let error = null;
  const wrapped = () => {
    if (started) return;
    started = true;
    try { result = fn(); } catch (e) { error = e; }
  };
  try {
    app.doScript(wrapped, indesign.ScriptLanguage.UXPSCRIPT, [], indesign.UndoModes.ENTIRE_SCRIPT, name);
  } catch (e) {
    if (started && !error) error = e;
  }
  wrapped();
  if (error) throw error;
  return result;
}

/* ------------------------------------------------------------------ */
/* Geometry (all values in points inside withPoints)                   */
/* ------------------------------------------------------------------ */

function bounds(item) { return item.geometricBounds; } // [top, left, bottom, right]
function width(b) { return b[3] - b[1]; }
function height(b) { return b[2] - b[0]; }

function unionBounds(items) {
  let t = Infinity, l = Infinity, b = -Infinity, r = -Infinity;
  items.forEach((it) => {
    const g = it.geometricBounds;
    t = Math.min(t, g[0]); l = Math.min(l, g[1]);
    b = Math.max(b, g[2]); r = Math.max(r, g[3]);
  });
  return [t, l, b, r];
}

function moveBy(item, dx, dy) {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
  try {
    item.move(undefined, [dx, dy]);
  } catch (e) {
    const g = item.geometricBounds;
    item.geometricBounds = [g[0] + dy, g[1] + dx, g[2] + dy, g[3] + dx];
  }
}

function moveTo(item, top, left) {
  const g = item.geometricBounds;
  moveBy(item, left - g[1], top - g[0]);
}

function isLeftPage(page) {
  try { return enumIs(page.side, indesign.PageSideOptions.LEFT_HAND); } catch (e) { return false; }
}

function isFacing(doc) {
  try { return !!doc.documentPreferences.facingPages; } catch (e) { return false; }
}

/** Live area of a page: [top, left, bottom, right] inside the margins. */
function marginBox(page) {
  const b = page.bounds;
  const m = page.marginPreferences;
  let l = m.left, r = m.right;
  if (isLeftPage(page)) { const t = l; l = r; r = t; }
  return [b[0] + m.top, b[1] + l, b[2] - m.bottom, b[3] - r];
}

/** Bleed offsets of a page as {top, left, bottom, right} (points). */
function bleedOffsets(doc, page) {
  const dp = doc.documentPreferences;
  const top = dp.documentBleedTopOffset;
  const bottom = dp.documentBleedBottomOffset;
  const inside = dp.documentBleedInsideOrLeftOffset;
  const outside = dp.documentBleedOutsideOrRightOffset;
  if (isFacing(doc) && isLeftPage(page)) return { top, bottom, left: outside, right: inside };
  return { top, bottom, left: inside, right: outside };
}

function bleedBox(doc, page) {
  const b = page.bounds;
  const o = bleedOffsets(doc, page);
  return [b[0] - o.top, b[1] - o.left, b[2] + o.bottom, b[3] + o.right];
}

/* ------------------------------------------------------------------ */
/* Object factories                                                    */
/* ------------------------------------------------------------------ */

function addTo(collection, layer) {
  return layer ? collection.add(layer) : collection.add();
}

function assign(obj, props) {
  if (!props) return obj;
  Object.keys(props).forEach((k) => {
    try { obj[k] = props[k]; } catch (e) { console.warn("Could not set " + k, e); }
  });
  return obj;
}

function makeRect(container, b, layer, props) {
  const r = addTo(container.rectangles, layer);
  r.geometricBounds = b;
  return assign(r, props);
}

function makeOval(container, b, layer, props) {
  const o = addTo(container.ovals, layer);
  o.geometricBounds = b;
  return assign(o, props);
}

function makeText(container, b, text, layer, props) {
  const t = addTo(container.textFrames, layer);
  t.geometricBounds = b;
  if (text !== undefined && text !== null) t.contents = String(text);
  return assign(t, props);
}

function makeLine(container, x1, y1, x2, y2, layer, props) {
  const l = addTo(container.graphicLines, layer);
  try {
    l.paths.item(0).entirePath = [[x1, y1], [x2, y2]];
  } catch (e) {
    l.geometricBounds = [y1, x1, y2, x2];
  }
  return assign(l, props);
}

function addGuide(page, orientation, location, color) {
  const g = page.guides.add();
  g.orientation = orientation === "h"
    ? indesign.HorizontalOrVertical.HORIZONTAL
    : indesign.HorizontalOrVertical.VERTICAL;
  g.location = location;
  if (color) { try { g.guideColor = indesign.UIColors[color]; } catch (e) { /* optional */ } }
  return g;
}

/* ------------------------------------------------------------------ */
/* Layers & swatches                                                   */
/* ------------------------------------------------------------------ */

function findLayer(doc, name) {
  const l = doc.layers.itemByName(name);
  return isValid(l) ? l : null;
}

function ensureLayer(doc, name, opts) {
  opts = opts || {};
  let l = findLayer(doc, name);
  if (!l) {
    l = doc.layers.add();
    l.name = name;
    if (opts.color) { try { l.layerColor = indesign.UIColors[opts.color]; } catch (e) { /* optional */ } }
  }
  l.visible = true;
  l.locked = false;
  if (opts.printable !== undefined) l.printable = opts.printable;
  if (opts.top) { try { l.move(indesign.LocationOptions.AT_BEGINNING); } catch (e) { /* optional */ } }
  return l;
}

function swatch(doc, name) {
  const s = doc.swatches.itemByName(name);
  return isValid(s) ? s : null;
}

/**
 * Find or create a colour swatch.
 * values: CMYK 0-100 x4, RGB 0-255 x3, or LAB.
 */
function ensureColor(doc, name, values, opts) {
  opts = opts || {};
  const existing = doc.colors.itemByName(name);
  if (isValid(existing)) {
    if (opts.update) {
      try { existing.colorValue = values; } catch (e) { /* read-only swatch */ }
    }
    return existing;
  }
  const c = doc.colors.add();
  c.name = name;
  c.model = opts.spot ? indesign.ColorModel.SPOT : indesign.ColorModel.PROCESS;
  c.space = opts.space === "RGB" ? indesign.ColorSpace.RGB : indesign.ColorSpace.CMYK;
  c.colorValue = values;
  return c;
}

const PROTECTED_SWATCHES = ["None", "Paper", "Black", "Registration"];

/* ------------------------------------------------------------------ */
/* Files (cross-platform)                                              */
/* ------------------------------------------------------------------ */

function pathSep() {
  try { return require("os").platform() === "win32" ? "\\" : "/"; } catch (e) { return "/"; }
}

function joinPath(folder, name) {
  const base = folder.nativePath || String(folder);
  const sep = pathSep();
  return base.endsWith(sep) || base.endsWith("/") ? base + name : base + sep + name;
}

function safeFileName(s) {
  return String(s).replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
}

async function pickFolder() {
  const fs = require("uxp").storage.localFileSystem;
  const f = await fs.getFolder();
  if (!f) throw new Error("No folder chosen.");
  return f;
}

async function saveTextFile(suggestedName, text) {
  const fs = require("uxp").storage.localFileSystem;
  const f = await fs.getFileForSaving(suggestedName, { types: ["txt", "csv"] });
  if (!f) throw new Error("Save cancelled.");
  await f.write(text);
  return f;
}

/* ------------------------------------------------------------------ */
/* Panel UI builder                                                    */
/* ------------------------------------------------------------------ */

const ui = {
  schema: null,
  controls: {},
  units: "mm",
  statusEl: null,
};

function h(tag, attrs) {
  const e = document.createElement(tag);
  if (attrs) {
    Object.keys(attrs).forEach((k) => {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
  }
  for (let i = 2; i < arguments.length; i++) {
    const kid = arguments[i];
    if (kid === undefined || kid === null) continue;
    e.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
  }
  return e;
}

function storeKey(id) { return (ui.schema ? ui.schema.id : "plugin") + ":" + id; }
function stored(id, fallback) {
  try {
    const v = localStorage.getItem(storeKey(id));
    return v === null ? fallback : JSON.parse(v);
  } catch (e) { return fallback; }
}
function remember(id, v) {
  try { localStorage.setItem(storeKey(id), JSON.stringify(v)); } catch (e) { /* ignore */ }
}

function resolveOptions(f) {
  let opts = f.options;
  if (typeof opts === "function") {
    try { opts = opts(); } catch (e) { opts = []; }
  }
  return (opts || []).map((o) => (Array.isArray(o) ? o : [o, o]));
}

/* UXP does not reliably report or display select.value, so go through the index. */
function selectValue(sel) {
  const opts = sel._opts || [];
  const i = sel.selectedIndex;
  if (typeof i === "number" && i >= 0 && opts[i]) return String(opts[i][0]);
  return sel.value === undefined || sel.value === null ? "" : sel.value;
}

function chooseOption(sel, value) {
  const opts = sel._opts || [];
  let i = opts.findIndex((o) => String(o[0]) === String(value));
  if (i < 0) i = 0;
  Array.from(sel.querySelectorAll("option")).forEach((o, n) => {
    if (n === i) o.setAttribute("selected", ""); else o.removeAttribute("selected");
  });
  if (opts[i]) sel.setAttribute("value", String(opts[i][0]));
  sel.selectedIndex = i;
}

function fillSelect(sel, f, keep) {
  const opts = resolveOptions(f);
  const current = keep !== undefined ? keep : selectValue(sel);
  while (sel.firstChild) sel.removeChild(sel.firstChild);
  if (!opts.length) opts.push(["", f.empty || "(none)"]);
  opts.forEach(([value, label]) => sel.appendChild(h("option", { value: String(value) }, String(label))));
  sel._opts = opts;
  chooseOption(sel, current);
}

/** A clickable element that also answers to Enter and Space. */
function clickable(cls, role, text, fn) {
  const e = h("div", { class: cls, role: role, tabindex: "0" }, text);
  e.addEventListener("click", fn);
  e.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") { if (ev.preventDefault) ev.preventDefault(); fn(ev); }
  });
  return e;
}

/** On/off row. Keeps its state in el.checked, like a checkbox. */
function makeToggle(text, on, onChange) {
  const mark = h("div", { class: "box" }, "");
  const el = clickable("toggle", "checkbox", null, () => { el.setChecked(!el.checked); onChange(el.checked); });
  el.appendChild(mark);
  el.appendChild(h("div", { class: "toggle-text" }, text));
  el.setChecked = (v) => {
    el.checked = !!v;
    el.className = "toggle" + (v ? " on" : "");
    mark.textContent = v ? "✓" : "";
    el.setAttribute("aria-checked", v ? "true" : "false");
  };
  el.setChecked(on);
  return el;
}

/** Two or three short choices side by side instead of a menu. */
function makeChoice(opts, value, onChange) {
  const el = h("div", { class: "choice", role: "radiogroup" });
  const parts = opts.map(([v, label]) => clickable("seg", "radio", String(label), () => { el.choose(v); onChange(v); }));
  parts.forEach((p) => el.appendChild(p));
  el.choose = (v) => {
    let i = opts.findIndex((o) => String(o[0]) === String(v));
    if (i < 0) i = 0;
    el.chosen = String(opts[i][0]);
    parts.forEach((p, n) => {
      p.className = "seg" + (n === i ? " on" : "") + (n === parts.length - 1 ? " last" : "");
      p.setAttribute("aria-checked", n === i ? "true" : "false");
    });
  };
  el.choose(value);
  return el;
}

function fitsChoice(f, inRow) {
  if (!Array.isArray(f.options) || f.options.length < 2 || f.options.length > 3) return false;
  const chars = resolveOptions(f).reduce((n, o) => n + String(o[1]).length, 0);
  return chars <= (inRow ? 10 : 30);
}

function unitSuffix() { return ui.units; }

function renderField(f, inRow) {
  if (f.type === "row") {
    return h("div", { class: "row" }, ...f.fields.map((x) => h("div", { class: "cell" }, renderField(x, true))));
  }
  if (f.type === "note") return h("div", { class: "note" }, f.text);
  if (f.type === "output") {
    const out = h("div", { class: "output", id: f.id });
    ui.controls[f.id] = { type: "output", el: out, def: f };
    return out;
  }

  const wrap = h("div", { class: "field" });
  const labelText = f.label || "";
  const label = h("div", { class: "label" }, labelText);
  let el;
  let kind = f.type || "text";

  if (f.type === "checkbox") {
    el = makeToggle(labelText, f.persist === false ? !!f.value : stored(f.id, !!f.value), (v) => remember(f.id, v));
    wrap.appendChild(el);
  } else if (f.type === "select" && fitsChoice(f, inRow)) {
    kind = "choice";
    el = makeChoice(resolveOptions(f), f.persist === false ? f.value : stored(f.id, f.value), (v) => {
      remember(f.id, v);
      if (f.onChange) f.onChange(v);
    });
    wrap.appendChild(label);
    wrap.appendChild(el);
  } else if (f.type === "select") {
    el = h("select", { class: "select" });
    fillSelect(el, f, f.persist === false ? f.value : stored(f.id, f.value));
    el.addEventListener("change", () => {
      const v = selectValue(el);
      el.setAttribute("value", String(v));
      remember(f.id, v);
      if (f.onChange) f.onChange(v);
    });
    wrap.appendChild(label);
    wrap.appendChild(el);
  } else if (f.type === "textarea") {
    el = h("textarea", { class: "textarea", rows: f.rows || 4, placeholder: f.placeholder || "" });
    el.value = f.persist === false ? (f.value || "") : stored(f.id, f.value || "");
    el.addEventListener("input", () => remember(f.id, el.value));
    wrap.appendChild(label);
    wrap.appendChild(el);
  } else {
    const isNum = f.type === "number";
    el = h("input", {
      class: "input",
      type: isNum ? "number" : "text",
      step: isNum ? (f.step || "any") : null,
      placeholder: f.placeholder || "",
    });
    el.value = f.persist === false ? (f.value === undefined ? "" : f.value) : stored(f.id, f.value === undefined ? "" : f.value);
    el.addEventListener("input", () => remember(f.id, el.value));
    if (f.unit) {
      label.setAttribute("data-unit-label", labelText);
      label.textContent = labelText + " (" + unitSuffix() + ")";
    } else if (f.suffix) {
      label.textContent = labelText + " (" + f.suffix + ")";
    }
    wrap.appendChild(label);
    wrap.appendChild(el);
  }

  ui.controls[f.id] = { type: kind, el: el, def: f };
  return wrap;
}

function renderUnits(schema) {
  const names = ["mm", "cm", "in", "pt", "pc"];
  ui.units = stored("__units", schema.units || "mm");
  if (names.indexOf(ui.units) < 0) ui.units = "mm";
  const pick = makeChoice(names.map((u) => [u, u]), ui.units, (unit) => {
    const old = UNIT_TO_PT[ui.units];
    const neu = UNIT_TO_PT[unit];
    // convert the values that are on screen so they keep their meaning
    Object.keys(ui.controls).forEach((id) => {
      const c = ui.controls[id];
      if (c.def.unit && c.el.value !== "") {
        const v = parseFloat(c.el.value);
        if (!isNaN(v)) { c.el.value = String(round(v * old / neu, 3)); remember(id, c.el.value); }
      }
    });
    ui.units = unit;
    remember("__units", ui.units);
    Array.from(document.querySelectorAll("[data-unit-label]")).forEach((n) => {
      n.textContent = n.getAttribute("data-unit-label") + " (" + ui.units + ")";
    });
  });
  return h("div", { class: "field units" }, h("div", { class: "label" }, "Units"), pick);
}

/** One foldable tool. Sections without buttons hold options or results, so they start open. */
function renderSection(s, n) {
  const key = "__open" + n;
  const hasActions = !!(s.actions && s.actions.length);
  const main = hasActions && s.actions.some((a) => a.cta);
  const onlyResults = (s.fields || []).length > 0 && s.fields.every((f) => f.type === "output");
  let open = onlyResults || !!stored(key, n === 0 || main);

  const arrow = h("div", { class: "arrow" }, "");
  const head = clickable("section-head", "button", null, () => { paint(!open); remember(key, open); });
  head.appendChild(h("div", { class: "section-title" }, s.title));
  head.appendChild(arrow);
  const body = h("div", { class: "section-body" });
  const sec = h("div", { class: "section" }, head, body);
  function paint(v) {
    open = v;
    body.style.display = v ? "block" : "none";
    arrow.textContent = v ? "−" : "+";
    head.setAttribute("aria-expanded", v ? "true" : "false");
  }

  if (s.hint) body.appendChild(h("div", { class: "note" }, s.hint));
  (s.fields || []).forEach((f) => body.appendChild(renderField(f)));
  if (hasActions) {
    const bar = h("div", { class: "actions" });
    const first = s.actions.find((a) => a.cta) || (s.actions.length === 1 ? s.actions[0] : null);
    s.actions.slice().sort((a, b) => (b === first ? 1 : 0) - (a === first ? 1 : 0)).forEach((a) => {
      bar.appendChild(clickable("btn" + (a === first ? " main" : ""), "button", a.label, () => runAction(a)));
    });
    body.appendChild(bar);
  }
  paint(open);
  return sec;
}

function mount(schema) {
  ui.schema = schema;
  ui.controls = {};
  const root = document.getElementById("app");
  while (root.firstChild) root.removeChild(root.firstChild);

  const page = h("div", { class: "page" });
  page.appendChild(h("div", { class: "title" }, schema.title));
  if (schema.subtitle) page.appendChild(h("div", { class: "subtitle" }, schema.subtitle));

  const usesUnits = schema.sections.some((s) => JSON.stringify(s.fields || [], (k, v) => (typeof v === "function" ? undefined : v)).indexOf('"unit":true') >= 0);
  if (usesUnits) page.appendChild(renderUnits(schema));
  schema.sections.forEach((s, n) => page.appendChild(renderSection(s, n)));

  // The message bar sits outside the scrolling area, so results are always visible.
  ui.statusEl = h("div", { class: "status" }, "");
  root.appendChild(h("div", { class: "scroll" }, page));
  root.appendChild(ui.statusEl);
  ready();
  if (schema.onMount) { try { schema.onMount(); } catch (e) { console.warn(e); } }
}

function ready() {
  let n = 0;
  try { n = app.documents.length; } catch (e) { /* ignore */ }
  status(n ? "Ready." : "Open a document to start.", "info");
}

function refreshSelects() {
  Object.keys(ui.controls).forEach((id) => {
    const c = ui.controls[id];
    if (c.type === "select" && typeof c.def.options === "function") fillSelect(c.el, c.def);
  });
}

function control(id) {
  const c = ui.controls[id];
  if (!c) throw new Error("Unknown field: " + id);
  return c;
}

function get(id) {
  const c = control(id);
  if (c.type === "checkbox") return !!c.el.checked;
  if (c.type === "choice") return c.el.chosen;
  if (c.type === "select") return selectValue(c.el);
  if (c.type === "number") {
    const v = parseFloat(c.el.value);
    if (isNaN(v)) throw new Error('"' + (c.def.label || id) + '" needs a number.');
    if (c.def.min !== undefined && v < c.def.min) throw new Error('"' + (c.def.label || id) + '" must be at least ' + c.def.min + ".");
    if (c.def.max !== undefined && v > c.def.max) throw new Error('"' + (c.def.label || id) + '" must be at most ' + c.def.max + ".");
    return v;
  }
  return c.el.value;
}

function int(id) { return Math.round(get(id)); }

/** A measurement field converted to points. */
function len(id) { return get(id) * UNIT_TO_PT[ui.units]; }

function set(id, v) {
  const c = control(id);
  if (c.type === "checkbox") {
    c.el.setChecked(v);
  } else if (c.type === "choice") {
    c.el.choose(v);
  } else if (c.type === "select") {
    chooseOption(c.el, v);
  } else {
    c.el.value = String(v);
  }
  remember(id, c.type === "checkbox" ? !!v : String(v));
}

function setLen(id, pt) { set(id, round(pt / UNIT_TO_PT[ui.units], 3)); }

function fmtLen(pt, digits) {
  return round(pt / UNIT_TO_PT[ui.units], digits === undefined ? 2 : digits) + " " + ui.units;
}

function round(v, d) { const p = Math.pow(10, d); return Math.round(v * p) / p; }

function status(msg, kind) {
  if (!ui.statusEl) return;
  ui.statusEl.textContent = msg;
  ui.statusEl.className = "status " + (kind || "");
}

/**
 * Render a clickable list into an output field.
 * items: [{ text, level: "err"|"warn"|"ok"|"info", onClick, swatch: "#hex" }]
 */
function list(id, items, emptyText) {
  const out = control(id).el;
  while (out.firstChild) out.removeChild(out.firstChild);
  if (!items.length) {
    out.appendChild(h("div", { class: "item ok" }, emptyText || "Nothing to report."));
    return;
  }
  items.forEach((it) => {
    const row = h("div", { class: "item " + (it.level || "info") + (it.onClick ? " link" : "") });
    if (it.swatch) row.appendChild(h("span", { class: "chip", style: "background-color:" + it.swatch }));
    row.appendChild(h("span", null, it.text));
    if (it.onClick) {
      row.addEventListener("click", () => {
        try { it.onClick(); } catch (e) { status(e.message || String(e), "err"); }
      });
    }
    out.appendChild(row);
  });
}

/** Select an object and bring its page into view. */
function reveal(obj) {
  let target = obj;
  try {
    if (!target.geometricBounds && target.parentTextFrames && target.parentTextFrames.length) {
      target = target.parentTextFrames[0];
    }
  } catch (e) { /* keep original */ }
  try {
    const page = target.parentPage;
    if (page) app.activeWindow.activePage = page;
  } catch (e) { /* on pasteboard */ }
  try { app.select(obj); } catch (e) { try { app.select(target); } catch (e2) { /* ignore */ } }
}

let busy = false;

async function runAction(a) {
  if (busy) return;
  busy = true;
  status("Working…", "info");
  try {
    let res;
    if (a.noDoc) {
      res = await a.run();
    } else {
      const doc = activeDoc();
      if (a.async) res = await withPointsAsync(doc, () => a.run(doc));
      else if (a.readOnly) res = withPoints(doc, () => a.run(doc));
      else res = undoable(a.undo || a.label, () => withPoints(doc, () => a.run(doc)));
    }
    status(res || "Done.", "ok");
  } catch (e) {
    console.error(e);
    status((e && e.message) ? e.message : String(e), "err");
  } finally {
    busy = false;
  }
}

/* Register the panel; the UI is built when the panel is created. */
function startPanel(schemaFactory) {
  const build = () => mount(schemaFactory());
  let mounted = false;
  try {
    require("uxp").entrypoints.setup({
      panels: {
        main: {
          create() { if (!mounted) { build(); mounted = true; } },
          show() { if (!mounted) { build(); mounted = true; } else { refreshSelects(); ready(); } },
        },
      },
    });
  } catch (e) {
    console.warn("entrypoints.setup failed, building directly", e);
  }
  // Some hosts render the HTML before calling create(); make sure the UI exists.
  setTimeout(() => { if (!mounted) { build(); mounted = true; } }, 0);
}

module.exports = {
  indesign, app, UNIT_TO_PT,
  toArray, enumIs, typeName, isValid, sameObj, activeDoc, selection, selectedItems, activePage,
  withPoints, undoable,
  bounds, width, height, unionBounds, moveBy, moveTo, isLeftPage, isFacing, marginBox, bleedOffsets, bleedBox,
  makeRect, makeOval, makeText, makeLine, addGuide, assign,
  findLayer, ensureLayer, swatch, ensureColor, PROTECTED_SWATCHES,
  pathSep, joinPath, safeFileName, pickFolder, saveTextFile,
  ui, h, mount, get, int, len, set, setLen, fmtLen, round, status, list, reveal, refreshSelects, startPanel,
};
