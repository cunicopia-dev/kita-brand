#!/usr/bin/env node

/**
 * Brand Assets Generator
 * Generates PNG screenshots from HTML templates with copy injection
 *
 * Usage: node generate.js [template-name]
 *   Run without args to generate all assets
 *   Run with template name to generate specific asset
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { htmlToPdf } from './lib/pdf.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCRIPT_DIR = __dirname;
const TEMPLATES_DIR = path.join(SCRIPT_DIR, 'brand/templates');
const OUTPUT_DIR = path.join(SCRIPT_DIR, 'brand/output');
const COPY_FILE = path.join(SCRIPT_DIR, 'shared/copy/default.json');

/**
 * Template registry — SINGLE SOURCE OF TRUTH is generate.sh.
 * This parses its TEMPLATES=( "category|name|width|height" ) block so the two
 * entry points can never drift. generate.js exists only for the handful of
 * legacy templates that need {{copy}} injection from shared/copy/*.json;
 * everything else should be rendered with ./generate.sh <name>.
 */
function loadTemplates() {
  const shPath = path.join(SCRIPT_DIR, 'generate.sh');
  const sh = fs.readFileSync(shPath, 'utf-8');
  const block = sh.slice(sh.indexOf('TEMPLATES=('), sh.indexOf('\n)', sh.indexOf('TEMPLATES=(')));
  const out = [];
  for (const m of block.matchAll(/"([^"|]+)\|([^"|]+)\|(\d+)\|(\d+)(?:\|(pdf))?"/g)) {
    out.push([m[1], m[2], Number(m[3]), Number(m[4]), m[5] || 'png']);
  }
  if (out.length === 0) throw new Error('No templates parsed from generate.sh');
  return out;
}

const TEMPLATES = loadTemplates();

/**
 * Flatten nested object to dot notation
 * { taglines: { primary: "foo" } } => { "taglines.primary": "foo" }
 */
function flattenObject(obj, prefix = '') {
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    const newKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenObject(value, newKey));
    } else if (Array.isArray(value)) {
      // For arrays, create indexed keys and a joined version
      value.forEach((item, i) => {
        result[`${newKey}.${i}`] = item;
      });
      result[newKey] = value.join(' • ');
    } else {
      result[newKey] = value;
    }
  }
  return result;
}

/**
 * Replace {{placeholder}} tokens with copy values
 */
function injectCopy(html, copy) {
  const flatCopy = flattenObject(copy);

  return html.replace(/\{\{([^}]+)\}\}/g, (match, key) => {
    const trimmedKey = key.trim();
    if (trimmedKey in flatCopy) {
      return flatCopy[trimmedKey];
    }
    console.warn(`  ⚠️  Unknown placeholder: {{${trimmedKey}}}`);
    return match;
  });
}

/**
 * Generate a single asset
 */
async function generateAsset(browser, category, name, width, height, format, copy) {
  const templateFile = path.join(TEMPLATES_DIR, category, `${name}.html`);
  const outputFile = path.join(OUTPUT_DIR, category, `${name}.${format}`);

  if (!fs.existsSync(templateFile)) {
    console.log(`⚠️  Template not found: ${category}/${name}.html`);
    return false;
  }

  console.log(`📸 Generating ${name} (${width}×${height})...`);

  // Read and process template
  let html = fs.readFileSync(templateFile, 'utf-8');
  html = injectCopy(html, copy);

  if (format === 'pdf') {
    // width/height are the page size in CSS px; the template owns its margins.
    const pdf = await htmlToPdf(html, {
      browser, baseDir: path.dirname(templateFile),
      width: `${width}px`, height: `${height}px`, margin: '0',
    });
    fs.writeFileSync(outputFile, pdf);
    console.log(`   ✓ Saved to brand/output/${category}/${name}.pdf`);
    return true;
  }

  // Create page and set content
  const page = await browser.newPage();
  await page.setViewportSize({ width, height });

  // Convert relative paths to absolute for file:// protocol
  const baseUrl = `file://${path.dirname(templateFile)}/`;
  await page.goto(baseUrl);
  await page.setContent(html, { waitUntil: 'networkidle' });

  // Wait for fonts to load
  await page.waitForTimeout(500);

  // Screenshot
  await page.screenshot({ path: outputFile });
  await page.close();

  console.log(`   ✓ Saved to brand/output/${category}/${name}.png`);
  return true;
}

async function main() {
  const targetTemplate = process.argv[2];

  console.log('ℹ️  generate.js reads the registry from generate.sh and adds {{copy}} injection.');
  console.log('   For normal renders prefer:  ./generate.sh <template-name>\n');

  // Load copy
  if (!fs.existsSync(COPY_FILE)) {
    console.error('❌ Copy file not found:', COPY_FILE);
    process.exit(1);
  }
  const copy = JSON.parse(fs.readFileSync(COPY_FILE, 'utf-8'));

  // Ensure output directories exist
  for (const dir of new Set(TEMPLATES.map(([category]) => category))) {
    fs.mkdirSync(path.join(OUTPUT_DIR, dir), { recursive: true });
  }

  // Launch browser
  const browser = await chromium.launch();

  try {
    if (targetTemplate) {
      // Generate specific template
      const template = TEMPLATES.find(([, name]) => name === targetTemplate);
      if (!template) {
        console.error(`❌ Unknown template: ${targetTemplate}`);
        console.log('\nAvailable templates:');
        for (const [category, name] of TEMPLATES) {
          console.log(`  - ${name} (${category})`);
        }
        process.exit(1);
      }
      await generateAsset(browser, ...template, copy);
    } else {
      // Generate all assets
      console.log('🎨 Generating all brand assets...\n');

      for (const template of TEMPLATES) {
        await generateAsset(browser, ...template, copy);
      }

      console.log('\n✅ All assets generated!');
    }
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
