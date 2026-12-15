// content/films/_shared/film.js — small toolkit shared by the film templates.
// Each template calls FILM.run(draw, duration). Under content-engine.js the
// engine steps window.kitaFrame(t) once per frame (deterministic clock); opened
// in a browser with #play the film plays in real time for previewing, and
// #t=12.5 freezes it on one moment.
(function () {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const easeIn = (k) => k * k * k;
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);

  // mulberry32: seeded PRNG, so every render of a frame is identical.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Film grain: luminance noise drawn at half resolution, composited with
  // `overlay` by CSS. Seeded by frame number so it is deterministic.
  let grainImg = null;
  function grain(canvas, t, strength = 1) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    if (!grainImg || grainImg.width !== w) grainImg = ctx.createImageData(w, h);
    const d = grainImg.data, r = rng(Math.floor(t * 30) * 7919 + 13);
    for (let i = 0; i < d.length; i += 4) {
      const v = 128 + (r() + r() + r() - 1.5) * 90 * strength;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    ctx.putImageData(grainImg, 0, 0);
  }

  // Opacity envelope for a title card: fade in, hold, fade out.
  function envelope(t, start, fadeIn, hold, fadeOut) {
    if (t < start) return 0;
    if (t < start + fadeIn) return smooth(start, start + fadeIn, t);
    if (t < start + fadeIn + hold) return 1;
    return 1 - smooth(start + fadeIn + hold, start + fadeIn + hold + fadeOut, t);
  }

  function run(draw, duration) {
    window.kitaFrame = (t) => draw(t);
    const hash = location.hash;
    if (hash.startsWith('#t=')) { draw(parseFloat(hash.slice(3))); return; }
    if (hash === '#play') {
      const t0 = performance.now();
      const loop = () => { const t = ((performance.now() - t0) / 1000) % duration; draw(t); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      return;
    }
    draw(0);
  }

  window.FILM = { clamp, lerp, smooth, easeInOut, easeIn, easeOut, rng, grain, envelope, run };
})();
