#!/usr/bin/env node
/**
 * render-pdf.js — one template + one data file → one PDF.
 * The CLI face of renderPdf() in lib/pdf.js, built for batch jobs.
 *
 * Usage:
 *   node render-pdf.js <template.html> <data.json | - | '{...}'> <out.pdf> [flags]
 *
 *   data       path to a JSON file, "-" for stdin, or inline JSON
 *   --format=Letter|A4|Legal   paper size (default Letter)
 *   --landscape                landscape orientation
 *   --margin=0.75in            one value, "v,h", or "top,right,bottom,left"
 *   --width=816px --height=1056px   explicit page size (overrides --format)
 *   --date=2026-09-01          creation/modification date in the PDF metadata
 *                              (default 1970-01-01T00:00:00Z: no wall clock)
 *   --css-page-size            let the template's @page { size } win
 *   --outline                  PDF bookmarks from headings
 *
 * stdout: one JSON line {"path","pages","bytes","sha256"} for the caller.
 * Logs and warnings go to stderr. Exit 1 on any error.
 *
 * Example (the roster sample):
 *   node render-pdf.js content/documents/report/template.html \
 *     content/documents/report/queue/example.json out/roster.pdf
 */

import fs from 'fs';
import { renderPdf } from './lib/pdf.js';

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (const arg of argv) {
    if (!arg.startsWith('--') || arg === '-') { positional.push(arg); continue; }
    const [key, ...rest] = arg.slice(2).split('=');
    const value = rest.length ? rest.join('=') : true;
    switch (key) {
      case 'format': opts.format = value; break;
      case 'landscape': opts.landscape = true; break;
      case 'margin': opts.margin = value; break;
      case 'width': opts.width = value; break;
      case 'height': opts.height = value; break;
      case 'date': opts.date = value; break;
      case 'css-page-size': opts.preferCSSPageSize = true; break;
      case 'outline': opts.outline = true; break;
      default: throw new Error(`Unknown flag: --${key}`);
    }
  }
  return { positional, opts };
}

function readData(arg) {
  if (arg === '-') return JSON.parse(fs.readFileSync(0, 'utf-8'));
  if (arg.trim().startsWith('{')) return JSON.parse(arg);
  return JSON.parse(fs.readFileSync(arg, 'utf-8'));
}

async function main() {
  const { positional, opts } = parseArgs(process.argv.slice(2));
  if (positional.length !== 3) {
    console.error('Usage: node render-pdf.js <template.html> <data.json | - | \'{...}\'> <out.pdf> [--format=A4] [--landscape] [--margin=..] [--date=..]');
    process.exit(2);
  }
  const [template, dataArg, out] = positional;
  const data = readData(dataArg);
  const result = await renderPdf(template, data, out, {
    ...opts,
    onMissing: name => console.error(`warning: unknown placeholder {{${name}}}`),
  });
  const { buffer, ...summary } = result;
  process.stdout.write(JSON.stringify(summary) + '\n');
}

main().catch(err => {
  console.error(`render-pdf: ${err.message}`);
  process.exit(1);
});
