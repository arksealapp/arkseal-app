// Draws public/og.png (1200x630), the picture shown when someone shares a link: the real home page without its controls.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const server = await createServer({ root: at('..'), logLevel: 'error', server: { port: 15175, strictPort: true, host: '127.0.0.1' } });
await server.listen();
const exe = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:15175'); await page.locator('.globe.on').waitFor();
  await page.addStyleTag({ content: `.top nav, .top .end, .menu, .hero .actions, .bar-slot, .globe-btn { display: none !important; }
    .top .wrap { display: flex; justify-content: center; } .brand { font-size: 34px; } .brand img { width: 40px; height: 40px; }
    .hero h1 { font-size: 84px; } .hero p { font-size: 25px; max-width: 32em; }` });
  await page.evaluate(() => { dispatchEvent(new Event('resize')); return document.fonts.ready; }); await page.waitForTimeout(1500);
  await page.screenshot({ path: at('../public/og.png') });
} finally { await browser.close(); await server.close(); }
