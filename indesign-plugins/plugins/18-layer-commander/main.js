/* Layer Commander — layer templates, moving, visibility and locking. */
const K = require("./lib.js");

// top-most first: [name, printable, spotColor?]
const PRESETS = {
  print: [["Notes", false], ["Text", true], ["Images", true], ["Background", true]],
  editorial: [["Folios", true], ["Text", true], ["Captions", true], ["Images", true], ["Background", true]],
  packaging: [["Info (non-printing)", false], ["Dieline", true, "Dieline"], ["Varnish", true, "Spot Varnish"], ["Text", true], ["Artwork", true]],
  bilingual: [["Arabic", true], ["English", true], ["Images", true], ["Background", true]],
  web: [["Annotations", false], ["UI", true], ["Content", true], ["Background", true]],
};

function layerNames() {
  try { return K.toArray(K.app.activeDocument.layers).map((l) => l.name); } catch (e) { return []; }
}

function createSet(doc) {
  const set = PRESETS[K.get("preset")];
  let made = 0;
  // create bottom-up so the final order matches the list
  set.slice().reverse().forEach(([name, printable, spot]) => {
    const existed = !!K.findLayer(doc, name);
    const l = K.ensureLayer(doc, name, { printable, top: true });
    if (!existed) made++;
    if (spot) {
      // finishing layers get a matching spot swatch so they separate onto their own plate
      K.ensureColor(doc, spot, [0, 100, 0, 0], { spot: true });
      try { l.layerColor = K.indesign.UIColors.MAGENTA; } catch (e) { /* ok */ }
    }
  });
  if (K.get("removeEmpty")) {
    K.toArray(doc.layers).forEach((l) => {
      if (set.some((s) => s[0] === l.name)) return;
      if (l.pageItems.length === 0 && doc.layers.length > 1) l.remove();
    });
  }
  K.refreshSelects();
  return "Layer set ready (" + made + " new layer" + (made === 1 ? "" : "s") + ").";
}

function moveSel(doc) {
  const items = K.selectedItems();
  if (!items.length) throw new Error("Select objects to move.");
  const l = K.findLayer(doc, K.get("target"));
  if (!l) throw new Error("Choose a layer (press ↻ to refresh).");
  l.locked = false;
  items.forEach((it) => { it.itemLayer = l; });
  return "Moved " + items.length + " object(s) to “" + l.name + "”.";
}

function targetLayer(doc) {
  const name = K.get("target");
  return K.findLayer(doc, name) || doc.activeLayer;
}

function solo(doc) {
  const keep = targetLayer(doc);
  K.toArray(doc.layers).forEach((l) => { l.visible = l.name === keep.name; });
  return "Showing only “" + keep.name + "”.";
}

function showAll(doc) {
  K.toArray(doc.layers).forEach((l) => { l.visible = true; });
  return "All layers visible.";
}

function lockOthers(doc) {
  const keep = targetLayer(doc);
  K.toArray(doc.layers).forEach((l) => { l.locked = l.name !== keep.name; });
  return "Locked all layers except “" + keep.name + "”.";
}

function unlockAll(doc) {
  K.toArray(doc.layers).forEach((l) => { l.locked = false; });
  return "All layers unlocked.";
}

function summary(doc) {
  const rows = K.toArray(doc.layers).map((l) => ({
    text: l.name + " — " + l.pageItems.length + " item(s)" + (l.visible ? "" : " · hidden") + (l.locked ? " · locked" : "") + (l.printable ? "" : " · non-printing"),
    level: l.pageItems.length ? "info" : "warn",
    onClick: () => { K.app.activeDocument.activeLayer = l; K.set("target", l.name); },
  }));
  K.list("out", rows);
  return rows.length + " layer(s). Click one to make it active.";
}

function mergeInto(doc) {
  const into = targetLayer(doc);
  if (!K.get("confirmMerge")) throw new Error("Tick “I understand” to merge all layers into one.");
  const others = K.toArray(doc.layers).filter((l) => l.name !== into.name);
  into.locked = false;
  let n = 0;
  others.forEach((l) => {
    l.locked = false;
    K.toArray(l.pageItems).forEach((it) => { it.itemLayer = into; n++; });
    l.remove();
  });
  K.refreshSelects();
  return "Merged " + others.length + " layer(s) (" + n + " items) into “" + into.name + "”.";
}

K.startPanel(() => ({
  id: "layercommander",
  title: "Layer Commander",
  subtitle: "Layer templates & quick layer actions",
  sections: [
    {
      title: "Layer templates",
      fields: [
        { id: "preset", type: "select", label: "Template", value: "print", options: [
          ["print", "Print standard"], ["editorial", "Editorial / magazine"], ["packaging", "Packaging (dieline + varnish)"],
          ["bilingual", "Bilingual Arabic / English"], ["web", "Screen / UI mock-up"],
        ] },
        { id: "removeEmpty", type: "checkbox", label: "Delete other empty layers", value: false },
      ],
      actions: [{ label: "Create layers", cta: true, run: createSet }],
    },
    {
      title: "Selected layer",
      fields: [{ id: "target", type: "select", label: "Layer", options: layerNames }],
      actions: [
        { label: "Move selection here", run: moveSel },
        { label: "Solo", run: solo },
        { label: "Show all", run: showAll },
        { label: "Lock others", run: lockOthers },
        { label: "Unlock all", run: unlockAll },
      ],
    },
    {
      title: "Overview",
      fields: [{ id: "out", type: "output" }],
      actions: [{ label: "List layers", readOnly: true, run: summary }],
    },
    {
      title: "Flatten",
      fields: [{ id: "confirmMerge", type: "checkbox", label: "I understand: merge every layer into the selected one", value: false, persist: false }],
      actions: [{ label: "Merge layers", run: mergeInto }],
    },
  ],
}));
