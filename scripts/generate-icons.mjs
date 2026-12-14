// Renders public/favicon.svg into the PNG icons required by the PWA manifest (uses Playwright/Chromium).
// Usage: NODE_PATH=$(npm root -g) node scripts/generate-icons.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

// Playwright is a dev-machine tool, not a project dependency (CJS require honours NODE_PATH).
const { chromium } = createRequire(import.meta.url)('playwright');

const svg = readFileSync(resolve('public/favicon.svg'), 'utf8');
const targets = [
  { file: 'pwa-192x192.png', size: 192, pad: 0 },
  { file: 'pwa-512x512.png', size: 512, pad: 0 },
  { file: 'apple-touch-icon.png', size: 180, pad: 0 },
  { file: 'maskable-512x512.png', size: 512, pad: 0.12 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const t of targets) {
  const inner = Math.round(t.size * (1 - t.pad * 2));
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<html><body style="margin:0;background:#0E1117;display:flex;align-items:center;justify-content:center;width:${t.size}px;height:${t.size}px">` +
      `<div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`,
  );
  await page.screenshot({ path: resolve('public', t.file), omitBackground: false });
  console.log('wrote', t.file);
}
await browser.close();
