/* Image Fitter — batch fitting, auto-fit and resolution-aware scaling. */
const K = require("./lib.js");
const { indesign } = K;

const ANCHORS = [
  ["CENTER_ANCHOR", "Centre"], ["TOP_LEFT_ANCHOR", "Top left"], ["TOP_CENTER_ANCHOR", "Top centre"], ["TOP_RIGHT_ANCHOR", "Top right"],
  ["LEFT_CENTER_ANCHOR", "Left centre"], ["RIGHT_CENTER_ANCHOR", "Right centre"],
  ["BOTTOM_LEFT_ANCHOR", "Bottom left"], ["BOTTOM_CENTER_ANCHOR", "Bottom centre"], ["BOTTOM_RIGHT_ANCHOR", "Bottom right"],
];

function graphicFrames(doc) {
  const scope = K.get("scope");
  let graphics;
  if (scope === "sel") {
    graphics = [];
    K.selection().forEach((s) => {
      try {
        if (s.allGraphics && s.allGraphics.length) K.toArray(s.allGraphics).forEach((g) => graphics.push(g));
        else if (s.parent && s.itemLink) graphics.push(s); // the image itself is selected
      } catch (e) { /* ok */ }
    });
  } else if (scope === "page") graphics = K.toArray(K.activePage().allGraphics);
  else graphics = K.toArray(doc.allGraphics);
  if (!graphics.length) throw new Error("No placed images in the chosen scope.");
  return graphics.map((g) => ({ g, frame: g.parent }));
}

function fit(doc) {
  const how = K.get("fitMode");
  const list = graphicFrames(doc);
  const anchor = indesign.AnchorPoint[K.get("anchor")];
  list.forEach(({ frame }) => {
    try { frame.frameFittingOptions.fittingAlignment = anchor; } catch (e) { /* ok */ }
    frame.fit(indesign.FitOptions[how]);
    if (how === "FILL_PROPORTIONALLY" || how === "PROPORTIONALLY") {
      // re-centre on the chosen reference point
      try { frame.fit(indesign.FitOptions.APPLY_FRAME_FITTING_OPTIONS); } catch (e) { /* ok */ }
    }
  });
  return "Fitted " + list.length + " image(s).";
}

function autoFit(doc) {
  const list = graphicFrames(doc);
  const on = K.get("autoFit");
  const anchor = indesign.AnchorPoint[K.get("anchor")];
  const map = { FILL_PROPORTIONALLY: "FILL_PROPORTIONALLY", PROPORTIONALLY: "PROPORTIONALLY", CONTENT_TO_FRAME: "CONTENT_TO_FRAME" };
  list.forEach(({ frame }) => {
    const f = frame.frameFittingOptions;
    f.autoFit = on;
    f.fittingAlignment = anchor;
    const m = map[K.get("fitMode")];
    if (m) { try { f.fittingOnEmptyFrame = indesign.EmptyFrameFittingOptions[m]; } catch (e) { /* ok */ } }
  });
  return (on ? "Enabled" : "Disabled") + " Auto-Fit on " + list.length + " frame(s).";
}

function ppiReport(doc) {
  const list = graphicFrames(doc);
  const min = K.get("targetPpi");
  const rows = list.map(({ g }) => {
    let eff = null, act = null;
    try { eff = g.effectivePpi; act = g.actualPpi; } catch (e) { /* vector */ }
    const name = (() => { try { return g.itemLink.name; } catch (e) { return K.typeName(g); } })();
    if (!eff || !eff.length) return { text: name + " — vector", level: "ok", onClick: () => K.reveal(g.parent) };
    const e = Math.round(Math.min(eff[0], eff[1]));
    const scale = Math.round(g.horizontalScale);
    return {
      text: name + " — " + e + " ppi effective (" + Math.round(act[0]) + " actual, " + scale + "%)",
      level: e < min * 0.8 ? "err" : e < min ? "warn" : "ok",
      onClick: () => K.reveal(g.parent),
    };
  });
  K.list("out", rows);
  return rows.filter((r) => r.level !== "ok").length + " of " + rows.length + " image(s) below " + min + " ppi.";
}

function scaleToPpi(doc) {
  const target = K.get("targetPpi");
  const list = graphicFrames(doc);
  let n = 0;
  list.forEach(({ g, frame }) => {
    let act;
    try { act = g.actualPpi; } catch (e) { return; }
    if (!act || !act.length) return;
    const pct = (Math.min(act[0], act[1]) / target) * 100;
    if (K.get("onlyDown") && pct >= g.horizontalScale) return;
    g.horizontalScale = pct;
    g.verticalScale = pct;
    if (K.get("frameToContent")) frame.fit(indesign.FitOptions.FRAME_TO_CONTENT);
    else frame.fit(indesign.FitOptions.CENTER_CONTENT);
    n++;
  });
  return "Scaled " + n + " image(s) to " + target + " ppi effective.";
}

function reset100(doc) {
  const list = graphicFrames(doc);
  list.forEach(({ g, frame }) => { g.horizontalScale = 100; g.verticalScale = 100; frame.fit(indesign.FitOptions.CENTER_CONTENT); });
  return "Reset " + list.length + " image(s) to 100%.";
}

K.startPanel(() => ({
  id: "imagefitter",
  title: "Image Fitter",
  subtitle: "Batch fitting & resolution control",
  sections: [
    {
      title: "Scope",
      fields: [{ id: "scope", type: "select", label: "Images", value: "sel", options: [["sel", "Selection"], ["page", "Active page"], ["doc", "Whole document"]] }],
    },
    {
      title: "Fitting",
      fields: [
        { id: "fitMode", type: "select", label: "Fit", value: "FILL_PROPORTIONALLY", options: [
          ["FILL_PROPORTIONALLY", "Fill frame proportionally"], ["PROPORTIONALLY", "Fit content proportionally"],
          ["CONTENT_AWARE_FIT", "Content-aware fit"], ["FRAME_TO_CONTENT", "Fit frame to content"],
          ["CENTER_CONTENT", "Centre content"], ["CONTENT_TO_FRAME", "Fit content to frame (distort)"],
        ] },
        { id: "anchor", type: "select", label: "Reference point", value: "CENTER_ANCHOR", options: ANCHORS },
        { id: "autoFit", type: "checkbox", label: "Auto-Fit (re-fit when the frame is resized)", value: true },
      ],
      actions: [
        { label: "Fit images", cta: true, run: fit },
        { label: "Set Auto-Fit", run: autoFit },
      ],
    },
    {
      title: "Resolution",
      fields: [
        { id: "targetPpi", type: "number", label: "Target effective ppi", value: 300, min: 1 },
        { id: "onlyDown", type: "checkbox", label: "Only shrink (never enlarge)", value: true },
        { id: "frameToContent", type: "checkbox", label: "Resize frame to the image", value: false },
        { id: "out", type: "output" },
      ],
      actions: [
        { label: "Report ppi", readOnly: true, run: ppiReport },
        { label: "Scale to target", run: scaleToPpi },
        { label: "Reset 100%", run: reset100 },
      ],
    },
  ],
}));
