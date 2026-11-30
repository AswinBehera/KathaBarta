// Screenshots of components whose classes were missing from styles.css.
import { chromium, devices } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"] });
const p = await ctx.newPage();
await p.goto("http://localhost:8080/"); await p.waitForTimeout(1000);
await p.click("#demo-drawer-btn"); await p.waitForTimeout(1200);
await p.click("#demo-close-btn").catch(() => {}); await p.waitForTimeout(500);
const tag = process.argv[2] || "after";
await p.click("#nav-ward"); await p.waitForTimeout(700);
await p.screenshot({ path: `out/comp-${tag}-ward.png` });
await p.click("#open-map-sheet-btn").catch(async () => { await p.click("#nav-record"); await p.click("#open-map-sheet-btn"); }); await p.waitForTimeout(900);
await p.locator("#map-sheet").screenshot({ path: `out/comp-${tag}-map-sheet.png` }).catch(e => console.log("map", e.message));
const zone = p.locator("#sheet-spatial-map-wrap [data-zone], #sheet-spatial-map-wrap .map-zone-group").first();
if (await zone.count()) { await zone.click({ force: true }).catch(() => {}); await p.waitForTimeout(700); await p.locator("#map-sheet").screenshot({ path: `out/comp-${tag}-map-zone.png` }).catch(() => {}); }
await p.keyboard.press("Escape"); await p.waitForTimeout(400);
await p.click("#map-sheet-close-btn").catch(() => {});
await p.click("#demo-drawer-btn"); await p.waitForTimeout(700);
await p.click("#role-btn-supervisor"); await p.waitForTimeout(400);
await p.click("#demo-close-btn").catch(() => {}); await p.waitForTimeout(700);
await p.locator("#sup-transitions-section").scrollIntoViewIfNeeded();
await p.locator("#sup-transitions-section").screenshot({ path: `out/comp-${tag}-sup-transitions.png` }).catch(e => console.log("sup", e.message));
await p.screenshot({ path: `out/comp-${tag}-sup-full.png`, fullPage: true });
await b.close();
