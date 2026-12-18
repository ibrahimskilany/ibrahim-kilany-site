/* Typo Cleaner — one-click GREP clean-up of imported text. */
const K = require("./lib.js");
const { indesign, app } = K;

// [id, label, find, change, default-on]
const FIXES = [
  ["multiSpace", "Multiple spaces → one", " {2,}", " ", true],
  ["spacePunct", "Remove space before , . ; : ! ?", " +(?=[,.;:!?])", "", true],
  ["trailing", "Trailing spaces at paragraph end", "[ \\t]+(?=\\r|$)", "", true],
  ["leading", "Leading spaces at paragraph start", "^[ \\t]+", "", true],
  ["multiReturn", "Empty paragraphs (multiple returns)", "\\r{2,}", "\\r", true],
  ["multiTab", "Multiple tabs → one", "\\t{2,}", "\\t", false],
  ["emDash", "Double hyphen → em dash", "--", "~_", true],
  ["enDash", "Hyphen in number ranges → en dash", "(?<=\\d)-(?=\\d)", "~=", true],
  ["ellipsis", "Three dots → ellipsis", "\\.\\.\\.", "~e", true],
  ["dqOpen", "Straight \" → curly quotes", "(^|\\s|[(\\[{])\"", "$1~{", true],
  ["dqClose", "", "\"", "~}", true],
  ["sqOpen", "Straight ' → curly quotes / apostrophes", "(^|\\s|[(\\[{])'", "$1~[", true],
  ["sqClose", "", "'", "~]", true],
  ["nbspUnits", "No-break space between number and unit", "(\\d) (%|mm|cm|m|km|kg|g|pt|px|°C|EGP|USD)\\b", "$1~S$2", false],
  ["arabicComma", "Latin comma in Arabic text → ،", "(?<=[\\x{0600}-\\x{06FF}]),", "،", false],
];

function scopeTarget(doc) {
  if (K.get("scope") === "doc") return doc;
  const sel = K.selection()[0];
  if (!sel) throw new Error("Select text or a text frame, or choose “Whole document”.");
  if (sel.parentStory && typeof sel.changeGrep === "function" && !sel.geometricBounds) return sel; // a text selection
  if (sel.parentStory) return sel.parentStory;
  throw new Error("The selection does not contain text.");
}

function reset() {
  app.findGrepPreferences = indesign.NothingEnum.NOTHING;
  app.changeGrepPreferences = indesign.NothingEnum.NOTHING;
}

function runFixes(doc, dryRun) {
  const target = scopeTarget(doc);
  try {
    app.findChangeGrepOptions.includeMasterPages = K.get("masters");
    app.findChangeGrepOptions.includeLockedStoriesForFind = false;
    app.findChangeGrepOptions.includeHiddenLayers = false;
  } catch (e) { /* ok */ }

  const jobs = FIXES.filter((f) => {
    // quote fixes come in pairs: the second half follows the first checkbox
    const owner = f[1] ? f[0] : FIXES[FIXES.indexOf(f) - 1][0];
    return K.get(owner);
  }).map((f) => ({ label: f[1] || "(closing quotes)", find: f[2], change: f[3] }));

  const custom = String(K.get("findCustom") || "");
  if (custom) jobs.push({ label: "Custom: " + custom, find: custom, change: String(K.get("changeCustom") || "") });

  const results = [];
  let total = 0;
  jobs.forEach((j) => {
    reset();
    try {
      app.findGrepPreferences.findWhat = j.find;
      let n;
      if (dryRun) n = target.findGrep().length;
      else {
        app.changeGrepPreferences.changeTo = j.change;
        n = target.changeGrep().length;
      }
      total += n;
      if (n) results.push({ text: j.label + ": " + n, level: dryRun ? "warn" : "ok" });
    } catch (e) {
      results.push({ text: j.label + ": " + (e.message || "GREP error"), level: "err" });
    }
  });
  reset();
  K.list("out", results, dryRun ? "Nothing to clean." : "No changes were needed.");
  return (dryRun ? "Found " : "Fixed ") + total + " occurrence(s).";
}

K.startPanel(() => ({
  id: "typocleaner",
  title: "Typo Cleaner",
  subtitle: "Clean imported Word / email text in seconds",
  sections: [
    {
      title: "Fixes",
      fields: FIXES.filter((f) => f[1]).map((f) => ({ id: f[0], type: "checkbox", label: f[1], value: f[4] })),
    },
    {
      title: "Custom GREP",
      fields: [
        { id: "findCustom", type: "text", label: "Find", placeholder: "e.g. (?i)e-mail" },
        { id: "changeCustom", type: "text", label: "Change to", placeholder: "email" },
      ],
    },
    {
      title: "Run",
      fields: [
        { type: "row", fields: [
          { id: "scope", type: "select", label: "Scope", value: "doc", options: [["doc", "Whole document"], ["sel", "Selection / story"]] },
          { id: "masters", type: "checkbox", label: "Include parent pages", value: false },
        ] },
        { id: "out", type: "output" },
      ],
      actions: [
        { label: "Preview", readOnly: true, run: (doc) => runFixes(doc, true) },
        { label: "Clean text", cta: true, run: (doc) => runFixes(doc, false) },
      ],
    },
  ],
}));
