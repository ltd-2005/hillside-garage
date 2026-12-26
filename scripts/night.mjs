// Cost of the light/dark section change: crosses each edge of the night stretch several times at 4x CPU
// throttle and reports the second after each crossing. The 3D code is blocked, so only the page itself is timed.
// usage: node scripts/night.mjs <url> [desktop|phone]
import { chromium } from 'playwright';
const [url, kind = 'desktop'] = process.argv.slice(2), phone = kind === 'phone', N = 6;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
await page.route(/scene-[^/]*\.js/, (r) => r.abort());
await page.goto(url, { waitUntil: 'load' }); await wait(5000);
// the scroll positions where the stretch starts (its top at 55% of the screen) and ends (its bottom at 45%)
const edges = await page.evaluate(() => ({
  in: document.querySelector('.resto').getBoundingClientRect().top + scrollY - innerHeight * 0.55,
  out: document.querySelector('.tape-2').getBoundingClientRect().bottom + scrollY - innerHeight * 0.45,
}));
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
for (const [edge, y] of Object.entries(edges)) {
  for (const o of [-60, 60, -60]) { await page.evaluate((v) => scrollTo(0, v), y + o); await wait(1800); } // reveals and photos settle
  const frames = [], cost = { UpdateLayoutTree: 0, Layout: 0, PrePaint: 0, Paint: 0, Layerize: 0 };
  for (let k = 0; k < N; k++) {
    const ev = [], add = (d) => ev.push(...d.value), done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
    cdp.on('Tracing.dataCollected', add);
    await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
    frames.push(...await page.evaluate(async (v) => {
      const out = [], t0 = performance.now(); let last = t0; scrollTo(0, v);
      while (performance.now() - t0 < 1000) { await new Promise(requestAnimationFrame); const n = performance.now(); out.push(n - last); last = n; }
      return out;
    }, y + (k % 2 ? -60 : 60)));
    await cdp.send('Tracing.end'); await done; cdp.off('Tracing.dataCollected', add);
    for (const e of ev) if (e.ph === 'X' && e.name in cost) cost[e.name] += e.dur / 1000 / N;
    await wait(500);
  }
  console.log(JSON.stringify({ kind, edge, fps: Math.round(frames.length / N), over33: +(frames.filter((x) => x > 33).length / N).toFixed(1), worst: Math.round(Math.max(...frames)), styleMs: Math.round(cost.UpdateLayoutTree), layoutMs: Math.round(cost.Layout), paintMs: Math.round(cost.PrePaint + cost.Paint + cost.Layerize) }));
}
await browser.close();
