import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { renderPdf, pdfDate, stampPdfDates, normalizeMargin } from '../lib/pdf.js';
import { ROOT, REPORT_TEMPLATE, ROSTER_SAMPLE, poppler, pdfInfo, pageText, tmpDir, readJson } from './helpers.js';

// The 60-row roster sample on Letter paper. Pinned: if a template or font
// change moves this, check the output by eye and update the number.
const EXPECTED_PAGES = 4;

let dir;
let rosterPdf;
let sample;

before(async () => {
  dir = tmpDir();
  sample = readJson(ROSTER_SAMPLE);
  rosterPdf = path.join(dir, 'roster.pdf');
  await renderPdf(REPORT_TEMPLATE, ROSTER_SAMPLE, rosterPdf);
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('renders the roster sample to a real PDF', () => {
  const head = fs.readFileSync(rosterPdf).subarray(0, 5).toString();
  assert.equal(head, '%PDF-');
  const info = pdfInfo(rosterPdf);
  assert.equal(info['Page size'], '612 x 792 pts (letter)');
  assert.equal(info.Title, 'License Roster · Harbor Street Barbers');
  assert.equal(info.Tagged, 'yes');
});

test(`sample spans ${EXPECTED_PAGES} pages`, () => {
  assert.equal(sample.rows.length, 60);
  assert.equal(Number(pdfInfo(rosterPdf).Pages), EXPECTED_PAGES);
});

test('table header, running header and page footer repeat on every page', () => {
  for (let p = 1; p <= EXPECTED_PAGES; p++) {
    const text = pageText(rosterPdf, p);
    for (const col of sample.columns) {
      assert.match(text, new RegExp(col.label.toUpperCase().replace('#', '\\#')), `page ${p} is missing column "${col.label}"`);
    }
    assert.match(text, /Harbor Street Barbers\s+License Roster · as of Sep 1, 2026/, `page ${p} running header`);
    assert.match(text, new RegExp(`Page ${p} of ${EXPECTED_PAGES}`), `page ${p} footer`);
  }
});

test('every row lands exactly once and rows never split across pages', () => {
  const pages = Array.from({ length: EXPECTED_PAGES }, (_, i) => pageText(rosterPdf, i + 1));
  for (const row of sample.rows) {
    const [holder, license] = row.cells;
    const hits = pages.filter(t => t.includes(license.value));
    assert.equal(hits.length, 1, `${license.value} should appear on exactly one page`);
    // name, license number and its detail line are all on that same page
    assert.ok(hits[0].includes(holder.value) && hits[0].includes(holder.detail), `${holder.value} split across pages`);
  }
});

test('text is extractable, and status is text + symbol', () => {
  const text = poppler('pdftotext', ['-layout', rosterPdf, '-']);
  assert.match(text, /License Roster/);
  assert.match(text, /Nikolai Bellweather\s+BB-80335\s+Barber/);
  const byStatus = s => sample.rows.filter(r => r.cells.at(-1).status === s).length;
  assert.equal((text.match(/✓ Active/g) || []).length, byStatus('active') + 1);     // +1: summary tile
  assert.equal((text.match(/▲ Expiring/g) || []).length, byStatus('expiring') + 1);
  assert.equal((text.match(/✕ Expired/g) || []).length, byStatus('expired') + 1);
});

test('only the bundled font is embedded (body and running header/footer)', () => {
  const fonts = poppler('pdffonts', [rosterPdf]).split('\n').slice(2).filter(Boolean);
  assert.ok(fonts.length > 0);
  for (const line of fonts) {
    assert.match(line, /\+DejaVuSans(-Bold)?\s/, `unexpected font: ${line}`);
    assert.match(line, /\syes\s+yes\s+yes\s/, `font not embedded+subset+unicode: ${line}`);
  }
});

test('byte-stable across runs and browser launches', async () => {
  const a = path.join(dir, 'a.pdf');
  const b = path.join(dir, 'b.pdf');
  const ra = await renderPdf(REPORT_TEMPLATE, ROSTER_SAMPLE, a);
  await new Promise(r => setTimeout(r, 1100)); // cross a wall-clock second
  const browser = await chromium.launch();
  try {
    const rb = await renderPdf(REPORT_TEMPLATE, ROSTER_SAMPLE, b, { browser });
    assert.equal(ra.sha256, rb.sha256);
    assert.ok(fs.readFileSync(a).equals(fs.readFileSync(b)));
    assert.ok(fs.readFileSync(a).equals(fs.readFileSync(rosterPdf)));
  } finally {
    await browser.close();
  }
});

test('metadata date comes from the data, else the epoch; never the clock', async () => {
  assert.equal(pdfDate('2026-09-01T00:00:00Z'), "D:20260901000000+00'00'");
  const raw = fs.readFileSync(rosterPdf).toString('latin1');
  assert.match(raw, /\/CreationDate \(D:20260901000000\+00'00'\)/);
  assert.match(raw, /\/ModDate \(D:20260901000000\+00'00'\)/);

  const { pdf, ...noDate } = sample;
  const r = await renderPdf(REPORT_TEMPLATE, noDate, null);
  assert.match(r.buffer.toString('latin1'), /\/CreationDate \(D:19700101000000\+00'00'\)/);

  const r2 = await renderPdf(REPORT_TEMPLATE, noDate, null, { date: '2027-01-15' });
  assert.match(r2.buffer.toString('latin1'), /\/ModDate \(D:20270115000000\+00'00'\)/);
  assert.throws(() => stampPdfDates(Buffer.from('%PDF-1.4 nothing'), null), /No \/CreationDate/);
});

test('page size and margin options (A4, landscape)', async () => {
  const a4 = path.join(dir, 'a4.pdf');
  await renderPdf(REPORT_TEMPLATE, ROSTER_SAMPLE, a4, { format: 'A4' });
  assert.match(pdfInfo(a4)['Page size'], /^59[56](\.\d+)? x 84[12](\.\d+)? pts \(A4\)$/);
  const land = path.join(dir, 'land.pdf');
  const r = await renderPdf(REPORT_TEMPLATE, ROSTER_SAMPLE, land, { landscape: true, margin: '0.5in' });
  assert.equal(pdfInfo(land)['Page size'], '792 x 612 pts (letter)');
  assert.equal(r.pages, Number(pdfInfo(land).Pages));
  assert.deepEqual(normalizeMargin('1in,0.5in'), { top: '1in', right: '0.5in', bottom: '1in', left: '0.5in' });
});

test('CLI: render-pdf.js reads data on stdin and prints one JSON line', () => {
  const out = path.join(dir, 'cli.pdf');
  const res = spawnSync(process.execPath, [path.join(ROOT, 'render-pdf.js'), REPORT_TEMPLATE, '-', out],
    { input: fs.readFileSync(ROSTER_SAMPLE), encoding: 'utf-8' });
  assert.equal(res.status, 0, res.stderr);
  const summary = JSON.parse(res.stdout.trim());
  assert.equal(summary.pages, EXPECTED_PAGES);
  assert.equal(summary.path, out);
  assert.ok(fs.readFileSync(out).equals(fs.readFileSync(rosterPdf)), 'CLI output matches the library output');

  const bad = spawnSync(process.execPath, [path.join(ROOT, 'render-pdf.js'), 'nope.html', '{}', out], { encoding: 'utf-8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Template not found/);
});

test('a missing font fails the render instead of silently falling back', async () => {
  const html = `<style>@font-face{font-family:X;src:url('missing.woff2')}</style><p style="font-family:X">hi</p>`;
  await assert.rejects(renderPdf({ html, baseDir: dir }, {}, null), /Font failed to load: X/);
});
