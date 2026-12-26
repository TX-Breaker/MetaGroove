// Recolours the original MetaGroove logo (purple note + play mark on a white
// rounded square) into the V3 palette without redrawing it: every pixel is
// read as a mix of white, the original purple and black, then rebuilt with
// white, the band cobalt and the ink. Antialiased edges keep their mix.
//
// node design/icon/recolor.js <in.png> <out.png>   (needs ffmpeg on PATH)
'use strict';
const { execFileSync } = require('child_process');

const [input, output] = process.argv.slice(2);
const W = [255, 255, 255];
const PURPLE = [107, 64, 146];   // sampled from the original
const BLACK = [0, 0, 0];
const COBALT = [0x21, 0x41, 0xb5]; // --mg-band
const INK = [0x15, 0x16, 0x1a];    // --mg-text

const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', input]).toString().trim();
const [width, height] = probe.split(',').map(Number);
const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', input, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: width * height * 4 + 1024 });

// Least-squares weights (u, v) for p = W + u (P - W) + v (K - W).
const a = PURPLE.map((c, i) => c - W[i]);
const b = BLACK.map((c, i) => c - W[i]);
const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
const aa = dot(a, a), bb = dot(b, b), ab = dot(a, b);
const det = aa * bb - ab * ab;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const out = Buffer.alloc(raw.length);
for (let i = 0; i < raw.length; i += 4) {
  const d = [raw[i] - W[0], raw[i + 1] - W[1], raw[i + 2] - W[2]];
  const da = dot(d, a), db = dot(d, b);
  let u = clamp((da * bb - db * ab) / det, 0, 1);
  let v = clamp((db * aa - da * ab) / det, 0, 1);
  if (u + v > 1) { const s = u + v; u /= s; v /= s; }
  for (let c = 0; c < 3; c++) {
    out[i + c] = Math.round(clamp(W[c] + u * (COBALT[c] - W[c]) + v * (INK[c] - W[c]), 0, 255));
  }
  out[i + 3] = raw[i + 3];
}
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', '-', output], { input: out, maxBuffer: 1024 * 1024 });
console.log(`recoloured ${width}x${height} -> ${output}`);
