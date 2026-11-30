// In-app verification of the demo dataset: triage chips, scripted samples,
// duplicate-name disambiguation, supervisor KPIs/workers/portal list, export.
import { chromium, devices } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"], acceptDownloads: true });
const p = await ctx.newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
const dialogs = []; p.on("dialog", (d) => { dialogs.push(d.message().slice(0, 120)); d.dismiss().catch(() => {}); });
p.setDefaultTimeout(8000);
const out = {};
const click = async (s, w = 450) => { const l = p.locator(s).first(); if (await l.count() && await l.isVisible().catch(() => false)) { await l.click({ timeout: 2500 }).catch(() => {}); await p.waitForTimeout(w); return true; } return false; };
await p.goto("http://localhost:8080/"); await p.waitForTimeout(1000);
await click("#lang-btn-en");
await click("#demo-drawer-btn", 1300); await click("#demo-close-btn");
out.version = await p.evaluate(() => localStorage.getItem("kb_demo_data_version"));
out.greeting = await p.locator("#worker-greeting-sub").innerText();
await click("#nav-ward", 600);
out.wardHeader = (await p.locator("#panel-ward").innerText()).split("\n").slice(0, 3).join(" | ");
const chipCount = async (k) => { await click(`#ward-s2-chips [data-s2-risk="${k}"]`); const n = await p.locator("#ward-list-view .register-row-btn").count(); return n; };
out.chips = { red: await chipCount("red"), amber: await chipCount("amber"), transitions: await chipCount("transitions") };
await click(`#ward-s2-chips [data-s2-zone="all"]`);
out.zones = await p.$$eval("#ward-s2-chips [data-s2-zone]", (els) => els.map((e) => e.textContent.trim()));
// scripted samples
async function sample(key) {
  await click("#nav-record"); await click("#demo-drawer-btn", 700);
  if (key === "v1Midway") { await p.locator("#toggle-midway").check({ force: true }).catch(() => {}); }
  await click(`#sample-chip-${key === "v1Midway" ? "v1" : key}`, 4200);
  const r = await p.evaluate(() => ({
    hh: document.getElementById("card-hh-id")?.textContent.trim() || null,
    disambig: !document.getElementById("disambig-card")?.classList.contains("hidden") ? document.getElementById("disambig-card")?.innerText.split("\n").slice(0, 2).join(" | ") : null
  }));
  if (key === "v1Midway") { await click("#demo-drawer-btn", 600); await p.locator("#toggle-midway").uncheck({ force: true }).catch(() => {}); await click("#demo-close-btn"); }
  await click("#back-to-ward-btn");
  return r;
}
out.samples = { v1: await sample("v1"), v2: await sample("v2"), v3: await sample("v3"), v1Midway: await sample("v1Midway") };
// typed Prakash Behera without Sahi
await click("#nav-record"); await click("#open-fallback-btn", 500);
await p.fill("#type-input", "Prakash Behera ghara, Lipi ra ojana 17 kilo");
await p.locator("#type-panel button[type=submit], #type-panel .btn-primary").first().click().catch(() => {});
await p.waitForTimeout(1500);
out.prakash = await p.evaluate(() => !document.getElementById("disambig-card")?.classList.contains("hidden") ? document.getElementById("disambig-card")?.innerText.split("\n").slice(0, 3).join(" | ") : (document.getElementById("card-hh-id")?.textContent || "no disambig"));
// supervisor
await click("#nav-record"); await click("#demo-drawer-btn", 700); await click("#role-btn-supervisor"); await click("#demo-close-btn", 700);
out.kpi = await p.evaluate(() => ({ workers: document.getElementById("sup-kpi-workers").textContent, visits: document.getElementById("sup-kpi-visits").textContent, visitsSub: document.getElementById("sup-kpi-visits-sub").textContent, alerts: document.getElementById("sup-kpi-alerts").textContent }));
out.workerRows = await p.$$eval("#sup-workers-tbody tr", (rows) => rows.map((r) => r.innerText.replace(/\s+/g, " ").trim()));
out.portalRows = await p.$$eval("#sup-transitions-list .sup-transition-row", (rows) => rows.map((r) => ({ t: r.querySelector("strong")?.textContent, scheme: r.querySelector(".lifecycle-bucket-tag")?.textContent, status: r.querySelector(".sup-transition-status")?.textContent || null })));
out.alertCount = await p.locator("#sup-alerts-list > *").count().catch(() => null);
// export rows (block)
out.blockRows = await p.evaluate(() => { try { return null; } catch { return null; } });
const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), click("#download-block-xlsx-btn", 2500)]);
out.blockExport = dl ? dl.suggestedFilename() : "no download";
await p.locator("#sup-transitions-section").screenshot({ path: "out/data-portal-list.png" }).catch(() => {});
await p.screenshot({ path: "out/data-supervisor.png", fullPage: true });
out.errors = errs;
out.dialogs = dialogs;
console.log(JSON.stringify(out, null, 1));
await b.close();
