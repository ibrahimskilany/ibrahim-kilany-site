/* TypeScale Studio — modular type scales turned into paragraph styles. */
const K = require("./lib.js");

const RATIOS = [
  ["1.067", "Minor second 1.067"], ["1.125", "Major second 1.125"], ["1.2", "Minor third 1.2"], ["1.25", "Major third 1.25"],
  ["1.333", "Perfect fourth 1.333"], ["1.414", "Augmented fourth 1.414"], ["1.5", "Perfect fifth 1.5"], ["1.618", "Golden ratio 1.618"],
];

function compute(doc) {
  const base = K.get("base");
  const ratio = parseFloat(K.get("ratio"));
  const lead = K.get("leadRatio");
  const grid = K.get("snap") && doc ? doc.gridPreferences.baselineDivision : 0;
  const headings = Math.max(1, Math.min(6, K.int("headings")));
  // H1 is `headings` steps above body, the last heading one step above
  const levels = [];
  for (let i = 1; i <= headings; i++) levels.push({ name: "H" + i, step: headings - i + 1, heading: true });
  levels.push({ name: "Body", step: 0 }, { name: "Caption", step: -1 }, { name: "Small", step: -2 });
  return levels.map((l) => {
    const size = K.round(base * Math.pow(ratio, l.step), 1);
    let leading = K.round(size * (l.heading ? Math.max(1.05, lead - 0.2) : lead), 1);
    if (grid > 0) leading = Math.max(grid, Math.ceil(leading / grid - 1e-6) * grid);
    return { name: l.name, step: l.step, size, leading, heading: !!l.heading };
  });
}

function preview(doc) {
  const rows = compute(doc);
  K.list("preview", rows.map((r) => ({ text: r.name + " — " + r.size + " pt / " + r.leading + " pt", level: r.heading ? "info" : "ok" })));
  return "Scale ratio " + K.get("ratio") + " from " + K.get("base") + " pt.";
}

function create(doc) {
  const rows = compute(doc);
  const groupName = K.get("group") || "Type Scale";
  let group = doc.paragraphStyleGroups.itemByName(groupName);
  if (!K.isValid(group)) { group = doc.paragraphStyleGroups.add(); group.name = groupName; }
  const bodyFont = String(K.get("bodyFont") || "").trim();
  const headFont = String(K.get("headFont") || "").trim();
  const spaceLines = K.get("space");
  const snap = K.get("snap");
  let body = null;
  const styles = {};

  const fontParts = (f) => {
    const [family, style] = f.split(/\s*[\t|]\s*/);
    return { family, style };
  };

  rows.slice().sort((a, b) => (a.name === "Body" ? -1 : b.name === "Body" ? 1 : 0)).forEach((r) => {
    let ps = group.paragraphStyles.itemByName(r.name);
    if (!K.isValid(ps)) { ps = group.paragraphStyles.add(); ps.name = r.name; }
    if (body && r.name !== "Body") { try { ps.basedOn = body; } catch (e) { /* ok */ } }
    ps.pointSize = r.size;
    ps.leading = r.leading;
    const f = r.heading ? (headFont || bodyFont) : bodyFont;
    if (f) {
      const { family, style } = fontParts(f);
      try { ps.appliedFont = family; } catch (e) { console.warn("font", e); }
      if (style) { try { ps.fontStyle = style; } catch (e) { /* ok */ } }
    } else if (r.heading && K.get("boldHeads")) {
      try { ps.fontStyle = "Bold"; } catch (e) { /* ok */ }
    }
    ps.spaceBefore = r.heading ? r.leading * spaceLines : 0;
    ps.spaceAfter = r.heading ? r.leading * Math.max(0, spaceLines / 2) : 0;
    try { ps.alignToBaseline = !!snap && r.name === "Body"; } catch (e) { /* ok */ }
    if (r.heading) { try { ps.keepWithNext = 1; } catch (e) { /* ok */ } }
    if (r.name === "Body") body = ps;
    styles[r.name] = ps;
  });
  // headings are followed by body text
  Object.keys(styles).forEach((k) => {
    if (/^H\d/.test(k) && body) { try { styles[k].nextStyle = body; } catch (e) { /* ok */ } }
  });
  preview(doc);
  return "Created/updated " + rows.length + " paragraph styles in “" + groupName + "”.";
}

function specimen(doc) {
  const rows = compute(doc);
  const page = K.activePage();
  const box = K.marginBox(page);
  const groupName = K.get("group") || "Type Scale";
  const group = doc.paragraphStyleGroups.itemByName(groupName);
  if (!K.isValid(group)) throw new Error("Create the styles first.");
  const tf = K.makeText(page, box, "");
  const story = tf.parentStory;
  rows.forEach((r, i) => {
    const text = r.name + " · " + r.size + "/" + r.leading + " — The quick brown fox jumps over the lazy dog" + (i < rows.length - 1 ? "\r" : "");
    story.insertionPoints.item(-1).contents = text;
  });
  K.toArray(story.paragraphs).forEach((p, i) => {
    const ps = group.paragraphStyles.itemByName(rows[i].name);
    if (K.isValid(ps)) p.appliedParagraphStyle = ps;
  });
  return "Placed a type specimen on page " + page.name + ".";
}

K.startPanel(() => ({
  id: "typescale",
  title: "TypeScale Studio",
  subtitle: "Harmonious type hierarchies as paragraph styles",
  sections: [
    {
      title: "Scale",
      fields: [
        { type: "row", fields: [
          { id: "base", type: "number", label: "Body size", suffix: "pt", value: 10 },
          { id: "headings", type: "number", label: "Heading levels", value: 4, min: 1, max: 6 },
        ] },
        { id: "ratio", type: "select", label: "Ratio", value: "1.25", options: RATIOS },
        { type: "row", fields: [
          { id: "leadRatio", type: "number", label: "Body leading ×", value: 1.4 },
          { id: "space", type: "number", label: "Space above heads (lines)", value: 1 },
        ] },
        { id: "snap", type: "checkbox", label: "Round leading to the baseline grid", value: true },
        { id: "preview", type: "output" },
      ],
      actions: [{ label: "Preview", readOnly: true, run: preview }],
    },
    {
      title: "Styles",
      fields: [
        { id: "group", type: "text", label: "Style group", value: "Type Scale" },
        { id: "bodyFont", type: "text", label: "Body font (Family | Style)", placeholder: "Minion Pro | Regular" },
        { id: "headFont", type: "text", label: "Heading font (Family | Style)", placeholder: "Myriad Pro | Bold" },
        { id: "boldHeads", type: "checkbox", label: "Bold headings when no font is set", value: true },
      ],
      actions: [
        { label: "Create styles", cta: true, run: create },
        { label: "Place specimen", run: specimen },
      ],
    },
  ],
}));
