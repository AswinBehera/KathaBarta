// Clean screenshots of the current build for the pitch deck.
import { chromium, devices } from "playwright";
const b = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function phone(lang) {
  const ctx = await b.newContext({ ...devices["Pixel 7"], deviceScaleFactor: 2 });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000);
  await p.goto("http://localhost:8080/"); await sleep(1200);
  if (lang === "en") { await p.click("#lang-btn-en"); await sleep(300); }
  await p.click("#demo-drawer-btn"); await sleep(1200); await p.click("#demo-close-btn"); await sleep(600);
  return { ctx, p };
}
{ const { ctx, p } = await phone("or"); await p.screenshot({ path: "out/deck-home-or.png" }); await ctx.close(); }
for (const lang of ["en", "or"]) {
  const { ctx, p } = await phone(lang);
  await p.click("#demo-drawer-btn"); await sleep(800); await p.click("#sample-chip-v1"); await sleep(4600);
  await p.evaluate(() => window.speechSynthesis && speechSynthesis.cancel());
  await p.evaluate(() => scrollTo(0, 0)); await sleep(300);
  await p.screenshot({ path: `out/deck-confirm-${lang}.png` });
  await p.locator("#subpanel-confirm").scrollIntoViewIfNeeded(); await sleep(300);
  await p.screenshot({ path: `out/deck-confirm-${lang}-2.png` });
  await ctx.close();
}
{ const { ctx, p } = await phone("en"); await p.click("#open-map-sheet-btn"); await sleep(1200); await p.screenshot({ path: "out/deck-map-en.png" }); await ctx.close(); }
{ const { ctx, p } = await phone("en"); await p.click("#nav-export"); await sleep(900); await p.screenshot({ path: "out/deck-helper-en.png" }); await ctx.close(); }
{ const { ctx, p } = await phone("en"); await p.click("#nav-ward"); await sleep(800); await p.screenshot({ path: "out/deck-ward-en.png" }); await ctx.close(); }
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000);
  await p.goto("http://localhost:8080/"); await sleep(1200);
  await p.click("#lang-btn-en"); await sleep(300);
  await p.click("#demo-drawer-btn"); await sleep(1200); await p.click("#role-btn-supervisor"); await sleep(300); await p.click("#demo-close-btn"); await sleep(1200);
  await p.screenshot({ path: "out/deck-supervisor-en.png" });
  await ctx.close();
}
await b.close();
console.log("done");
