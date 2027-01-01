// Builds the plain, crawlable pages and the search files from index.html.
// Run after changing projects (the P list in index.html) or adding a journal article:
//   node tools/build-seo.mjs
// Writes: work/<id>/, work/, journal/, journal/<slug>/, ar/journal/, ar/journal/<slug>/, plugins/, sitemap.xml, llms.txt
// Article text lives in tools/articles/<en|ar>/<slug>.html; {{root}} stands for the site root.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
// Change this one line if the site moves to its own domain.
const BASE = "https://ibrahimskilany.github.io/ibrahim-kilany-site/";
const NAME = "Ibrahim Said Kilany";
const TODAY = new Date().toISOString().slice(0, 10);

// Journal articles, newest first. Every article exists in English and Arabic.
const ARTICLES = [
  {
    slug: "brand-identity-brief", published: "2027-01-01", modified: "2027-01-01",
    en: {
      title: "How to write a brand identity brief (with a template)",
      summary: "Seven questions that make a brand identity project run on time, with weak and better examples, a fill-in template and questions to ask the designer.",
      desc: "How to write a brand identity brief: seven questions to answer, weak and better examples, a short fill-in template and what to ask your designer.",
      keywords: "brand identity brief, logo design brief template, branding brief, brand designer Egypt",
    },
    ar: {
      title: "كيف تكتب بريف الهوية البصرية (مع نموذج جاهز)",
      summary: "سبعة أسئلة تجعل مشروع الهوية يسير في موعده، مع أمثلة ضعيفة وأخرى أفضل، ونموذج قصير، وأسئلة تطرحها على المصمم.",
      desc: "كيف تكتب بريف الهوية البصرية: سبعة أسئلة، وأمثلة ضعيفة وأخرى أفضل، ونموذج قصير جاهز، وأسئلة تطرحها على المصمم قبل البدء.",
      keywords: "بريف الهوية البصرية, نموذج بريف شعار, تصميم هوية بصرية, مصمم هوية بصرية مصر",
    },
  },
  {
    slug: "packaging-print-ready-checklist", published: "2027-01-01", modified: "2027-01-01",
    en: {
      title: "Packaging artwork checklist: is your file ready to print?",
      summary: "What to check before packaging goes to press: dieline, bleed, ink, images, Arabic and English text, barcodes, finishes and the final PDF.",
      desc: "A packaging print checklist: dieline, bleed, CMYK and spot colours, image resolution, Arabic and English text, barcodes, finishes and the final PDF.",
      keywords: "packaging print checklist, print-ready artwork, dieline, bleed, packaging design Egypt, packaging design Saudi Arabia",
    },
    ar: {
      title: "قائمة مراجعة تصميم العبوات قبل الطباعة",
      summary: "ما الذي تراجعه قبل إرسال العبوة إلى المطبعة: مخطط القص، وهامش القص، والأحبار، والصور، والنص العربي والإنجليزي، والباركود، والتشطيبات، وملف PDF النهائي.",
      desc: "قائمة مراجعة ملفات العبوات قبل الطباعة: مخطط القص وهامش القص وألوان CMYK ودقة الصور والنص العربي والإنجليزي والباركود والتشطيبات وملف PDF.",
      keywords: "تصميم عبوات, تجهيز ملفات الطباعة, مخطط القص, تصميم تغليف السعودية, تصميم تغليف مصر",
    },
  },
  {
    slug: "choose-arabic-typeface-for-brand", published: "2027-01-01", modified: "2027-01-01",
    en: {
      title: "How to choose an Arabic typeface for your brand",
      summary: "Naskh, Kufi or modern sans? How to pick an Arabic typeface by the job it does, test it with real words, pair it with the Latin and avoid licence surprises.",
      desc: "How to choose an Arabic typeface for a brand: Naskh, Kufi or modern sans, real-word tests, pairing with Latin, numerals, licences and typesetting rules.",
      keywords: "Arabic typeface, Arabic font for branding, Naskh vs Kufi, Arabic typography, bilingual typography",
    },
    ar: {
      title: "كيف تختار خطًا عربيًا لعلامتك التجارية",
      summary: "نسخي أم كوفي أم مبسّط؟ كيف تختار الخط العربي بحسب مهمته، وتختبره بكلمات حقيقية، وتوفّق بينه وبين اللاتيني، وتتجنب مفاجآت الرخص.",
      desc: "كيف تختار خطًا عربيًا لعلامتك التجارية: النسخي والكوفي والمبسّط، والاختبار بكلمات حقيقية، والتوفيق مع اللاتيني، والأرقام والرخص وقواعد التنسيق.",
      keywords: "خطوط عربية للعلامات التجارية, اختيار خط عربي, خط نسخ, خط كوفي, تصميم هوية بصرية",
    },
  },
  {
    slug: "bilingual-arabic-english-brand-identity", published: "2026-12-19", modified: "2026-12-19",
    en: {
      title: "How to design a bilingual Arabic–English brand identity",
      summary: "A working method for identities that have to read as one brand in Arabic and in English: pick the lead script, match the proportions that matter, keep each script true to itself, and test both in real use.",
      desc: "A practical method for brand identities that read as one brand in Arabic and English: choose the lead script, match the proportions the eye compares, respect each script, and test in real use.",
      keywords: "bilingual logo, Arabic English brand identity, Arabic typography, logo design Saudi Arabia, logo design Egypt",
    },
    ar: {
      published: "2027-01-01", modified: "2027-01-01",
      title: "كيف تصمّم هوية بصرية ثنائية اللغة بالعربية والإنجليزية",
      summary: "طريقة عملية لهوية تُقرأ كعلامة واحدة بالعربية والإنجليزية: حدّد اللغة القائدة، ووازن النِّسب المهمة، واحترم طبيعة كل كتابة، واختبر النسختين في الواقع.",
      desc: "طريقة عملية لتصميم هوية بصرية ثنائية اللغة: اختيار اللغة القائدة، وموازنة الثقل والارتفاع، واحترام طبيعة كل كتابة، واختبار الشعار في الاستخدام الحقيقي.",
      keywords: "شعار ثنائي اللغة, هوية بصرية عربي إنجليزي, تصميم شعار عربي, تصميم شعار السعودية, تصميم شعار مصر",
    },
  },
];

const T = {
  en: { dir: "ltr", base: "journal/", home: "Home", journal: "Journal", by: "By", role: "brand designer & art director", name: "Ibrahim Said Kilany", pub: "Published", read: n => `${n} min read`,
    more: "More from the journal", idxTitle: "Journal — notes on brand design", idxDesc: "Practical notes on brand identity, bilingual Arabic–English design, typography and packaging, by Ibrahim Said Kilany, brand designer and art director.",
    bio: "is a brand designer and art director based in New Cairo, Egypt, working on brand identity systems for clients in Egypt, Saudi Arabia and the UAE.", cv: "Resume →", start: "Start a project →", date: "en-GB", wpm: 200 },
  ar: { dir: "rtl", base: "ar/journal/", home: "الرئيسية", journal: "المدونة", by: "بقلم", role: "مصمم هويات بصرية ومدير فني", name: "إبراهيم سعيد كيلاني", pub: "نُشر في", read: n => `${n} ${n <= 10 ? "دقائق" : "دقيقة"} قراءة`,
    more: "مقالات أخرى", idxTitle: "المدونة — مقالات عن تصميم الهوية البصرية", idxDesc: "مقالات عملية عن الهوية البصرية والتصميم ثنائي اللغة والخطوط العربية وتصميم العبوات، بقلم إبراهيم سعيد كيلاني، مصمم هويات بصرية ومدير فني.",
    bio: "مصمم هويات بصرية ومدير فني مقيم في القاهرة الجديدة بمصر، يعمل على أنظمة الهوية البصرية لعملاء في مصر والسعودية والإمارات.", cv: "السيرة الذاتية (بالإنجليزية) ←", start: "ابدأ مشروعًا ←", date: "ar-EG-u-nu-latn", wpm: 180 },
};

const src = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const block = src.match(/const P=\[([\s\S]*?)\n\];/);
if (!block) throw new Error("Could not find the project list (const P=[ ... ];) in index.html");
const P = Function(`return [${block[1]}]`)();
P.sort((a, b) => (+b.year || 0) - (+a.year || 0));
P.forEach((p, k) => (p.n = k + 1));

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pad = (n, l = 3) => String(n).padStart(l, "0");
const pg = n => pad(n, 2);
const clip = (s, n = 155) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n - 1)).replace(/[,;:]$/, "") + "…");
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const PERSON = { "@type": "Person", "@id": BASE + "#person", name: NAME, url: BASE };

// The version changes with the file, so browsers never pair a new page with an old saved stylesheet.
const TRACKV = createHash("sha1").update(fs.readFileSync(path.join(ROOT, "track.js"))).digest("hex").slice(0, 8);
const CSSV = createHash("sha1").update(fs.readFileSync(path.join(ROOT, "site.css"))).digest("hex").slice(0, 8);

// The same floating menu as the homepage.
const MENU = [["home", "#home", "Home", "الرئيسية"], ["work", "work/", "Work", "الأعمال"], ["about", "#about", "About", "نبذة"], ["brief", "#brief", "Brief", "البريف"], ["plugins", "#assets", "Assets", "ملفات"], ["contact", "#contact", "Contact", "تواصل"], ["journal", "journal/", "Journal", "المدونة"]];
const dock = (up, lang, cur) => `<nav class="dock" aria-label="${lang === "ar" ? "القائمة" : "Main"}">${MENU.map(([k, href, en, ar], n) =>
  `<a href="${up}${k === "journal" ? T[lang].base : href}"${k === cur ? ' aria-current="page"' : ""}><sup>0${n + 1}</sup>${lang === "ar" ? ar : en}</a>`).join("")}<span class="clock" id="clock">CAI --:-- --</span></nav>
<script>{const c=()=>{try{document.getElementById("clock").textContent="CAI "+new Intl.DateTimeFormat("en-US",{timeZone:"Africa/Cairo",hour:"numeric",minute:"2-digit",hour12:true}).format(new Date())}catch(e){}};c();setInterval(c,15000);const d=document.querySelector(".dock"),a=d.querySelector("[aria-current]");if(a){const r=d.getBoundingClientRect(),o=a.getBoundingClientRect();d.scrollLeft+=o.left+o.width/2-r.left-r.width/2}}</script>`;

function head({ title, desc, url, depth, image = BASE + "img/portfolio-card.jpg", type = "website", extra = "", lang = "en", alts = null, cur = "", meta = "" }) {
  const t = T[lang];
  const alt = alts ? Object.entries({ ...alts, "x-default": alts.en }).map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${u}">\n`).join("") : "";
  const up = "../".repeat(depth);
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${t.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
${alt}<link rel="icon" type="image/png" sizes="48x48" href="${up}icon-square-48.png">
<link rel="icon" type="image/png" sizes="192x192" href="${up}icon-square-192.png">
<link rel="apple-touch-icon" href="${up}icon-square-180.png">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:locale" content="${lang === "ar" ? "ar_EG" : "en_GB"}">
${meta}<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="${up}site.css?v=${CSSV}">
<script defer src="${up}track.js?v=${TRACKV}"></script>
${extra}</head>
<body>
<header class="hd">
  <a class="logo" href="${up}"><bdi lang="en">Ibrahim Kilany</bdi></a>
  ${alts ? `<a class="sw" href="${alts[lang === "ar" ? "en" : "ar"].replace(BASE, up)}" lang="${lang === "ar" ? "en" : "ar"}" hreflang="${lang === "ar" ? "en" : "ar"}">${lang === "ar" ? "English" : "العربية"}</a>` : `<a class="sw" href="${up}">← Back to home</a>`}
</header>
${dock(up, lang, cur)}`;
}
const foot = (depth, lang = "en") => `<footer class="sf"><span>© ${TODAY.slice(0, 4)} ${T[lang].name}</span><a href="${"../".repeat(depth)}#brief">${T[lang].start}</a></footer>
</body>
</html>
`;
// lastmod in the sitemap only moves when a page's own content changes (the footer year does not count).
const old = {};
if (fs.existsSync(path.join(ROOT, "sitemap.xml"))) {
  for (const m of fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8").matchAll(/<loc>(.*?)<\/loc><lastmod>(.*?)<\/lastmod>/g)) old[m[1]] = m[2];
}
const lastmod = {};
const write = (rel, html) => {
  const f = path.join(ROOT, rel);
  const plain = s => s.replace(/© \d{4}/g, "").replace(/site\.css(\?v=\w+)?/g, "").replace(/\n<script defer src="[^"]*track\.js[^>]*><\/script>/g, "");
  const same = fs.existsSync(f) && plain(fs.readFileSync(f, "utf8")) === plain(html);
  const url = BASE + rel.replace(/index\.html$/, "");
  lastmod[url] = (same && old[url]) || TODAY;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
};

// ---- one page per project ----
for (const p of P) {
  const url = `${BASE}work/${p.id}/`;
  const text = p.d ? [["The project", p.d]] : [["The challenge", p.c], ["The solution", p.s], ["The impact", p.i]];
  const desc = clip(`${p.name}: ${p.scope.join(", ").toLowerCase()} by ${NAME}${p.region ? ", " + p.region : ""}${p.year ? ", " + p.year : ""}. ${p.d || p.c}`);
  const nx = P[p.n % P.length];
  const cover = `img/w/c${pg(p.cover)}.jpg`;
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CreativeWork", "@id": url + "#work", name: `${p.name} — ${p.scope[0]}`, url,
        description: p.d || p.c, creator: PERSON, dateCreated: p.year ? String(p.year) : undefined,
        locationCreated: p.region, keywords: p.scope.join(", "), image: BASE + cover,
      },
      {
        "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: BASE },
          { "@type": "ListItem", position: 2, name: "Work", item: BASE + "work/" },
          { "@type": "ListItem", position: 3, name: p.name, item: url },
        ],
      },
    ],
  };
  write(`work/${p.id}/index.html`, `${head({ title: `${p.name} — ${p.scope[0]} | ${NAME}`, desc, url, depth: 2, image: BASE + cover, cur: "work", extra: ld(schema) + "\n" })}
<main>
<p class="crumb"><a href="../../">Home</a> / <a href="../">Work</a> / ${esc(p.name)}</p>
<div class="pj">
  <div class="meta"><h1 class="big">${esc(p.name)}</h1>
    <dl class="mt"><div><dt>Year</dt><dd>${p.year || "—"}</dd></div><div><dt>Region</dt><dd>${esc(p.region || "—")}</dd></div><div><dt>Scope</dt><dd>${p.scope.map(esc).join("<br>")}</dd></div><div><dt>Designer</dt><dd>${NAME}</dd></div></dl>
    <a class="go" href="../../#${p.id}">View in the portfolio →</a></div>
  <figure><img src="../../${cover}" alt="${esc(p.name)} brand identity, cover image" width="1332" height="1080"><figcaption class="cp"><span>Fig. 00 — Cover</span><span>${esc(p.name)}</span></figcaption></figure>
  <div class="txt">${text.map(([h, t], j) => `<h2>(${pg(j + 1)}) ${h}</h2><p>${esc(t)}</p>`).join("")}</div>
</div>
<section class="figs" aria-label="Figures"><div class="row lbl rule"><span>Figures</span><span>${pg(p.figs.length)} figures</span></div>
<div class="fl">${p.figs.map((f, j) => `<figure><img src="../../img/w/${pg(f)}.jpg" alt="${esc(p.name)} brand identity, figure ${j + 1}" width="1920" height="1080" loading="lazy" decoding="async"><figcaption class="cp"><span>Fig. ${pg(j + 1)}</span><span>${esc(p.name)}</span></figcaption></figure>`).join("")}</div></section>
<a class="next" href="../${nx.id}/"><div class="row lbl rule"><span>Next project</span><span>${pad(nx.n)} / ${pad(P.length)}</span></div><h2>${esc(nx.name)} →</h2></a>
</main>
${foot(2)}`);
}

// ---- work index ----
write("work/index.html", `${head({
  title: `Work — brand identity projects | ${NAME}`,
  desc: `Selected brand identity, strategy and packaging projects by ${NAME}, brand designer and art director, for clients in Egypt, Saudi Arabia and the UAE.`,
  url: BASE + "work/", depth: 1, cur: "work",
  extra: ld({ "@context": "https://schema.org", "@type": "CollectionPage", name: "Work", url: BASE + "work/", author: PERSON,
    mainEntity: { "@type": "ItemList", itemListElement: P.map((p, k) => ({ "@type": "ListItem", position: k + 1, url: `${BASE}work/${p.id}/`, name: p.name })) } }) + "\n",
})}
<main>
<p class="crumb"><a href="../">Home</a> / Work</p>
<h1 class="big">Work</h1>
<p style="max-width:640px;margin:0 0 36px">Selected brand identity, strategy and packaging projects for clients in Egypt, Saudi Arabia and the UAE, newest first.</p>
<ul class="list">${P.map(p => `<li><a href="${p.id}/"><span class="n">N°${pad(p.n)}</span><span>${esc(p.name)}</span><span class="s">${esc(p.scope.join(", "))}</span><span class="r">${esc(p.region || "—")}</span><span class="y">${p.year || "—"}</span></a></li>`).join("")}</ul>
</main>
${foot(1)}`);

// ---- journal: index and articles, in both languages ----
const day = (d, t) => new Date(d).toLocaleDateString(t.date, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const card = (a, t, lang, rel, H) => `<li><a href="${rel}${a.slug}/"><span class="lbl"><time datetime="${a[lang].published || a.published}">${day(a[lang].published || a.published, t)}</time></span><${H}>${esc(a[lang].title)}</${H}><p>${esc(a[lang].summary)}</p></a></li>`;
for (const lang of ["en", "ar"]) {
  const t = T[lang];
  const d = t.base.split("/").length - 1;
  const url = BASE + t.base;
  write(`${t.base}index.html`, `${head({
    title: `${t.idxTitle} | ${t.name}`, desc: t.idxDesc, url, depth: d, lang, cur: "journal", alts: { en: BASE + T.en.base, ar: BASE + T.ar.base },
    extra: ld({ "@context": "https://schema.org", "@type": "Blog", name: `${t.name} — ${t.journal}`, url, inLanguage: lang, author: PERSON,
      blogPost: ARTICLES.map(a => ({ "@type": "BlogPosting", headline: a[lang].title, url: `${url}${a.slug}/`, datePublished: a[lang].published || a.published })) }) + "\n",
  })}
<main>
<p class="crumb"><a href="${"../".repeat(d)}">${t.home}</a> / ${t.journal}</p>
<h1 class="big">${t.journal}</h1>
<ul class="cards">${ARTICLES.map(a => card(a, t, lang, "", "h2")).join("")}</ul>
</main>
${foot(d, lang)}`);

  for (const a of ARTICLES) {
    const x = a[lang];
    const published = x.published || a.published, modified = x.modified || a.modified;
    const up = "../".repeat(d + 1);
    const link = `${url}${a.slug}/`;
    const body = fs.readFileSync(path.join(ROOT, "tools/articles", lang, a.slug + ".html"), "utf8").trim().replaceAll("{{root}}", up);
    const mins = Math.max(1, Math.round(body.replace(/<[^>]+>/g, " ").split(/\s+/).length / t.wpm));
    const cites = [...body.matchAll(/<li id="s\d+">.*?href="([^"]+)"/g)].map(m => m[1]);
    const schema = { "@context": "https://schema.org", "@graph": [
      { "@type": "BlogPosting", "@id": link + "#article", headline: x.title, description: x.desc, datePublished: published, dateModified: modified, inLanguage: lang,
        mainEntityOfPage: link, image: BASE + "img/portfolio-card.jpg", author: { ...PERSON, jobTitle: "Brand designer and art director" }, publisher: PERSON, keywords: x.keywords, citation: cites.length ? cites : undefined,
        translationOfWork: lang === "ar" ? { "@id": `${BASE}${T.en.base}${a.slug}/#article` } : undefined },
      { "@type": "BreadcrumbList", itemListElement: [[t.home, BASE], [t.journal, url], [x.title, link]].map(([name, item], k) => ({ "@type": "ListItem", position: k + 1, name, item })) },
    ] };
    write(`${t.base}${a.slug}/index.html`, `${head({
      title: `${x.title} | ${t.name}`, desc: x.desc, url: link, depth: d + 1, type: "article", lang, cur: "journal",
      alts: { en: `${BASE}${T.en.base}${a.slug}/`, ar: `${BASE}${T.ar.base}${a.slug}/` },
      meta: `<meta property="article:published_time" content="${published}">\n<meta property="article:modified_time" content="${modified}">\n<meta name="author" content="${t.name}">\n`,
      extra: ld(schema) + "\n",
    })}
<main>
<article class="art">
<p class="crumb"><a href="${up}">${t.home}</a> / <a href="../">${t.journal}</a></p>
<h1>${esc(x.title)}</h1>
<p class="byline"><span>${t.by} <a href="${up}#about" rel="author">${t.name}</a>${lang === "ar" ? "،" : ","} ${esc(t.role)}</span><span>${t.pub} <time datetime="${published}">${day(published, t)}</time></span><span>${t.read(mins)}</span></p>

${body}

<div class="bio"><p style="margin:0"><strong>${t.name}</strong> ${t.bio} <a href="${up}resume.html">${t.cv}</a></p></div>
<section class="more"><h2>${t.more}</h2><ul class="cards">${ARTICLES.filter(b => b !== a).map(b => card(b, t, lang, "../", "h3")).join("")}</ul></section>
</article>
</main>
${foot(d + 1, lang)}`);
  }
}

// ---- plug-ins page, from the table in indesign-plugins/README.md ----
const plugs = [...fs.readFileSync(path.join(ROOT, "indesign-plugins/README.md"), "utf8").matchAll(/^\| (\d\d) \| \*\*(.+?)\*\* \| (.+?) \| (.+) \|$/gm)].map(([, n, name, cat, text]) => {
  const dir = fs.readdirSync(path.join(ROOT, "indesign-plugins/plugins")).find(x => x.startsWith(n + "-"));
  return { name, cat, text: text.replace(/`/g, ""), file: `assets/plugins/${dir.slice(3)}.ccx`, version: JSON.parse(fs.readFileSync(path.join(ROOT, "indesign-plugins/plugins", dir, "manifest.json"), "utf8")).version };
});
if (!plugs.length || plugs.some(p => !fs.existsSync(path.join(ROOT, p.file)))) throw new Error("Plug-in table and assets/plugins do not match");
write("plugins/index.html", `${head({
  title: `${plugs.length} free InDesign plug-ins for layout, print and colour | ${NAME}`,
  desc: `Download ${plugs.length} free Adobe InDesign plug-ins for macOS and Windows: grids, preflight, bleed, PDF export, type scales, QR codes, contrast and Pantone.`,
  url: BASE + "plugins/", depth: 1, cur: "plugins",
  extra: ld({ "@context": "https://schema.org", "@type": "CollectionPage", name: "Free InDesign plug-ins", url: BASE + "plugins/", author: PERSON,
    mainEntity: { "@type": "ItemList", itemListElement: plugs.map((p, k) => ({ "@type": "ListItem", position: k + 1, item: {
      "@type": "SoftwareApplication", name: p.name, description: p.text, applicationCategory: "DesignApplication", operatingSystem: "macOS, Windows", softwareVersion: p.version,
      softwareRequirements: "Adobe InDesign 2023 (18.5) or later", downloadUrl: BASE + p.file, author: PERSON, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } } })) } }) + "\n",
})}
<main>
<p class="crumb"><a href="../">Home</a> / Plug-ins</p>
<h1 class="big">Free InDesign plug-ins</h1>
<p style="max-width:640px;margin:0 0 18px">${plugs.length} small panels for Adobe InDesign 2023 (18.5) or later, on macOS and Windows. Each one does a single job, from page grids to press-ready PDFs. Free for personal and commercial work.</p>
<p style="margin:0 0 36px"><a class="go" href="../assets/plugins/indesign-plugins-all.zip" download>Download all (ZIP) ↓</a> &nbsp; <a class="go" href="../assets/plugins/InDesign-Plugins-Guide.pdf">Guide (PDF) →</a></p>
<ul class="cards">${plugs.map(p => `<li><span class="lbl">${esc(p.cat)}</span><h2>${esc(p.name)}</h2><p>${esc(p.text)}</p><a class="go" href="../${p.file}" download>Download ${esc(p.name)} ↓</a></li>`).join("")}</ul>
<div class="art" style="margin:48px 0 0"><h2>How to install</h2><ol><li>Download a .ccx file, or the ZIP with all of them.</li><li>Double-click the .ccx file and confirm in the Creative Cloud app. It warns you because the plug-ins do not come from Adobe’s marketplace.</li><li>Restart InDesign and open the panel from the Plugins menu.</li></ol>
<h2>Updating from an older version</h2><p>Version ${plugs[0].version} adds scrolling and a simpler layout to every panel. Download the file again and install it over the old one. If Creative Cloud keeps the old version, uninstall it there first.</p></div>
</main>
${foot(1)}`);

// ---- sitemap.xml ----
const hash = { [BASE]: old[BASE], [BASE + "resume.html"]: old[BASE + "resume.html"] };
const dated = process.argv.includes("--touch-home") ? {} : hash; // pass --touch-home after editing index.html or resume.html
const urls = [BASE, BASE + "resume.html", BASE + "work/", BASE + "plugins/",
  ...["en", "ar"].flatMap(l => [BASE + T[l].base, ...ARTICLES.map(a => `${BASE}${T[l].base}${a.slug}/`)]),
  ...P.map(p => `${BASE}work/${p.id}/`),
].map(u => [u, lastmod[u] || dated[u] || TODAY]);
const pair = u => {
  const en = u.startsWith(BASE + T.ar.base) ? u.replace(T.ar.base, T.en.base) : u;
  if (!en.startsWith(BASE + T.en.base)) return "";
  return [["en", en], ["ar", en.replace(BASE + T.en.base, BASE + T.ar.base)]].map(([l, x]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${x}"/>`).join("");
};
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.map(([u, d]) => `  <url><loc>${u}</loc><lastmod>${d}</lastmod>${pair(u)}</url>`).join("\n")}
</urlset>
`);

// ---- llms.txt ----
write("llms.txt", `# ${NAME}

> ${NAME} is a brand designer and art director based in New Cairo, Egypt. He designs brand identity systems, brand strategy, packaging and bilingual Arabic–English identities for clients in Egypt, Saudi Arabia and the UAE. He studied graphic design (BA, minor in architectural design) at the American University in Cairo.

Currently Senior Brand Designer / Art Director at TGP International. Open to projects and roles. Contact: the brief form at ${BASE}#brief, or LinkedIn https://www.linkedin.com/in/ibrahim-kilany/.

## Main pages

- [Portfolio home](${BASE}): interactive grid of all projects, about and contact
- [Work](${BASE}work/): list of selected projects with a plain page for each case study
- [Resume](${BASE}resume.html): experience, education and skills; PDF at ${BASE}resume.pdf
- [Journal](${BASE}journal/): articles on brand design

## Journal

${["en", "ar"].flatMap(l => ARTICLES.map(a => `- [${a[l].title}](${BASE}${T[l].base}${a.slug}/): ${a[l].summary}`)).join("\n")}

## Case studies

${P.map(p => `- [${p.name}](${BASE}work/${p.id}/): ${p.scope.join(", ")}; ${p.region || ""} ${p.year || ""}`.replace(/; +$/, "")).join("\n")}

## Optional

- [Free InDesign plug-ins](${BASE}plugins/): ${plugs.length} free Adobe InDesign plug-ins for layout, print, type and colour
`);

console.log(`Built ${P.length} project pages, ${ARTICLES.length} articles in 2 languages, ${plugs.length} plug-ins, sitemap with ${urls.length} URLs, llms.txt`);
