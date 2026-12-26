// Where each section spends its time: wheels through the page at 4x CPU throttle with the 3D code blocked and
// reports, per section, frames over 33 ms and the style, layout, paint and script time of an average frame.
// usage: node scripts/sections.mjs <url> [desktop|phone]
import { chromium } from 'playwright';
const [url, kind = 'desktop'] = process.argv.slice(2), phone = kind === 'phone';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
await page.route(/scene-[^/]*\.js/, (r) => r.abort());
await page.goto(url, { waitUntil: 'load' }); await page.waitForTimeout(6000); // photos have arrived
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const ev = [], done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
cdp.on('Tracing.dataCollected', (d) => ev.push(...d.value));
await cdp.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing', transferMode: 'ReportEvents' });
await page.evaluate(() => {
  const secs = [...document.querySelectorAll('main > *, footer')]; let last = 0, was = '';
  const loop = (t) => {
    const mid = innerHeight / 2, s = secs.find((e) => { const r = e.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; });
    const name = s ? s.id || s.className.split(' ').at(-1) : was; was = name;
    performance.mark(`f|${name}|${last ? (t - last).toFixed(1) : 0}`); last = t; window.__raf = requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
if (phone) await page.evaluate(async (h) => { for (let y = 0; y <= h; y += 45) { scrollTo(0, y); await new Promise(requestAnimationFrame); } }, H); // touch scrolling is native
else { await page.mouse.move(1380, 450); for (let i = 0; i < 500; i++) { await page.mouse.wheel(0, 120); if (i % 10 === 9 && (await page.evaluate(() => scrollY)) > H - 5) break; await page.waitForTimeout(40); } }
await cdp.send('Tracing.end'); await done;
const marks = ev.filter((e) => e.name.startsWith('f|')).sort((a, b) => a.ts - b.ts), rows = {}, tid = marks[0].tid;
const kindOf = { UpdateLayoutTree: 'style', Layout: 'layout', PrePaint: 'paint', Paint: 'paint', Layerize: 'paint', FireAnimationFrame: 'script' };
for (const m of marks) { const [, n, dt] = m.name.split('|'), r = (rows[n] ||= { frames: 0, over33: 0, worst: 0, style: 0, layout: 0, paint: 0, script: 0 }); r.frames++; if (+dt > 33.4) r.over33++; r.worst = Math.max(r.worst, Math.round(dt)); }
let i = 0;
for (const e of ev.filter((x) => x.tid === tid && x.ph === 'X' && kindOf[x.name]).sort((a, b) => a.ts - b.ts)) { while (i < marks.length - 1 && marks[i + 1].ts <= e.ts) i++; rows[marks[i].name.split('|')[1]][kindOf[e.name]] += e.dur / 1000; }
for (const r of Object.values(rows)) for (const k of ['style', 'layout', 'paint', 'script']) r[k] = +(r[k] / r.frames).toFixed(1);
console.table(rows); await browser.close();
