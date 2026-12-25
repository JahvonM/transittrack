// The McSween Driver store app's icon, from the McSween bus logo
// (public/brand/icon-1024.png): the logo on navy, with a small steering wheel
// so drivers can tell it from the passenger and kiosk apps.
//
//   node tools/store-app/make-icon.mjs            writes every size
//   node tools/store-app/make-icon.mjs --preview  only /tmp/store/icon-preview.png
//
// Writes the iOS icon (driver-app/ios), the Android store flavor's launcher
// icons (android/app/src/store/res/mipmap-*), and the 512 px Play listing icon
// (/tmp/store/play-icon-512.png).

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const NAVY = { r: 11, g: 31, b: 46 };
const SKY = '#9fd2f0';
const preview = process.argv.includes('--preview');

// The logo with its white surround made clear: white pixels joined to the
// edge go, the white inside the bus stays.
async function logoCutOut() {
  const { data, info } = await sharp(path.join(ROOT, 'public/brand/icon-1024.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const light = (i) => Math.min(data[i], data[i + 1], data[i + 2]);
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop();
    if (seen[p]) continue;
    const i = p * 4;
    if (light(i) < 225) continue;
    seen[p] = 1;
    data[i + 3] = 0;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  // Soften the cut: light pixels next to a cleared one fade out.
  for (let p = 0; p < w * h; p++) {
    if (seen[p]) continue;
    const x = p % w, y = (p / w) | 0;
    const near = (x > 0 && seen[p - 1]) || (x < w - 1 && seen[p + 1]) || (y > 0 && seen[p - w]) || (y < h - 1 && seen[p + w]);
    if (near) { const i = p * 4; data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (255 - light(i)) / 60))); }
  }
  // Cropped to the logo itself, then square again.
  const trimmed = await sharp(await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer()).trim({ threshold: 1 }).png().toBuffer();
  const m = await sharp(trimmed).metadata();
  const side = Math.max(m.width, m.height);
  return sharp(trimmed).extend({ top: Math.floor((side - m.height) / 2), bottom: Math.ceil((side - m.height) / 2), left: Math.floor((side - m.width) / 2), right: Math.ceil((side - m.width) / 2), background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
}

// A steering wheel in a round badge.
const wheel = (size) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <circle cx="50" cy="50" r="48" fill="${SKY}"/>
  <circle cx="50" cy="50" r="31" fill="none" stroke="rgb(${NAVY.r},${NAVY.g},${NAVY.b})" stroke-width="9"/>
  <circle cx="50" cy="50" r="8" fill="rgb(${NAVY.r},${NAVY.g},${NAVY.b})"/>
  <path d="M22 46 H78 M50 50 V80" stroke="rgb(${NAVY.r},${NAVY.g},${NAVY.b})" stroke-width="9" stroke-linecap="round"/>
</svg>`);

// The full square icon: navy, the logo, the badge. `scale` is the logo's share
// of the side; `inset` keeps everything inside a mask's safe area.
async function icon(size, { logo, background = true, scale = 0.8, badge = 0.24 } = {}) {
  const logoSide = Math.round(size * scale);
  const logoPng = await sharp(logo).resize(logoSide, logoSide).png().toBuffer();
  const badgeSide = Math.round(size * badge);
  const at = Math.round((size - logoSide) / 2);
  const badgeAt = Math.round(at + logoSide - badgeSide * 0.9);
  const base = sharp({ create: { width: size, height: size, channels: 4, background: background ? { ...NAVY, alpha: 1 } : { r: 0, g: 0, b: 0, alpha: 0 } } });
  return base.composite([
    { input: logoPng, left: at, top: at },
    { input: await sharp(wheel(badgeSide)).png().toBuffer(), left: badgeAt, top: badgeAt },
  ]).png().toBuffer();
}

const round = async (png, size) => sharp(png).composite([{ input: Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
const write = async (file, png, { flatten = false } = {}) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await (flatten ? sharp(png).flatten({ background: NAVY }).removeAlpha() : sharp(png)).png().toFile(file);
  console.log('wrote', path.relative(ROOT, file));
};

const logo = await logoCutOut();
fs.mkdirSync('/tmp/store', { recursive: true });
if (preview) {
  await write('/tmp/store/icon-preview.png', await icon(1024, { logo }), { flatten: true });
} else {
  // iOS: one 1024 px icon, no transparency.
  await write(path.join(ROOT, 'driver-app/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'), await icon(1024, { logo }), { flatten: true });
  // Google Play listing.
  await write('/tmp/store/play-icon-512.png', await icon(512, { logo }), { flatten: true });
  // Android launcher icons for the store flavor (they replace main's for it).
  const res = path.join(ROOT, 'android/app/src/store/res');
  const DENSITY = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(DENSITY)) {
    const legacy = Math.round(48 * k), adaptive = Math.round(108 * k);
    const square = await icon(legacy, { logo });
    await write(`${res}/mipmap-${d}/ic_launcher.png`, square, { flatten: true });
    await write(`${res}/mipmap-${d}/ic_launcher_round.png`, await round(await icon(legacy, { logo, scale: 0.8 }), legacy));
    // Adaptive: the launcher crops to the middle 72 of 108, so the logo sits small.
    await write(`${res}/mipmap-${d}/ic_launcher_foreground.png`, await icon(adaptive, { logo, background: false, scale: 0.46, badge: 0.15 }));
    await write(`${res}/mipmap-${d}/ic_launcher_background.png`, await sharp({ create: { width: adaptive, height: adaptive, channels: 3, background: NAVY } }).png().toBuffer());
  }
}
