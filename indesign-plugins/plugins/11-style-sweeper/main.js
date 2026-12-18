/* Style Sweeper — find and remove unused styles, swatches, layers and parent pages. */
const K = require("./lib.js");
const { indesign, app } = K;

let found = { para: [], char: [], obj: [], swatch: [], layer: [], parent: [] };

function resetFind() {
  try { app.findTextPreferences = indesign.NothingEnum.NOTHING; } catch (e) { /* ok */ }
  try { app.findObjectPreferences = indesign.NothingEnum.NOTHING; } catch (e) { /* ok */ }
}

function isBuiltIn(name) { return /^\[.*\]$/.test(name); }

function used(doc, kind, style) {
  resetFind();
  try {
    if (kind === "obj") {
      app.findObjectPreferences.appliedObjectStyles = style;
      return doc.findObject().length > 0;
    }
    if (kind === "para") app.findTextPreferences.appliedParagraphStyle = style;
    else app.findTextPreferences.appliedCharacterStyle = style;
    return doc.findText().length > 0;
  } catch (e) {
    return true; // when in doubt, keep it
  } finally {
    resetFind();
  }
}

function referenced(styles, target) {
  // keep styles that other styles are based on or point to as "next style"
  return styles.some((s) => {
    try {
      if (K.sameObj(s.basedOn, target)) return true;
      if (s.nextStyle && K.sameObj(s.nextStyle, target) && !K.sameObj(s, target)) return true;
    } catch (e) { /* ok */ }
    return false;
  });
}

function scan(doc) {
  found = { para: [], char: [], obj: [], swatch: [], layer: [], parent: [] };
  const paras = K.toArray(doc.allParagraphStyles);
  const chars = K.toArray(doc.allCharacterStyles);
  const objs = K.toArray(doc.allObjectStyles);
  if (K.get("doPara")) paras.forEach((s) => { if (!isBuiltIn(s.name) && !used(doc, "para", s) && !referenced(paras, s)) found.para.push(s); });
  if (K.get("doChar")) chars.forEach((s) => { if (!isBuiltIn(s.name) && !used(doc, "char", s) && !referenced(chars, s)) found.char.push(s); });
  if (K.get("doObj")) objs.forEach((s) => { if (!isBuiltIn(s.name) && !used(doc, "obj", s) && !referenced(objs, s)) found.obj.push(s); });
  if (K.get("doSwatch")) {
    K.toArray(doc.unusedSwatches).forEach((s) => {
      try { if (s.name && K.PROTECTED_SWATCHES.indexOf(s.name) < 0 && ["Cyan", "Magenta", "Yellow"].indexOf(s.name) < 0) found.swatch.push(s); } catch (e) { /* ok */ }
    });
  }
  if (K.get("doLayer")) {
    const layers = K.toArray(doc.layers);
    layers.forEach((l) => { if (layers.length > 1 && l.pageItems.length === 0) found.layer.push(l); });
  }
  if (K.get("doParent")) {
    const usedIds = {};
    K.toArray(doc.pages).forEach((p) => { try { if (p.appliedMaster) usedIds[p.appliedMaster.id] = true; } catch (e) { /* ok */ } });
    K.toArray(doc.masterSpreads).forEach((m) => { try { if (m.appliedMaster) usedIds[m.appliedMaster.id] = true; } catch (e) { /* ok */ } });
    K.toArray(doc.masterSpreads).forEach((m) => { if (!usedIds[m.id]) found.parent.push(m); });
  }

  const label = { para: "Paragraph style", char: "Character style", obj: "Object style", swatch: "Swatch", layer: "Empty layer", parent: "Unused parent" };
  const items = [];
  Object.keys(found).forEach((k) => found[k].forEach((s) => items.push({ text: label[k] + ": " + s.name, level: "warn" })));
  K.list("out", items, "Document is already tidy.");
  return items.length + " unused item(s) found. Review, then press Remove.";
}

function sweep(doc) {
  scan(doc);
  let n = 0;
  const fail = [];
  const kill = (arr, fn) => arr.forEach((s) => {
    const name = s.name;
    try { fn(s); n++; } catch (e) { fail.push(name); }
  });
  const basicPara = doc.paragraphStyles.itemByName("[Basic Paragraph]");
  const noneChar = doc.characterStyles.itemByName("[None]");
  kill(found.para, (s) => s.remove(basicPara));
  kill(found.char, (s) => s.remove(noneChar));
  kill(found.obj, (s) => s.remove());
  kill(found.swatch, (s) => s.remove());
  kill(found.layer, (s) => s.remove());
  kill(found.parent, (s) => s.remove());
  // remove style groups that ended up empty
  K.toArray(doc.paragraphStyleGroups).forEach((g) => { try { if (!g.paragraphStyles.length && !g.paragraphStyleGroups.length) g.remove(); } catch (e) { /* ok */ } });
  K.toArray(doc.characterStyleGroups).forEach((g) => { try { if (!g.characterStyles.length && !g.characterStyleGroups.length) g.remove(); } catch (e) { /* ok */ } });
  K.list("out", [{ text: "Removed " + n + " item(s).", level: "ok" }].concat(fail.map((f) => ({ text: "Could not remove " + f, level: "err" }))));
  return "Removed " + n + " unused item(s)" + (fail.length ? ", " + fail.length + " skipped." : ".");
}

function clearOverrides(doc) {
  const scope = K.get("ovScope");
  let targets = [];
  if (scope === "sel") {
    selectionTexts().forEach((t) => targets.push(t));
    if (!targets.length) throw new Error("Select text or text frames.");
  } else {
    targets = K.toArray(doc.stories);
  }
  const charToo = K.get("ovChar");
  let n = 0;
  targets.forEach((t) => {
    K.toArray(t.paragraphs).forEach((p) => {
      try {
        p.clearOverrides(charToo ? indesign.OverrideType.ALL : indesign.OverrideType.PARAGRAPH_ONLY);
        n++;
      } catch (e) { /* ok */ }
    });
  });
  return "Cleared local overrides in " + n + " paragraph(s).";
}

function selectionTexts() {
  const out = [];
  K.selection().forEach((s) => {
    if (s.parentStory && s.paragraphs) out.push(s);
    else if (s.parentStory) out.push(s.parentStory);
  });
  return out;
}

K.startPanel(() => ({
  id: "stylesweeper",
  title: "Style Sweeper",
  subtitle: "Tidy documents before hand-off",
  sections: [
    {
      title: "Find unused",
      fields: [
        { id: "doPara", type: "checkbox", label: "Paragraph styles", value: true },
        { id: "doChar", type: "checkbox", label: "Character styles", value: true },
        { id: "doObj", type: "checkbox", label: "Object styles", value: true },
        { id: "doSwatch", type: "checkbox", label: "Swatches", value: true },
        { id: "doLayer", type: "checkbox", label: "Empty layers", value: true },
        { id: "doParent", type: "checkbox", label: "Unused parent pages", value: false },
        { id: "out", type: "output" },
      ],
      actions: [
        { label: "Scan", readOnly: true, run: scan },
        { label: "Remove unused", cta: true, run: sweep },
      ],
    },
    {
      title: "Local overrides",
      fields: [
        { type: "row", fields: [
          { id: "ovScope", type: "select", label: "Where", value: "sel", options: [["sel", "Selection"], ["doc", "Whole document"]] },
          { id: "ovChar", type: "checkbox", label: "Include character formatting", value: false },
        ] },
      ],
      actions: [{ label: "Clear overrides", run: clearOverrides }],
    },
  ],
}));
