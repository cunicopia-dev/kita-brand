// content/films/_shared/stills.mjs — render a few frames of a film as PNGs, to check
// composition before a full render.
//   node content/films/_shared/stills.mjs <film> <data.json> <outdir> t1 t2 ...
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const [film, dataFile, outDir, ...times] = process.argv.slice(2);
const dir = path.resolve('content/films', film);
const data = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
let html = fs.readFileSync(path.join(dir, 'template.html'), 'utf-8');
for (const [k, v] of Object.entries(data)) html = html.replaceAll(`{{${k}}}`, String(v));
const tmp = path.join(dir, 'queue', '_stills.html');
fs.writeFileSync(tmp, html);
fs.mkdirSync(outDir, { recursive: true });

const gpu = process.env.KITA_BRAND_GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
const browser = await chromium.launch({ args: gpu });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror:', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
await page.goto('file://' + tmp);
await page.waitForTimeout(400);
for (const t of times) {
  const t0 = Date.now();
  await page.evaluate((x) => window.kitaFrame(x), parseFloat(t));
  await page.screenshot({ path: path.join(outDir, `${film}-${t}.png`) });
  console.log(`t=${t} ${Date.now() - t0}ms`);
}
await browser.close();
fs.unlinkSync(tmp);
