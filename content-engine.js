#!/usr/bin/env node
/**
 * Content Engine Generator (kita-brand)
 * Renders data-driven content from queue → template → output
 *
 * Usage:
 *   node content-engine.js                        # Process all queued items
 *   node content-engine.js shorts/announcement    # Process specific content type
 *   node content-engine.js --headed               # Debug with visible browser
 *   node content-engine.js --fps=60               # Custom FPS (default: 30)
 *   node content-engine.js --proof                # 720p, 24 fps working cut (-proof.mp4); final renders omit it
 *   node content-engine.js --keep                 # leave the queue item in place after rendering
 *   node content-engine.js --workers=6            # render a stepped-clock video in N parallel slices, then join them
 *
 * Workflow:
 *   1. Register your content type in CONTENT_TYPES below
 *   2. Create content/<type>/template.html and content/<type>/queue/
 *   3. Drop a JSON data file in content/<type>/queue/
 *   4. Run this generator
 *   5. Output appears in content/<type>/rendered/
 *
 * KITA_BRAND_CONTENT_DIR points the engine at another content/ tree (tests,
 * or a product repo that keeps its queues outside this module).
 */

import { chromium } from 'playwright';
import { spawn, execFileSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { renderPdf } from './lib/pdf.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Parse flags
const HEADED = process.argv.includes('--headed');
const FPS_ARG = process.argv.find(a => a.startsWith('--fps='));
// --proof: a fast working cut. Captures at 2/3 scale (1920x1080 -> 1280x720) and 24 fps, and
// exposes window.KITA_PROOF = 2/3 so heavy templates can shrink their GPU canvases to match.
const PROOF = process.argv.includes('--proof');
const KEEP = process.argv.includes('--keep');
const WORKERS_ARG = process.argv.find(a => a.startsWith('--workers='));
let LAUNCH = null;   // browser launch options, reused by parallel workers (one browser each)
const WORKERS = WORKERS_ARG ? Math.max(1, parseInt(WORKERS_ARG.split('=')[1], 10)) : 1;
const PROOF_SCALE = 2 / 3;
const FPS = FPS_ARG ? parseInt(FPS_ARG.split('=')[1], 10) : PROOF ? 24 : 30;
const CRF = 18;
const CONTENT_DIR = path.resolve(process.env.KITA_BRAND_CONTENT_DIR || path.join(__dirname, 'content'));

// ---------------------------------------------------------------------------
// Content type registry — THE per-project config for this engine.
// Each key is a directory under content/ holding:
//   template.html   the HTML template ({{placeholder}} tokens)
//   queue/          drop JSON data files here; each becomes one render
//   rendered/       output lands here; queue file is consumed (deleted)
// duration: 0 → static PNG. duration > 0 → MP4 via frame-by-frame capture.
// format: 'pdf' → paginated PDF via lib/pdf.js; `pdf` holds the default
// render options (format, margin, landscape, date), and a queue file's own
// `pdf` key overrides them per render. width/height/duration don't apply.
// ---------------------------------------------------------------------------
const CONTENT_TYPES = {
  // --- video (1080x1920 vertical) ---
  'shorts/announcement': {
    width: 1080,
    height: 1920,
    duration: 10,
    format: 'mp4'
  },
  // --- films (1920x1080; a queue file's `duration` overrides the default) ---
  'films/attractor': { width: 1920, height: 1080, duration: 24, format: 'mp4' },
  'films/sisyphus':  { width: 1920, height: 1080, duration: 22, format: 'mp4' },
  'films/babel':     { width: 1920, height: 1080, duration: 22, format: 'mp4' },
  'films/crown':     { width: 1920, height: 1080, duration: 20, format: 'mp4' },
  'films/eclipse':   { width: 1920, height: 1080, duration: 20, format: 'mp4' },
  'films/perfectly-lovely-thing': { width: 1920, height: 1080, duration: 276, format: 'mp4' },
  'shorts/teaser': {
    width: 1080,
    height: 1920,
    duration: 15,
    format: 'mp4'
  },
  // --- static cards ---
  'cards/quote-card': {
    width: 1080,
    height: 1350,
    duration: 0, // 0 = static image
    format: 'png'
  },
  'cards/stat-card': {
    width: 1080,
    height: 1350,
    duration: 0, // 0 = static image
    format: 'png'
  },
  'thumbnails/video-thumbnail': {
    width: 1280,
    height: 720,
    duration: 0, // 0 = static image
    format: 'png'
  },
  // --- documents (paginated PDF) ---
  'documents/report': {
    format: 'pdf',
    pdf: { format: 'Letter' }
  }
};

/**
 * Inject data into template HTML using {{placeholder}} syntax
 */
function injectData(html, data) {
  let result = html;
  for (const [key, value] of Object.entries(data)) {
    const placeholder = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
    result = result.replace(placeholder, String(value));
  }
  return result;
}

/**
 * Render a static image (PNG)
 */
async function renderStatic(page, outputPath, width, height) {
  await page.screenshot({ path: outputPath, type: 'png' });
  const size = (fs.statSync(outputPath).size / 1024).toFixed(1);
  console.log(`   ✅ PNG: ${outputPath} (${size} KB)`);
}

/**
 * Render animated video (MP4) using frame-by-frame capture
 */
async function renderVideo(page, outputPath, width, height, duration) {
  const totalFrames = Math.round(FPS * duration);
  const frameInterval = 1000 / FPS;

  const ffmpeg = spawnEncoder(outputPath);

  const startTime = Date.now();

  // Deterministic clock: a template that defines window.kitaFrame(t) is
  // stepped to exactly t = frame / FPS before each capture (it may return a
  // promise), so heavy frames never stutter or drift. Templates without it
  // play in real time, as before.
  const stepped = await page.evaluate(() => typeof window.kitaFrame === 'function');
  if (stepped) console.log('   ⏱️  Stepped clock (window.kitaFrame)');

  for (let frame = 0; frame < totalFrames; frame++) {
    const frameStart = Date.now();
    if (stepped) await page.evaluate(t => window.kitaFrame(t), frame / FPS);
    const screenshot = await page.screenshot({ type: 'png' });
    ffmpeg.stdin.write(screenshot);

    if (frame % Math.ceil(totalFrames / 10) === 0) {
      const pct = Math.round((frame / totalFrames) * 100);
      process.stdout.write(`\r   Capturing... ${pct}%`);
    }

    const elapsed = Date.now() - frameStart;
    const waitTime = stepped ? 0 : Math.max(0, frameInterval - elapsed);
    if (waitTime > 0) await page.waitForTimeout(waitTime);
  }

  process.stdout.write(`\r   Capturing... 100%\n`);
  ffmpeg.stdin.end();

  await new Promise((resolve, reject) => {
    ffmpeg.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg error: ${code}`)));
    ffmpeg.on('error', reject);
  });

  const size = (fs.statSync(outputPath).size / 1024).toFixed(1);
  const captureTime = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`   ✅ MP4: ${outputPath} (${size} KB, ${captureTime}s)`);
}

function spawnEncoder(outputPath) {
  return spawn('ffmpeg', [
    '-y',
    '-f', 'image2pipe',
    '-framerate', String(FPS),
    '-i', '-',
    '-c:v', 'libx264',
    '-preset', 'slow',
    '-crf', String(CRF),
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outputPath
  ], { stdio: ['pipe', 'ignore', 'ignore'] });
}

const encoderDone = (ff) => new Promise((resolve, reject) => {
  ff.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg error: ${code}`)));
  ff.on('error', reject);
});

/**
 * Parallel render for stepped-clock templates: every frame is a pure function
 * of t, so the film is cut into WORKERS contiguous slices, each rendered by its
 * own page into its own segment, and the segments are joined without
 * re-encoding. Returns false if the template has no stepped clock.
 */
async function renderVideoParallel(newPage, url, outputPath, duration) {
  const totalFrames = Math.round(FPS * duration);
  const per = Math.ceil(totalFrames / WORKERS);
  const startTime = Date.now();
  let done = 0, lastPct = -1;
  const tick = () => { const pct = Math.floor((++done / totalFrames) * 100); if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; process.stdout.write(`\r   Capturing... ${pct}%`); } };
  const segs = [];
  const work = Array.from({ length: WORKERS }, async (_, k) => {
    const a = k * per, b = Math.min(totalFrames, a + per);
    if (a >= b) return;
    const seg = `${outputPath}.part${String(k).padStart(2, '0')}.mp4`;
    segs[k] = seg;
    const { page, close } = await newPage();
    await page.goto(url);
    await page.waitForTimeout(500);
    if (!(await page.evaluate(() => typeof window.kitaFrame === 'function'))) { await close(); throw new Error('NOT_STEPPED'); }
    const ff = spawnEncoder(seg);
    const finished = encoderDone(ff);
    for (let f = a; f < b; f++) {
      await page.evaluate(t => window.kitaFrame(t), f / FPS);
      const shot = await page.screenshot(PROOF ? { type: 'jpeg', quality: 92 } : { type: 'png' });
      if (!ff.stdin.write(shot)) await new Promise(r => ff.stdin.once('drain', r));
      tick();
    }
    ff.stdin.end();
    await finished;
    await close();
  });
  try { await Promise.all(work); }
  catch (err) { for (const s of segs) if (s && fs.existsSync(s)) fs.unlinkSync(s); if (err.message === 'NOT_STEPPED') return false; throw err; }
  process.stdout.write(`\r   Capturing... 100%\n`);
  const list = `${outputPath}.parts.txt`;
  fs.writeFileSync(list, segs.filter(Boolean).map(s => `file '${s.replace(/'/g, "'\\''")}'`).join('\n'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', outputPath]);
  for (const s of segs) if (s) fs.unlinkSync(s);
  fs.unlinkSync(list);
  const size = (fs.statSync(outputPath).size / 1024).toFixed(1);
  console.log(`   ✅ MP4: ${outputPath} (${size} KB, ${((Date.now() - startTime) / 1000).toFixed(1)}s, ${WORKERS} workers)`);
  return true;
}

/**
 * Mux a music bed under a rendered video (optional `audio` key in queue JSON).
 * Track lives in content/audio/. Bed is trimmed to video length with a 1.5s
 * fade-out. Video stream is copied, not re-encoded.
 */
async function muxAudio(videoPath, audioFile, duration) {
  const audioPath = path.resolve(CONTENT_DIR, 'audio', audioFile);
  if (!fs.existsSync(audioPath)) {
    console.warn(`   ⚠️  Audio not found, skipping bed: ${audioPath}`);
    return;
  }
  const tmpPath = videoPath.replace(/\.mp4$/, '.tmp.mp4');
  const fadeStart = Math.max(0, duration - 1.5);
  await new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-y',
      '-i', videoPath,
      '-i', audioPath,
      '-filter_complex', `[1:a]atrim=0:${duration},afade=t=out:st=${fadeStart}:d=1.5,volume=0.7[bed]`,
      '-map', '0:v', '-map', '[bed]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
      '-shortest', '-movflags', '+faststart',
      tmpPath
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    ff.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg mux error: ${code}`)));
    ff.on('error', reject);
  });
  fs.renameSync(tmpPath, videoPath);
  console.log(`   🎵 Audio bed muxed: ${audioFile}`);
}

/**
 * Voiceover pipeline.
 *
 * prepareVoiceover: synthesizes every `voN` line BEFORE the video renders,
 * measures each clip, and computes an audio-driven scene schedule so scenes
 * hold exactly as long as their narration needs (no run-ins). Injects:
 *   t_total  — computed video duration (overrides the config duration)
 *   t_starts — comma list of scene start times (story1..N, outro)
 * and rewrites voN_start to the scheduled values.
 *
 * Backends via `vo_engine`: "say" (default, macOS) or "kokoro" — runs
 * `content/scripts/tts-kokoro.sh <text> <out.wav> <voice>` so the model
 * setup lives outside this engine; falls back to `say` with a warning if
 * the script is missing or fails. Production voice choice is the operator's call.
 */
const VO_GAP_IN = 0.5;   // scene visible before its line starts
const VO_GAP_OUT = 0.8;  // breath after the line before the next scene
const VO_MIN_SCENE = 3.4;
const VO_OUTRO = 2.2;

function synthLine(text, outBase, data) {
  const engine = data.vo_engine || 'say';
  if (engine === 'kokoro') {
    const script = path.resolve(CONTENT_DIR, 'scripts', 'tts-kokoro.sh');
    const wav = outBase + '.wav';
    if (fs.existsSync(script)) {
      try {
        execFileSync(script, [text, wav, data.vo_voice || '']);
        if (fs.existsSync(wav)) return wav;
      } catch (e) {
        console.warn(`   ⚠️  kokoro backend failed (${e.message.split('\n')[0]}), falling back to say`);
      }
    } else {
      console.warn('   ⚠️  vo_engine=kokoro but content/scripts/tts-kokoro.sh not found — falling back to say');
    }
  }
  const aiff = outBase + '.aiff';
  try {
    execFileSync('say', ['-v', data.vo_voice || 'Samantha', '-o', aiff, text]);
  } catch {
    execFileSync('say', ['-o', aiff, text]);
  }
  return aiff;
}

function probeDuration(file) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file
  ]).toString().trim();
  return parseFloat(out) || 0;
}

function prepareVoiceover(data) {
  if (!data.vo1) return null;
  const tmpDir = fs.mkdtempSync(path.resolve(__dirname, '.vo-'));
  const segs = [];
  for (let i = 1; data[`vo${i}`]; i++) {
    const file = synthLine(String(data[`vo${i}`]), path.join(tmpDir, `vo${i}`), data);
    segs.push({ file, dur: probeDuration(file) });
  }
  // schedule: vo1 belongs to the bumper, vo2..voN to story scenes
  const starts = [];
  let cursor = 0;
  segs[0].start = 0.6;
  cursor = Math.max(2.6, 0.6 + segs[0].dur + VO_GAP_OUT); // bumper end
  for (let i = 1; i < segs.length; i++) {
    starts.push(cursor);                       // story scene start
    segs[i].start = cursor + VO_GAP_IN;
    const sceneLen = Math.max(VO_MIN_SCENE, VO_GAP_IN + segs[i].dur + VO_GAP_OUT);
    cursor += sceneLen;
  }
  starts.push(cursor);                         // outro start
  const total = Math.ceil((cursor + VO_OUTRO) * 10) / 10;
  data.t_total = total;
  data.t_starts = starts.map(s => s.toFixed(2)).join(',');
  segs.forEach((s, i) => { data[`vo${i + 1}_start`] = s.start; });
  console.log(`   ⏱️  VO-driven schedule: total ${total}s · scene starts [${data.t_starts}]`);
  return { tmpDir, segs };
}

/**
 * Full audio mix: optional bed + pre-synthesized VO segments.
 * With VO present the bed ducks to 0.35.
 */
async function mixAudio(videoPath, data, duration, vo) {
  if (!vo || vo.segs.length === 0) {
    if (data.audio) await muxAudio(videoPath, data.audio, duration);
    return;
  }
  const inputs = ['-i', videoPath];
  const chains = [];
  const mixIns = [];
  let inIdx = 1;

  if (data.audio) {
    const bedPath = path.resolve(CONTENT_DIR, 'audio', data.audio);
    if (fs.existsSync(bedPath)) {
      // loop the bed so it always outlasts the (VO-driven) video length
      inputs.push('-stream_loop', '-1', '-i', bedPath);
      const fadeStart = Math.max(0, duration - 1.5);
      chains.push(`[${inIdx}:a]atrim=0:${duration},afade=t=out:st=${fadeStart}:d=1.5,volume=0.35[bed]`);
      mixIns.push('[bed]');
      inIdx++;
    }
  }

  vo.segs.forEach((seg, i) => {
    inputs.push('-i', seg.file);
    const ms = Math.round(seg.start * 1000);
    chains.push(`[${inIdx}:a]aresample=44100,adelay=${ms}|${ms},volume=1.0[vo${i}]`);
    mixIns.push(`[vo${i}]`);
    inIdx++;
  });

  const tmpPath = videoPath.replace(/\.mp4$/, '.tmp.mp4');
  const filter = chains.join(';') +
    `;${mixIns.join('')}amix=inputs=${mixIns.length}:normalize=0,atrim=0:${duration}[out]`;
  await new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-y', ...inputs,
      '-filter_complex', filter,
      '-map', '0:v', '-map', '[out]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      tmpPath
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    ff.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg vo-mix error: ${code}`)));
    ff.on('error', reject);
  });
  fs.renameSync(tmpPath, videoPath);
  fs.rmSync(vo.tmpDir, { recursive: true, force: true });
  console.log(`   🎙️  Mixed ${vo.segs.length} VO segment(s)${data.audio ? ' + bed' : ''}`);
}

/**
 * Process a single queued item
 */
async function processItem(browser, contentType, config, queueFile) {
  const { width, height, duration, format } = config;
  const contentDir = path.resolve(CONTENT_DIR, contentType);
  const templatePath = path.resolve(contentDir, 'template.html');
  const queuePath = path.resolve(contentDir, 'queue', queueFile);
  const baseName = path.basename(queueFile, '.json');
  const outputExt = format === 'mp4' || format === 'pdf' ? format : 'png';
  const outputPath = path.resolve(contentDir, 'rendered', `${baseName}${PROOF ? '-proof' : ''}.${outputExt}`);

  // Load template and data
  if (!fs.existsSync(templatePath)) {
    console.error(`   ❌ Template not found: ${templatePath}`);
    return false;
  }

  const templateHtml = fs.readFileSync(templatePath, 'utf-8');
  const data = JSON.parse(fs.readFileSync(queuePath, 'utf-8'));

  if (format === 'pdf') return processDocument(browser, contentType, config, templatePath, queuePath, data, outputPath);

  // Synthesize VO first so measured line lengths drive the scene schedule
  // (injects t_total / t_starts / voN_start before template injection)
  const vo = duration > 0 ? prepareVoiceover(data) : null;
  const effDuration = duration > 0 ? (data.t_total || data.duration || duration) : duration;

  // Inject data into template
  const renderedHtml = injectData(templateHtml, data);

  // Create a temp HTML file for rendering
  const tempHtmlPath = path.resolve(contentDir, 'queue', `_temp_${baseName}.html`);
  fs.writeFileSync(tempHtmlPath, renderedHtml);

  console.log(`\n📄 Processing: ${contentType}/${queueFile}`);
  console.log(`   Data: ${JSON.stringify(data).slice(0, 60)}...`);

  try {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: PROOF ? PROOF_SCALE : 1 });
    const page = await context.newPage();
    if (PROOF) await page.addInitScript((s) => { window.KITA_PROOF = s; }, PROOF_SCALE);

    await page.goto(`file://${tempHtmlPath}`);
    await page.waitForTimeout(500); // Wait for fonts

    // Ensure rendered directory exists
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    if (duration === 0) {
      await renderStatic(page, outputPath, width, height);
    } else if (WORKERS > 1 && await page.evaluate(() => typeof window.kitaFrame === 'function')) {
      // one browser per worker: a shared browser process serializes every screenshot
      const newPage = async () => {
        const b = await chromium.launch(LAUNCH);
        const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: PROOF ? PROOF_SCALE : 1 });
        const pg = await ctx.newPage();
        if (PROOF) await pg.addInitScript((s) => { window.KITA_PROOF = s; }, PROOF_SCALE);
        return { page: pg, close: () => b.close() };
      };
      await renderVideoParallel(newPage, `file://${tempHtmlPath}`, outputPath, effDuration);
      if (data.audio || data.vo1) await mixAudio(outputPath, data, effDuration, vo);
    } else {
      await renderVideo(page, outputPath, width, height, effDuration);
      if (data.audio || data.vo1) await mixAudio(outputPath, data, effDuration, vo);
    }

    await context.close();

    // Clean up temp file and move queue item
    fs.unlinkSync(tempHtmlPath);
    if (!KEEP) fs.unlinkSync(queuePath);

    return true;
  } catch (err) {
    console.error(`   ❌ Error: ${err.message}`);
    // Clean up temp file on error
    if (fs.existsSync(tempHtmlPath)) fs.unlinkSync(tempHtmlPath);
    return false;
  }
}

/**
 * Render one queued document to PDF. The template is rendered in place (no
 * temp file), so relative font and image URLs resolve from its directory.
 */
async function processDocument(browser, contentType, config, templatePath, queuePath, data, outputPath) {
  console.log(`\n📄 Processing: ${contentType}/${path.basename(queuePath)}`);
  try {
    const result = await renderPdf(templatePath, data, outputPath, {
      ...config.pdf, ...data.pdf, browser,
    });
    const size = (result.bytes / 1024).toFixed(1);
    console.log(`   ✅ PDF: ${outputPath} (${result.pages} pages, ${size} KB)`);
    fs.unlinkSync(queuePath);
    return true;
  } catch (err) {
    console.error(`   ❌ Error: ${err.message}`);
    return false;
  }
}

/**
 * Scan and process queued items for a content type
 */
async function processContentType(browser, contentType, config) {
  const queueDir = path.resolve(CONTENT_DIR, contentType, 'queue');

  if (!fs.existsSync(queueDir)) {
    return 0;
  }

  const queueFiles = fs.readdirSync(queueDir)
    .filter(f => f.endsWith('.json') && !f.startsWith('_'));

  if (queueFiles.length === 0) {
    return 0;
  }

  console.log(`\n📂 ${contentType}: ${queueFiles.length} item(s) queued`);

  let processed = 0;
  for (const file of queueFiles) {
    const success = await processItem(browser, contentType, config, file);
    if (success) processed++;
  }

  return processed;
}

async function main() {
  const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const targetType = args[0];

  console.log('🎬 Content Engine Generator');
  console.log('===========================');
  if (HEADED) console.log('Mode: HEADED (visible browser)');
  console.log(`FPS: ${FPS}, CRF: ${CRF}`);

  // KITA_BRAND_GPU=1 asks Chromium for the hardware GPU (Metal via ANGLE on
  // macOS) instead of software GL, for shader-heavy video templates.
  const gpuArgs = process.env.KITA_BRAND_GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
  LAUNCH = { headless: !HEADED, args: gpuArgs };
  const browser = await chromium.launch(LAUNCH);

  let totalProcessed = 0;

  if (targetType) {
    // Process specific content type
    const config = CONTENT_TYPES[targetType];
    if (!config) {
      console.error(`Unknown content type: ${targetType}`);
      console.log('Available types:', Object.keys(CONTENT_TYPES).join(', '));
      process.exit(1);
    }
    totalProcessed = await processContentType(browser, targetType, config);
  } else {
    // Process all content types
    for (const [type, config] of Object.entries(CONTENT_TYPES)) {
      totalProcessed += await processContentType(browser, type, config);
    }
  }

  await browser.close();

  if (totalProcessed === 0) {
    console.log('\n📭 No items in queue');
  } else {
    console.log(`\n✨ Processed ${totalProcessed} item(s)`);
  }
}

main().catch(console.error);
