// Website brief form -> your email. Runs in your own Google account.
const TO = "i_skilany@aucegypt.edu";

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    const rows = (Array.isArray(d.rows) ? d.rows : []).slice(0, 25)
      .map(r => [String(r[0]).slice(0, 60), String(r[1]).slice(0, 4000)]);
    const get = k => (rows.find(r => r[0] === k) || ["", ""])[1].replace(/[\r\n]+/g, " ").trim();
    const email = get("Email");
    if (!get("Name") || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return reply({ ok: false });
    MailApp.sendEmail({
      to: TO,
      replyTo: email,
      name: "Website brief",
      subject: ("New project brief — " + get("Company / brand")).slice(0, 200),
      body: rows.map(r => r[0].toUpperCase() + "\n" + r[1]).join("\n\n")
    });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false });
  }
}

function doGet() { return reply({ ready: true }); }

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
