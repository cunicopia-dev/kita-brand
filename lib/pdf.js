/**
 * PDF output for kita-brand.
 *
 * The same HTML-template-in-a-headless-browser pipeline as the PNG and MP4
 * renderers, printed with Playwright's page.pdf() instead of screenshotted.
 *
 *   import { renderPdf } from 'kita-brand';            // or './lib/pdf.js'
 *   const r = await renderPdf('content/documents/report/template.html',
 *                             data, 'out/roster.pdf');
 *   // r = { path, pages, bytes, sha256 }
 *
 * Deterministic: Chromium stamps the wall clock into /CreationDate and
 * /ModDate and nothing else varies, so those two are rewritten in place to
 * `date` (default 1970-01-01T00:00:00Z). Same template + same data + same
 * options + same Chromium build = same bytes.
 *
 * Header and footer: put <template id="pdf-header"> and/or
 * <template id="pdf-footer"> in the document. Their contents go through the
 * same {{placeholder}} pass as the body and become Chromium's running
 * header/footer; <span class="pageNumber"> and <span class="totalPages">
 * fill in per page. The document's @font-face fonts are inlined into them,
 * so the running header uses the same embedded font as the body.
 */

import { chromium } from 'playwright';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { renderTemplate } from './template.js';

export { renderTemplate, escapeHtml } from './template.js';

export const DEFAULT_PDF_OPTIONS = Object.freeze({
  format: 'Letter',           // Letter | Legal | A4 | A3 | Tabloid ... (Playwright paper names)
  width: undefined,           // explicit size ('816px', '8.5in') overrides format
  height: undefined,
  landscape: false,
  margin: { top: '0.85in', right: '0.6in', bottom: '0.8in', left: '0.6in' },
  printBackground: true,
  preferCSSPageSize: false,   // true: the template's @page { size } wins over format
  tagged: true,               // accessible, tagged PDF
  outline: false,             // PDF bookmarks from headings
  date: null,                 // creation/modification date written to metadata
  scale: 1,
});

const EPOCH = new Date(Date.UTC(1970, 0, 1));

/** Format a date the way Chromium/Skia writes it: D:YYYYMMDDHHmmSS+00'00' (UTC). */
export function pdfDate(input) {
  const d = input == null || input === '' ? EPOCH : input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid PDF date: ${input}`);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `D:${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}+00'00'`;
}

/**
 * Rewrite /CreationDate and /ModDate in a Chromium PDF to a fixed date.
 * Same-length in-place replacement, so the xref byte offsets stay valid.
 */
export function stampPdfDates(buf, date) {
  const stamp = pdfDate(date);
  const src = buf.toString('latin1');
  let hits = 0;
  const out = src.replace(/\/(CreationDate|ModDate) \((D:[^)]*)\)/g, (whole, key, value) => {
    if (value.length !== stamp.length) {
      throw new Error(`Unexpected PDF date format "${value}": cannot stamp in place`);
    }
    hits++;
    return `/${key} (${stamp})`;
  });
  if (hits === 0) throw new Error('No /CreationDate or /ModDate found in PDF output');
  return Buffer.from(out, 'latin1');
}

/**
 * Make a tagged Chromium PDF's structure-element IDs deterministic.
 * Chromium names them after internal DOM node ids, e.g. `/ID (node00000082)`, and those
 * numbers change from run to run. Renumber them in document order, then re-sort the
 * IDTree leaf so it stays a valid sorted name tree. Every replacement has the same
 * byte length, so the xref offsets stay valid. A multi-leaf IDTree is left alone: still
 * a valid PDF, just not byte-stable.
 */
export function stablePdfIds(buf) {
  const src = buf.toString('latin1');
  const order = new Map();
  for (const m of src.matchAll(/\(node(\d{8})\)/g)) {
    if (!order.has(m[1])) order.set(m[1], String(order.size + 1).padStart(8, '0'));
  }
  if (order.size === 0) return buf;
  const leaves = src.match(/\/Names \[(?:\(node\d{8}\) \d+ 0 R ?)+\]/g) || [];
  if (leaves.length > 1) return buf;
  let out = src.replace(/\(node(\d{8})\)/g, (_, id) => `(node${order.get(id)})`);
  if (leaves.length === 1) {
    out = out.replace(/\/Limits \[\(node\d{8}\) \(node\d{8}\)\]\n\/Names \[((?:\(node\d{8}\) \d+ 0 R ?)+)\]/, (whole, body) => {
      const pairs = [...body.matchAll(/\(node(\d{8})\) (\d+ 0 R)/g)].map(m => [m[1], m[2]]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const names = pairs.map(([k, r]) => `(node${k}) ${r}`).join(' ');
      const next = `/Limits [(node${pairs[0][0]}) (node${pairs[pairs.length - 1][0]})]\n/Names [${names}]`;
      if (next.length !== whole.length) throw new Error('IDTree rewrite changed length');
      return next;
    });
  }
  return Buffer.from(out, 'latin1');
}

/** Page count of a Chromium-produced PDF (uncompressed page tree). */
export function countPages(buf) {
  return (buf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
}

function mergeOptions(...layers) {
  const out = { ...DEFAULT_PDF_OPTIONS };
  for (const layer of layers) {
    if (!layer) continue;
    for (const [k, v] of Object.entries(layer)) {
      if (v === undefined) continue;
      out[k] = k === 'margin' ? normalizeMargin(v) : v;
    }
  }
  return out;
}

/** '0.5in' → all sides; '1in,0.5in' → vertical,horizontal; 4 values → top,right,bottom,left. */
export function normalizeMargin(margin) {
  if (margin && typeof margin === 'object') return { ...margin };
  const parts = String(margin).split(/[,\s]+/).filter(Boolean);
  const [t, r = t, b = t, l = r] = parts;
  return { top: t, right: r, bottom: b, left: l };
}

function resolveTemplate(template) {
  if (template && typeof template === 'object') {
    const baseDir = template.baseDir ? path.resolve(template.baseDir) : process.cwd();
    return { html: template.html, baseDir };
  }
  const file = path.resolve(template);
  if (!fs.existsSync(file)) throw new Error(`Template not found: ${file}`);
  return { html: fs.readFileSync(file, 'utf-8'), baseDir: path.dirname(file) };
}

function resolveData(data) {
  if (typeof data === 'string') return JSON.parse(fs.readFileSync(path.resolve(data), 'utf-8'));
  return data ?? {};
}

/** Inline the page's file:// @font-face rules as data: URIs for the header/footer. */
function inlineFontFaces(rules) {
  const out = [];
  for (const rule of rules) {
    const css = rule.replace(/url\((['"]?)(file:[^'")]+)\1\)/g, (whole, q, url) => {
      const file = fileURLToPath(url);
      if (!fs.existsSync(file)) return whole;
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }[ext] || 'application/octet-stream';
      return `url(data:${mime};base64,${fs.readFileSync(file).toString('base64')})`;
    });
    out.push(css);
  }
  return out.join('\n');
}

/**
 * Print already-rendered HTML to PDF bytes.
 * options: DEFAULT_PDF_OPTIONS fields plus
 *   baseDir  directory relative URLs (fonts, images, CSS) resolve against
 *   browser  a launched Playwright browser to reuse (else one is launched)
 */
export async function htmlToPdf(html, options = {}) {
  const { browser: shared, baseDir = process.cwd(), ...rest } = options;
  const opts = mergeOptions(rest);
  const browser = shared || await chromium.launch();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // Navigate to the template's directory first so relative URLs in the
    // injected HTML resolve there (same pattern as generate.js).
    await page.goto(pathToFileURL(baseDir + path.sep).href);
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);

    const doc = await page.evaluate(() => {
      const failed = [...document.fonts].filter(f => f.status === 'error').map(f => f.family);
      const part = id => {
        const el = document.getElementById(id);
        if (!el) return null;
        if (!el.content) return el.innerHTML;
        const holder = document.createElement('div');
        holder.appendChild(el.content.cloneNode(true));
        return holder.innerHTML;
      };
      const fontRules = [];
      for (const sheet of document.styleSheets) {
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }
        const base = sheet.href || document.baseURI;
        for (const r of rules) {
          if (!(r instanceof CSSFontFaceRule)) continue;
          fontRules.push(r.cssText.replace(/url\((['"]?)([^'")]+)\1\)/g,
            (whole, q, u) => `url("${new URL(u, base).href}")`));
        }
      }
      return { failed, header: part('pdf-header'), footer: part('pdf-footer'), fontRules };
    });
    if (doc.failed.length) throw new Error(`Font failed to load: ${[...new Set(doc.failed)].join(', ')}`);

    const hasRunning = doc.header !== null || doc.footer !== null;
    const fontCss = hasRunning ? inlineFontFaces(doc.fontRules) : '';
    if (hasRunning && fontCss) {
      // Chromium draws the header/footer without waiting for web fonts. Load
      // the identical data: URI faces in the page first so they are decoded
      // and cached when the running header is painted.
      await page.addStyleTag({ content: fontCss });
      await page.evaluate(async () => {
        await Promise.all([...document.fonts].map(f => f.load().catch(() => null)));
        await document.fonts.ready;
      });
    }
    const wrap = part => (part === null ? '<span></span>' : `<style>${fontCss}</style>${part}`);

    const pdfArgs = {
      format: opts.width || opts.height ? undefined : opts.format,
      width: opts.width,
      height: opts.height,
      landscape: opts.landscape,
      margin: opts.margin,
      printBackground: opts.printBackground,
      preferCSSPageSize: opts.preferCSSPageSize,
      tagged: opts.tagged,
      outline: opts.outline,
      scale: opts.scale,
      displayHeaderFooter: hasRunning,
      headerTemplate: hasRunning ? wrap(doc.header) : undefined,
      footerTemplate: hasRunning ? wrap(doc.footer) : undefined,
    };
    const raw = await page.pdf(pdfArgs);
    return stablePdfIds(stampPdfDates(raw, opts.date));
  } finally {
    await context.close();
    if (!shared) await browser.close();
  }
}

/**
 * renderPdf(template, data, out, options) — the library call.
 *
 *   template  path to an .html template, or { html, baseDir }
 *   data      object, or path to a JSON file. A top-level `pdf` key holds
 *             render options (format, margin, date, ...) that travel with
 *             the data; explicit `options` override it.
 *   out       output .pdf path (parent dirs are created); null = don't write
 *   options   DEFAULT_PDF_OPTIONS fields, plus `browser` to reuse one
 *
 * Returns { path, pages, bytes, sha256, buffer }.
 */
export async function renderPdf(template, data, out, options = {}) {
  const { html: src, baseDir } = resolveTemplate(template);
  const values = resolveData(data);
  const { browser, onMissing, ...explicit } = options;
  const opts = mergeOptions(values.pdf, explicit);
  const html = renderTemplate(src, values, { onMissing });
  const buffer = await htmlToPdf(html, { ...opts, baseDir, browser });
  if (out) {
    // Write-then-rename so a reader (an email attacher, a batch retry) never
    // sees a half-written PDF.
    const dest = path.resolve(out);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, buffer);
    fs.renameSync(tmp, dest);
  }
  return {
    path: out ? path.resolve(out) : null,
    pages: countPages(buffer),
    bytes: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    buffer,
  };
}
