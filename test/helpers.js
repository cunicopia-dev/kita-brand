import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPORT_TEMPLATE = path.join(ROOT, 'content/documents/report/template.html');
export const ROSTER_SAMPLE = path.join(ROOT, 'content/documents/report/queue/example.json');

/** Poppler CLI (pdftotext/pdfinfo/pdffonts). Fails loudly if it is missing. */
export function poppler(tool, args) {
  try {
    return execFileSync(tool, args, { encoding: 'utf-8' });
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`${tool} not found: install poppler-utils (apt install poppler-utils / brew install poppler)`);
    }
    throw err;
  }
}

export function pdfInfo(file) {
  const info = {};
  for (const line of poppler('pdfinfo', [file]).split('\n')) {
    const m = line.match(/^([^:]+):\s*(.*)$/);
    if (m) info[m[1].trim()] = m[2].trim();
  }
  return info;
}

export function pageText(file, page) {
  return poppler('pdftotext', ['-layout', '-f', String(page), '-l', String(page), file, '-']);
}

export function tmpDir(prefix = 'kita-brand-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}
