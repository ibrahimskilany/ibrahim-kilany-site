// Builds the plain, crawlable pages and the search files from index.html.
// Run after changing projects (the P list in index.html) or adding a journal article:
//   node tools/build-seo.mjs
// Writes: work/<id>/index.html, work/index.html, journal/index.html, sitemap.xml, llms.txt
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
// Change this one line if the site moves to its own domain.
const BASE = "https://ibrahimskilany.github.io/ibrahim-kilany-site/";
const NAME = "Ibrahim Said Kilany";
const TODAY = new Date().toISOString().slice(0, 10);

// Journal articles, newest first. Each article is a hand-written page at journal/<slug>/index.html.
const ARTICLES = [
  {
    slug: "bilingual-arabic-english-brand-identity",
    title: "How to design a bilingual Arabic–English brand identity",
    summary: "A working method for identities that have to read as one brand in Arabic and in English: pick the lead script, match the proportions that matter, keep each script true to itself, and test both in real use.",
    published: "2026-12-19",
    modified: "2026-12-19",
  },
];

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

function head({ title, desc, url, depth, image = BASE + "img/og.jpg", type = "website", extra = "" }) {
  const up = "../".repeat(depth);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<link rel="icon" type="image/png" sizes="32x32" href="${up}favicon-32.png?v=2" media="(prefers-color-scheme: light)">
<link rel="icon" type="image/png" sizes="32x32" href="${up}favicon-32-dark.png?v=2" media="(prefers-color-scheme: dark)">
<link rel="apple-touch-icon" href="${up}apple-touch-icon.png?v=2">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="${up}site.css">
${extra}</head>
<body>
<header class="hd">
  <a class="logo" href="${up}">Ibrahim Kilany</a>
  <a class="em" href="${up}" aria-label="Home"><img src="${up}img/emblem.png" alt="" width="95" height="108"></a>
  <nav aria-label="Main"><a href="${up}work/">Work</a><a href="${up}journal/">Journal</a><a href="${up}#about">About</a><a href="${up}#contact">Contact</a></nav>
</header>`;
}
const foot = depth => `<footer class="sf"><span>© ${TODAY.slice(0, 4)} ${NAME}</span><a href="${"../".repeat(depth)}#brief">Start a project →</a></footer>
</body>
</html>
`;
const write = (rel, html) => {
  const f = path.join(ROOT, rel);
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
  write(`work/${p.id}/index.html`, `${head({ title: `${p.name} — ${p.scope[0]} | ${NAME}`, desc, url, depth: 2, image: BASE + cover, extra: ld(schema) + "\n" })}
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
  url: BASE + "work/", depth: 1,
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

// ---- journal index ----
write("journal/index.html", `${head({
  title: `Journal — notes on brand design | ${NAME}`,
  desc: `Practical notes on brand identity, bilingual Arabic–English design, typography and print, by ${NAME}, brand designer and art director.`,
  url: BASE + "journal/", depth: 1,
  extra: ld({ "@context": "https://schema.org", "@type": "Blog", name: `${NAME} — Journal`, url: BASE + "journal/", author: PERSON,
    blogPost: ARTICLES.map(a => ({ "@type": "BlogPosting", headline: a.title, url: `${BASE}journal/${a.slug}/`, datePublished: a.published })) }) + "\n",
})}
<main>
<p class="crumb"><a href="../">Home</a> / Journal</p>
<h1 class="big">Journal</h1>
<ul class="cards">${ARTICLES.map(a => `<li><a href="${a.slug}/"><span class="lbl"><time datetime="${a.published}">${new Date(a.published).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</time></span><h2>${esc(a.title)}</h2><p>${esc(a.summary)}</p></a></li>`).join("")}</ul>
</main>
${foot(1)}`);

// ---- sitemap.xml ----
const urls = [
  [BASE, TODAY], [BASE + "resume.html", TODAY], [BASE + "work/", TODAY], [BASE + "journal/", ARTICLES[0]?.modified || TODAY],
  ...ARTICLES.map(a => [`${BASE}journal/${a.slug}/`, a.modified]),
  ...P.map(p => [`${BASE}work/${p.id}/`, TODAY]),
];
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d]) => `  <url><loc>${u}</loc><lastmod>${d}</lastmod></url>`).join("\n")}
</urlset>
`);

// ---- llms.txt ----
write("llms.txt", `# ${NAME}

> ${NAME} is a brand designer and art director based in New Cairo, Egypt, working on brand identity systems, brand strategy, packaging and editorial design for clients in Egypt, Saudi Arabia and the UAE. BA in Graphic Design (minor in Architectural Design) from the American University in Cairo.

Currently Senior Brand Designer / Art Director at TGP International. Open to projects and roles. Contact: the brief form at ${BASE}#brief, or LinkedIn https://www.linkedin.com/in/ibrahim-kilany/.

## Main pages

- [Portfolio home](${BASE}): interactive grid of all projects, about and contact
- [Work](${BASE}work/): list of selected projects with a plain page for each case study
- [Resume](${BASE}resume.html): experience, education and skills; PDF at ${BASE}resume.pdf
- [Journal](${BASE}journal/): articles on brand design

## Journal

${ARTICLES.map(a => `- [${a.title}](${BASE}journal/${a.slug}/): ${a.summary}`).join("\n")}

## Case studies

${P.map(p => `- [${p.name}](${BASE}work/${p.id}/): ${p.scope.join(", ")}; ${p.region || ""} ${p.year || ""}`.replace(/; +$/, "")).join("\n")}

## Optional

- [Free InDesign plug-ins](${BASE}#assets): 23 free Adobe InDesign plug-ins for layout, print, type and colour
`);

console.log(`Built ${P.length} project pages, ${ARTICLES.length} article(s), sitemap with ${urls.length} URLs, llms.txt`);
