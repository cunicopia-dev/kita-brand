// Regression tests for the existing PNG/MP4 paths plus the new PDF paths in
// the content engine and the one-shot generator. The engine runs against a
// temp copy of content/ (KITA_BRAND_CONTENT_DIR), so the shipped example
// queue files are never consumed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, ROSTER_SAMPLE, pdfInfo, tmpDir } from './helpers.js';

let dir;
let contentDir;

before(() => {
  dir = tmpDir();
  contentDir = path.join(dir, 'content');
  for (const type of ['cards/quote-card', 'shorts/announcement', 'documents/report']) {
    fs.cpSync(path.join(ROOT, 'content', type, 'template.html'), path.join(contentDir, type, 'template.html'));
    fs.mkdirSync(path.join(contentDir, type, 'queue'), { recursive: true });
  }
  // the report template loads ../../../shared/fonts relative to itself
  fs.symlinkSync(path.join(ROOT, 'shared'), path.join(dir, 'shared'));
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

function ffmpegPath() {
  const probe = spawnSync('ffmpeg', ['-version']);
  if (probe.status === 0) return null;
  return createRequire(import.meta.url)('ffmpeg-static'); // devDependency fallback
}

function runEngine(type, args = []) {
  const env = { ...process.env, KITA_BRAND_CONTENT_DIR: contentDir };
  const ff = ffmpegPath();
  if (ff) env.PATH = `${path.dirname(ff)}${path.delimiter}${env.PATH}`;
  const res = spawnSync(process.execPath, [path.join(ROOT, 'content-engine.js'), type, ...args],
    { env, encoding: 'utf-8', timeout: 180_000 });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout;
}

function queue(type, name, data) {
  fs.writeFileSync(path.join(contentDir, type, 'queue', `${name}.json`), JSON.stringify(data));
}

test('content engine: static PNG (cards/quote-card) still renders', () => {
  queue('cards/quote-card', 'q1', readExample('cards/quote-card'));
  runEngine('cards/quote-card');
  const png = fs.readFileSync(path.join(contentDir, 'cards/quote-card/rendered/q1.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1080); // IHDR width
  assert.equal(png.readUInt32BE(20), 1350); // IHDR height
  assert.ok(!fs.existsSync(path.join(contentDir, 'cards/quote-card/queue/q1.json')), 'queue file consumed');
});

test('content engine: MP4 (shorts/announcement) still renders', () => {
  queue('shorts/announcement', 'a1', { kicker: 'New', headline: 'PDF output', subhead: 'kita-brand' });
  runEngine('shorts/announcement', ['--fps=5']);
  const mp4 = fs.readFileSync(path.join(contentDir, 'shorts/announcement/rendered/a1.mp4'));
  assert.equal(mp4.subarray(4, 8).toString(), 'ftyp');
  assert.ok(mp4.length > 5_000);
});

test('content engine: PDF (documents/report) renders the roster from the queue', () => {
  queue('documents/report', 'roster', JSON.parse(fs.readFileSync(ROSTER_SAMPLE, 'utf-8')));
  const out = runEngine('documents/report');
  assert.match(out, /PDF: .*roster\.pdf \(4 pages/);
  const pdf = path.join(contentDir, 'documents/report/rendered/roster.pdf');
  assert.equal(Number(pdfInfo(pdf).Pages), 4);
  assert.ok(!fs.existsSync(path.join(contentDir, 'documents/report/queue/roster.json')), 'queue file consumed');
});

test('one-shot: generate.sh and generate.js print the one-pager PDF', () => {
  const out = path.join(ROOT, 'brand/output/documents/one-pager.pdf');
  for (const cmd of [['bash', [path.join(ROOT, 'generate.sh'), 'one-pager']],
                     [process.execPath, [path.join(ROOT, 'generate.js'), 'one-pager']]]) {
    fs.rmSync(out, { force: true });
    const res = spawnSync(cmd[0], cmd[1], { cwd: ROOT, encoding: 'utf-8' });
    assert.equal(res.status, 0, res.stderr);
    const info = pdfInfo(out);
    assert.equal(info.Pages, '1');
    assert.equal(info['Page size'], '612 x 792 pts (letter)');
  }
});

function readExample(type) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'content', type, 'queue/example.json'), 'utf-8'));
}
