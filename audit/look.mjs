// Quick visual pass of the main screens (demo ward) at phone and desktop size.
import { chromium, devices } from "playwright";
const tag = process.argv[2] || "look";
const b = await chromium.launch();
for (const [name, opts] of [["phone", { ...devices["Pixel 7"] }], ["desktop", { viewport: { width: 1440, height: 900 } }]]) {
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  await p.goto("http://localhost:8080/"); await p.waitForTimeout(1500);
  await p.screenshot({ path: `out/${tag}-${name}-home-live.png` });
  await p.click("#demo-drawer-btn"); await p.waitForTimeout(1300);
  await p.screenshot({ path: `out/${tag}-${name}-drawer.png` });
  await p.click("#demo-close-btn").catch(() => {}); await p.waitForTimeout(500);
  await p.screenshot({ path: `out/${tag}-${name}-home-demo.png` });
  await p.click("#nav-ward"); await p.waitForTimeout(600); await p.screenshot({ path: `out/${tag}-${name}-ward.png` });
  await p.click(".register-row-btn"); await p.waitForTimeout(700); await p.screenshot({ path: `out/${tag}-${name}-household.png`, fullPage: name === "phone" });
  await p.click("#nav-record"); await p.click("#demo-drawer-btn"); await p.waitForTimeout(600);
  await p.click("#role-btn-supervisor"); await p.click("#demo-close-btn").catch(() => {}); await p.waitForTimeout(700);
  await p.screenshot({ path: `out/${tag}-${name}-supervisor.png`, fullPage: true });
  await p.click("#return-to-asha-btn").catch(() => {}); await p.waitForTimeout(400);
  await ctx.setOffline(true); await p.waitForTimeout(1200); await p.screenshot({ path: `out/${tag}-${name}-offline.png` });
  await ctx.close();
}
await b.close();
