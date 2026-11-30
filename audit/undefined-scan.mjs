// Walks every screen of the seeded demo ward in Odia and English and reports
// any visible "undefined", "NaN", "null" or "[object ...]" text, plus page
// errors. Used to verify the demo dataset renders with zero holes.
import { chromium, devices } from "playwright";
const BAD = /\bundefined\b|\bNaN\b|\bnull\b|\[object /;
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"] });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const hits = new Map();
let screens = 0;
async function scan(label) {
  screens++;
  const found = await p.evaluate((src) => {
    const re = new RegExp(src);
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const t = n.textContent;
      if (!re.test(t)) continue;
      const e = n.parentElement;
      if (!e || e.closest("script,style,.hidden,[hidden]")) continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      out.push(`${e.tagName.toLowerCase()}.${(e.className && e.className.baseVal === undefined ? e.className : "").toString().split(" ")[0]}: "${t.trim().slice(0, 70)}"`);
    }
    // Silent holes: escapeHtml(undefined) renders "", so also flag visible
    // badges, pills and banners that ended up with no text at all.
    for (const e of document.querySelectorAll("[class*=pill],[class*=tag],[class*=banner],[class*=chip],[class*=badge],strong")) {
      if (e.closest(".hidden,[hidden],svg") || e.querySelector("svg,img")) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && !e.textContent.trim()) out.push(`EMPTY ${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 2).join(".")}`);
    }
    for (const a of document.querySelectorAll("[aria-label],[title],[data-sheet-hh],[data-trans-hh]")) {
      for (const at of ["aria-label", "title"]) { const v = a.getAttribute(at); if (v && re.test(v) && !a.closest(".hidden")) out.push(`@${at} ${a.tagName.toLowerCase()}: "${v.slice(0, 60)}"`); }
    }
    return out;
  }, BAD.source);
  for (const f of found) { if (!hits.has(f)) hits.set(f, label); }
}
const click = async (sel, wait = 450) => { const l = p.locator(sel).first(); if (await l.count() && await l.isVisible().catch(() => false)) { await l.click({ timeout: 2500 }).catch(() => {}); await p.waitForTimeout(wait); return true; } return false; };

await p.goto("http://localhost:8080/"); await p.waitForTimeout(1000);
await click("#demo-drawer-btn", 1200); await click("#demo-close-btn");
for (const lang of ["or", "en"]) {
  await click(`#lang-btn-${lang}`);
  await click("#nav-record"); await scan(`${lang}:record`);
  // household cards
  await click("#nav-ward"); await scan(`${lang}:ward-list`);
  const ids = await p.$$eval("[data-hh-id],[data-open-hh]", (els) => [...new Set(els.map((e) => e.getAttribute("data-hh-id") || e.getAttribute("data-open-hh")))]);
  for (const id of ids) {
    await click("#nav-ward");
    if (await click("#back-to-ward-btn", 300)) {}
    const ok = await click(`[data-hh-id="${id}"],[data-open-hh="${id}"]`, 500);
    if (!ok) continue;
    await scan(`${lang}:hh ${id}:confirm`);
    await click("#subtab-history", 400); await scan(`${lang}:hh ${id}:history`);
    await click("#back-to-ward-btn", 300);
  }
  // risk chips
  for (const k of ["red", "amber", "remeasure", "transitions"]) { await click(`#ward-s2-chips [data-s2-risk="${k}"]`); await scan(`${lang}:ward chip ${k}`); }
  await click(`#ward-s2-chips [data-s2-zone="all"]`);
  // map sheet + zones, both overlay modes
  await click("#nav-record"); await click("#open-map-sheet-btn", 800); await scan(`${lang}:map`);
  for (const mode of ["clinical", "discrepancies"]) {
    await click(`#sheet-map-mode-toggle [data-map-mode="${mode}"]`);
    const zones = await p.$$eval("#sheet-spatial-map-wrap [data-map-zone]", (els) => els.map((e) => e.getAttribute("data-map-zone")));
    for (const z of zones) { await p.locator(`#sheet-spatial-map-wrap [data-map-zone="${z}"]`).first().dispatchEvent("click").catch(() => {}); await p.waitForTimeout(350); await scan(`${lang}:map ${mode} ${z}`); }
  }
  await click("#map-sheet-close-btn");
  // mamata + helper + register
  await click("#mamata-sheet-open-btn", 600); await scan(`${lang}:mamata`); await click("#mamata-close-btn");
  await click("#nav-export"); await scan(`${lang}:helper`);
  if (await click("#preview-register-btn", 700)) { await scan(`${lang}:register`); await click("#register-close-btn"); }
  // supervisor
  await click("#demo-drawer-btn", 600); await click("#role-btn-supervisor"); await click("#demo-close-btn", 600);
  await scan(`${lang}:supervisor`);
  for (const k of ["red", "amber", "remeasure", "transitions"]) { await click(`#sup-s2-chips [data-s2-risk="${k}"]`); await scan(`${lang}:sup chip ${k}`); }
  if (await click("#preview-block-register-btn", 700)) { await scan(`${lang}:block-register`); await click("#register-close-btn"); }
  await click("#return-to-asha-btn", 500);
}
const tag = process.argv[2] || "scan";
console.log(JSON.stringify({ screens, errors: [...new Set(errors)], holes: hits.size, list: [...hits].map(([k, v]) => `${v} → ${k}`) }, null, 1));
await b.close();
