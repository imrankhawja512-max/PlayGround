#!/usr/bin/env bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"
: "${CAPTURE_URL:?Set CAPTURE_URL to the exact preview URL.}"
: "${CAPTURE_DIR:?Set CAPTURE_DIR to the evidence output directory.}"

run() { /usr/bin/time -p "$@"; }
run mkdir -p "$CAPTURE_DIR"
run node - "$CAPTURE_URL" "$CAPTURE_DIR" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = path.join(process.env.HOME, '.local/share/omgithub-playwright');
const requireRuntime = createRequire(path.join(runtime, 'package.json'));
let chromium, config;
try {
  ({ chromium } = requireRuntime('playwright'));
  config = JSON.parse(fs.readFileSync(path.join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json'), 'utf8'));
} catch (error) {
  console.error(`Browser setup unavailable: ${error.message}`);
  process.exit(75);
}
const url = process.argv[2];
const output = process.argv[3];
const transient = error => Object.assign(error, { exitCode: 75 });
let browser;
(async () => {
  try {
    if (process.platform === 'linux') {
      try { process.env.DISPLAY ||= ':' + fs.readFileSync(path.join(runtime, 'display'), 'utf8').trim(); }
      catch (error) { throw transient(new Error(`Browser display unavailable: ${error.message}`)); }
    }
    browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(error => { throw transient(error); });
    const origin = new URL(url).origin;
    for (const [name, width, height, mobile] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true]]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile }).catch(error => { throw transient(error); });
      page.setDefaultTimeout(20000);
      const pageErrors = [];
      const badResponses = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      page.on('response', response => {
        try { if (response.status() >= 400 && new URL(response.url()).origin === origin) badResponses.push(`${response.status()} ${response.url()}`); } catch {}
      });
      let response;
      try { response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
      catch (error) { await page.close().catch(() => {}); throw transient(error); }
      if (!response || !response.ok()) {
        const status = response?.status();
        await page.close().catch(() => {});
        const error = new Error(`Preview navigation returned HTTP ${status ?? 'no response'}`);
        error.exitCode = !status || [408, 429, 500, 502, 503, 504].includes(status) ? 75 : 1;
        throw error;
      }
      try {
        await page.locator('#game-shell').waitFor({ state: 'visible' });
        await page.locator('#road').waitFor({ state: 'visible' });
        await page.locator('#start-race').waitFor({ state: 'visible' });
        await page.waitForFunction(() => {
          const c = document.querySelector('#road');
          return c && c.width > 100 && c.height > 100 && document.fonts.status === 'loaded';
        });
        await page.locator('#start-race').click();
        await page.waitForTimeout(1200);
        const rendered = await page.evaluate(() => {
          const c = document.querySelector('#road');
          if (!c || !c.width || !c.height) return false;
          const x = c.getContext('2d');
          let colors = new Set();
          for (let y = 0; y < c.height; y += Math.max(1, Math.floor(c.height / 12))) {
            for (let xx = 0; xx < c.width; xx += Math.max(1, Math.floor(c.width / 12))) {
              const p = x.getImageData(xx, y, 1, 1).data;
              colors.add(`${p[0]},${p[1]},${p[2]}`);
            }
          }
          return colors.size > 8 && document.querySelector('.brand')?.textContent.includes('NEON');
        });
        if (!rendered) throw new Error(`${name} view did not render the game canvas.`);
        if (pageErrors.length) throw new Error(`${name} view JavaScript error: ${pageErrors.join('; ')}`);
        if (badResponses.length) throw new Error(`${name} view received failed app resources: ${badResponses.join('; ')}`);
        await page.screenshot({ path: path.join(output, `final-${name}.png`), timeout: 30000 }).catch(error => {
          if (error.name === 'TimeoutError' || !browser.isConnected()) throw transient(error);
          throw error;
        });
        console.log(`Captured ${name} view: ${width}x${height}`);
      } finally {
        await page.close().catch(() => {});
      }
    }
  } catch (error) {
    console.error(error);
    process.exitCode = error.exitCode || 1;
  } finally {
    await browser?.close().catch(error => { console.error(error); process.exitCode ||= 75; });
  }
})();
NODE
