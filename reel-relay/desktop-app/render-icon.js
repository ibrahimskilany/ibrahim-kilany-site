// Renders icon.svg to PNGs at the sizes Windows uses.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [svgPath, outDir] = process.argv.slice(2);
  const svg = fs.readFileSync(svgPath, 'utf8');
  const b = await chromium.launch();
  for (const s of [16, 24, 32, 48, 64, 128, 256]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace(/width="256" height="256"/, `width="${s}" height="${s}"`)}</body></html>`);
    await p.screenshot({ path: `${outDir}/${String(s).padStart(3, '0')}.png`, omitBackground: true });
    await p.close();
  }
  await b.close();
})();
