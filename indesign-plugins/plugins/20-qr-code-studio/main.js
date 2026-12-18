/* QR Code Studio — native vector QR codes for links, contacts, Wi-Fi and batches. */
const K = require("./lib.js");

function swatchNames() {
  try { return K.toArray(K.app.activeDocument.swatches).map((s) => s.name).filter((n) => ["None", "Paper", "Registration"].indexOf(n) < 0); } catch (e) { return ["Black"]; }
}

function esc(s) { return String(s || "").replace(/([\\;,:"])/g, "\\$1"); }

function payload() {
  const t = K.get("type");
  const d = String(K.get("data") || "").trim();
  switch (t) {
    case "url":
      if (!d) throw new Error("Enter a URL.");
      return { url: /^[a-z]+:\/\//i.test(d) ? d : "https://" + d };
    case "text": if (!d) throw new Error("Enter some text."); return { text: d };
    case "email": {
      if (!d) throw new Error("Enter an email address.");
      const q = [];
      if (K.get("subject")) q.push("subject=" + encodeURIComponent(K.get("subject")));
      if (K.get("body")) q.push("body=" + encodeURIComponent(K.get("body")));
      return { text: "mailto:" + d + (q.length ? "?" + q.join("&") : "") };
    }
    case "phone": if (!d) throw new Error("Enter a phone number."); return { text: "tel:" + d.replace(/[^\d+]/g, "") };
    case "sms": if (!d) throw new Error("Enter a phone number."); return { text: "SMSTO:" + d.replace(/[^\d+]/g, "") + ":" + (K.get("body") || "") };
    case "wifi": {
      if (!d) throw new Error("Enter the network name (SSID) in the data field.");
      const enc = K.get("wifiEnc");
      return { text: "WIFI:T:" + enc + ";S:" + esc(d) + ";" + (enc === "nopass" ? "" : "P:" + esc(K.get("wifiPass")) + ";") + ";" };
    }
    case "vcard": {
      const first = K.get("first"), last = K.get("last");
      if (!first && !last) throw new Error("Enter at least a name for the contact card.");
      const lines = ["BEGIN:VCARD", "VERSION:3.0", "N:" + last + ";" + first + ";;;", "FN:" + (first + " " + last).trim()];
      if (K.get("org")) lines.push("ORG:" + K.get("org"));
      if (K.get("job")) lines.push("TITLE:" + K.get("job"));
      if (K.get("tel")) lines.push("TEL;TYPE=CELL:" + K.get("tel"));
      if (K.get("mail")) lines.push("EMAIL:" + K.get("mail"));
      if (d) lines.push("URL:" + d);
      lines.push("END:VCARD");
      return { text: lines.join("\n") };
    }
    default: throw new Error("Unknown type.");
  }
}

function applyQr(frame, p, color) {
  if (p.url) {
    try { frame.createHyperlinkQRCode(p.url, color); return; } catch (e) { /* fall back */ }
    frame.createPlainTextQRCode(p.url, color);
    return;
  }
  frame.createPlainTextQRCode(p.text, color);
}

function targetFrame(doc, size) {
  const place = K.get("place");
  const sel = K.selectedItems();
  if (place === "sel") {
    if (!sel.length) throw new Error("Select a frame for the QR code.");
    return sel[0];
  }
  const page = K.activePage();
  const box = place === "corner" ? K.marginBox(page) : page.bounds;
  let top, left;
  if (place === "corner") { top = box[2] - size; left = box[3] - size; }
  else { top = (box[0] + box[2]) / 2 - size / 2; left = (box[1] + box[3]) / 2 - size / 2; }
  return K.makeRect(page, [top, left, top + size, left + size]);
}

function make(doc) {
  const size = K.len("size");
  const color = K.swatch(doc, K.get("color")) || K.swatch(doc, "Black");
  const p = payload();
  const frame = targetFrame(doc, size);
  applyQr(frame, p, color);
  return "QR code created" + (p.url ? " → " + p.url : "") + ". Test it with a phone before printing.";
}

function batch(doc) {
  const lines = String(K.get("batch") || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) throw new Error("Add one URL or text per line.");
  const size = K.len("size");
  const cols = Math.max(1, K.int("batchCols"));
  const gap = K.len("batchGap");
  const label = K.get("batchLabel");
  const color = K.swatch(doc, K.get("color")) || K.swatch(doc, "Black");
  let page = K.activePage();
  let box = K.marginBox(page);
  const labelH = label ? 12 : 0;
  let row = 0, col = 0, made = 0;
  lines.forEach((line) => {
    let top = box[0] + row * (size + labelH + gap);
    if (top + size + labelH > box[2]) {
      page = doc.pages.add();
      box = K.marginBox(page);
      row = 0;
      top = box[0];
    }
    const left = box[1] + col * (size + gap);
    const fr = K.makeRect(page, [top, left, top + size, left + size]);
    const isUrl = /^(https?:\/\/|www\.)/i.test(line);
    applyQr(fr, isUrl ? { url: /^www\./i.test(line) ? "https://" + line : line } : { text: line }, color);
    if (label) {
      const tf = K.makeText(page, [top + size + 2, left, top + size + labelH, left + size], line.replace(/^https?:\/\//, ""));
      try { tf.texts.item(0).pointSize = 6; tf.texts.item(0).justification = K.indesign.Justification.CENTER_ALIGN; } catch (e) { /* ok */ }
    }
    made++;
    col++;
    if (col >= cols) { col = 0; row++; }
  });
  return "Created " + made + " QR code(s).";
}

K.startPanel(() => ({
  id: "qrstudio",
  title: "QR Code Studio",
  subtitle: "Vector QR codes for print",
  sections: [
    {
      title: "Content",
      fields: [
        { id: "type", type: "select", label: "Type", value: "url", options: [["url", "Website link"], ["text", "Plain text"], ["email", "Email"], ["phone", "Phone call"], ["sms", "SMS"], ["wifi", "Wi-Fi network"], ["vcard", "Contact card (vCard)"]] },
        { id: "data", type: "text", label: "URL / text / address / number / SSID", placeholder: "https://example.com" },
        { type: "row", fields: [
          { id: "subject", type: "text", label: "Email subject" },
          { id: "body", type: "text", label: "Message" },
        ] },
        { type: "row", fields: [
          { id: "wifiEnc", type: "select", label: "Wi-Fi security", value: "WPA", options: [["WPA", "WPA/WPA2/WPA3"], ["WEP", "WEP"], ["nopass", "Open"]] },
          { id: "wifiPass", type: "text", label: "Wi-Fi password", persist: false },
        ] },
        { type: "row", fields: [
          { id: "first", type: "text", label: "First name" },
          { id: "last", type: "text", label: "Last name" },
        ] },
        { type: "row", fields: [
          { id: "org", type: "text", label: "Company" },
          { id: "job", type: "text", label: "Job title" },
        ] },
        { type: "row", fields: [
          { id: "tel", type: "text", label: "Mobile" },
          { id: "mail", type: "text", label: "Email" },
        ] },
      ],
    },
    {
      title: "Output",
      fields: [
        { type: "row", fields: [
          { id: "size", type: "number", label: "Size", unit: true, value: 25 },
          { id: "color", type: "select", label: "Colour", value: "Black", options: swatchNames },
        ] },
        { id: "place", type: "select", label: "Place", value: "center", options: [["center", "New frame, page centre"], ["corner", "New frame, bottom-right margin"], ["sel", "Into selected frame"]] },
        { type: "note", text: "Keep codes at least 20 mm wide with a quiet zone of white around them." },
      ],
      actions: [{ label: "Create QR code", cta: true, run: make }],
    },
    {
      title: "Batch",
      fields: [
        { id: "batch", type: "textarea", label: "One URL or text per line", rows: 5 },
        { type: "row", fields: [
          { id: "batchCols", type: "number", label: "Per row", value: 4, min: 1 },
          { id: "batchGap", type: "number", label: "Gap", unit: true, value: 6 },
        ] },
        { id: "batchLabel", type: "checkbox", label: "Label under each code", value: true },
      ],
      actions: [{ label: "Create batch", run: batch }],
    },
  ],
}));
