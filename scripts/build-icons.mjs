import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

const strokesG8 = JSON.parse(
  fs.readFileSync(path.join(publicDir, 'data/strokes-g8.json'), 'utf8')
);
const sumiPaths = strokesG8['墨'];
if (!Array.isArray(sumiPaths) || sumiPaths.length === 0) {
  throw new Error('Could not find KanjiVG paths for 墨 in public/data/strokes-g8.json');
}

function makeSvg({ size = 512, kanjiScaleRatio = 0.66 }) {
  const targetSpan = size * kanjiScaleRatio;
  const scale = targetSpan / 109;
  const offset = (size - targetSpan) / 2;

  const pathElements = sumiPaths
    .map(
      (d) =>
        `    <path d="${d}" fill="none" stroke="#FAF8F5" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" />`
    )
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="sumi-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#D1433E" />
      <stop offset="100%" stop-color="#B5322D" />
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" fill="url(#sumi-bg)" />
  <g transform="translate(${offset.toFixed(2)}, ${offset.toFixed(2)}) scale(${scale.toFixed(4)})">
${pathElements}
  </g>
</svg>
`;
}

// 1. Write full-bleed vector icon.svg
const mainSvg = makeSvg({ size: 512, kanjiScaleRatio: 0.66 });
fs.writeFileSync(path.join(publicDir, 'icon.svg'), mainSvg, 'utf8');

// 2. Render opaque PNGs via headless Chrome
const chromeCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const browserExe = chromeCandidates.find((p) => fs.existsSync(p));
if (!browserExe) {
  throw new Error('Headless Chrome/Edge not found for PNG icon generation.');
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-icons-'));

function renderPng(outName, pxSize, kanjiScaleRatio) {
  const svg = makeSvg({ size: pxSize, kanjiScaleRatio });
  const htmlPath = path.join(tmpDir, `${outName}.html`);
  const outPath = path.join(publicDir, outName);
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: ${pxSize}px; height: ${pxSize}px; overflow: hidden; background: #C83E3B; }
  svg { display: block; width: ${pxSize}px; height: ${pxSize}px; }
</style>
</head>
<body>${svg}</body>
</html>`;
  fs.writeFileSync(htmlPath, html, 'utf8');
  const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

  execFileSync(
    browserExe,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${pxSize},${pxSize}`,
      `--screenshot=${outPath}`,
      fileUrl,
    ],
    { stdio: 'pipe' }
  );

  // Verify PNG IHDR width/height
  const buf = fs.readFileSync(outPath);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== pxSize || h !== pxSize) {
    throw new Error(`Expected ${outName} to be ${pxSize}x${pxSize}, got ${w}x${h}`);
  }
  console.log(`Generated ${outName}: ${w}x${h} (${buf.length} bytes)`);
}

try {
  renderPng('apple-touch-icon.png', 180, 0.66);
  renderPng('icon-192.png', 192, 0.66);
  renderPng('icon-512.png', 512, 0.66);
  renderPng('icon-maskable-512.png', 512, 0.58);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
