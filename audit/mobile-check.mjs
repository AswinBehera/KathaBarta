// Mobile layout check: every main screen at small phone sizes. Flags controls
// covered by other elements, text clipped inside its control, sheets that
// overflow without scrolling, and inputs under 16px (iOS zooms on focus).
import { chromium, webkit, devices } from "playwright";
const BASE = "http://localhost:8080/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = async (p, sel, w = 450) => { const l = p.locator(sel).first(); if (await l.count() && await l.isVisible().catch(() => false)) { await l.click({ timeout: 3000 }).catch(() => {}); await sleep(w); return true; } return false; };
async function enterDemo(p) { await p.goto(BASE); await sleep(900); await click(p, "#demo-drawer-btn", 1200); await click(p, "#demo-close-btn", 500); }
async function sample(p, key) { await enterDemo(p); await click(p, "#demo-drawer-btn", 700); await click(p, `#sample-chip-${key}`, 4500); }
const SCREENS = {
  home: enterDemo,
  drawer: async (p) => { await enterDemo(p); await click(p, "#demo-drawer-btn", 700); },
  confirmV1: (p) => sample(p, "v1"),
  confirmV3: (p) => sample(p, "v3"),
  ward: async (p) => { await enterDemo(p); await click(p, "#nav-ward", 600); },
  history: async (p) => { await enterDemo(p); await click(p, "#nav-ward", 600); await click(p, ".register-row-btn", 700); await click(p, "#subtab-history", 500); },
  mapSheet: async (p) => { await enterDemo(p); await click(p, "#open-map-sheet-btn", 900); },
  mamata: async (p) => { await enterDemo(p); await click(p, "#mamata-sheet-open-btn", 800); },
  helper: async (p) => { await enterDemo(p); await click(p, "#nav-export", 700); },
  supervisor: async (p) => { await enterDemo(p); await click(p, "#demo-drawer-btn", 600); await click(p, "#role-btn-supervisor", 300); await click(p, "#demo-close-btn", 700); },
  fallback: async (p) => { await enterDemo(p); await click(p, "#open-fallback-btn", 600); },
  keypad: async (p) => { await sample(p, "v1"); await click(p, ".confirm-value-btn", 700); },
  privacy: async (p) => { await enterDemo(p); await click(p, "#privacy-btn", 700); }
};
const PROFILES = [
  ["320x568", chromium, { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ["360x640", chromium, { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ["iphone13", webkit, { ...devices["iPhone 13"] }]
];
const issues = [];
for (const [pname, engine, opts] of PROFILES) {
  const br = await engine.launch();
  for (const [sname, setup] of Object.entries(SCREENS)) {
    const ctx = await br.newContext(opts); const p = await ctx.newPage(); p.setDefaultTimeout(4000);
    await setup(p);
    // scroll through the page and check controls in view at each step
    const found = await p.evaluate(async () => {
      const out = [];
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest(".hidden") && getComputedStyle(e).visibility !== "hidden"; };
      const name = (e) => e.id || (e.className && e.className.toString().split(" ")[0]) || e.tagName;
      const scroller = (() => { const sheets = [...document.querySelectorAll(".sheet-card,.modal-card,.demo-sheet-card")].filter(vis); return sheets.length ? sheets[sheets.length - 1] : null; })();
      const steps = [];
      if (scroller) { for (let y = 0; y <= scroller.scrollHeight; y += Math.max(200, scroller.clientHeight * 0.7)) steps.push(["s", y]); }
      else { for (let y = 0; y <= document.scrollingElement.scrollHeight; y += Math.max(200, innerHeight * 0.7)) steps.push(["w", y]); }
      const seenCov = new Set();
      for (const [kind, y] of steps.slice(0, 14)) {
        if (kind === "s") scroller.scrollTop = y; else scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
        for (const e of document.querySelectorAll("button, input, textarea, select, [role=button], [role=tab]")) {
          if (!vis(e) || e.disabled) continue;
          const r = e.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight) continue;
          const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), cy = r.top + r.height / 2;
          if (cy < 0 || cy > innerHeight) continue;
          const t = document.elementFromPoint(cx, cy);
          if (t && !e.contains(t) && !t.contains(e) && !(e.tagName === "INPUT" && t.tagName === "LABEL")) {
            // only report if covered at *every* scroll step it appears (permanently unreachable) — record per step
            const key = name(e);
            if (!seenCov.has(key)) { seenCov.add(key); out.push({ type: "covered-sometimes", el: key, by: name(t), y: Math.round(cy) }); }
          }
          if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== "visible" && e.innerText.trim()) out.push({ type: "clipped-text", el: name(e), text: e.innerText.trim().slice(0, 30) });
          const kid = [...e.querySelectorAll("span,strong")].find((k) => { const kr = k.getBoundingClientRect(); return k.innerText.trim() && (kr.right > r.right + 2 || kr.left < r.left - 2); });
          if (kid) out.push({ type: "text-spills-control", el: name(e), text: kid.innerText.trim().slice(0, 30) });
          if (/INPUT|TEXTAREA|SELECT/.test(e.tagName) && e.type !== "checkbox" && e.type !== "file" && parseFloat(getComputedStyle(e).fontSize) < 16) out.push({ type: "ios-zoom-input", el: name(e), size: getComputedStyle(e).fontSize });
        }
      }
      if (scroller && scroller.scrollHeight > scroller.clientHeight && getComputedStyle(scroller).overflowY === "visible") out.push({ type: "sheet-not-scrollable", el: name(scroller) });
      if (document.scrollingElement.scrollWidth > innerWidth + 1) out.push({ type: "horizontal-overflow", px: document.scrollingElement.scrollWidth - innerWidth });
      return out;
    });
    // "covered" while scrolling past the sticky header / dock is normal; re-test those at their own scroll position
    for (const f of found) {
      if (f.type !== "covered-sometimes") { issues.push(`${pname} · ${sname} · ${f.type} · ${f.el}${f.text ? ` "${f.text}"` : ""}${f.size ? " " + f.size : ""}${f.px ? " " + f.px + "px" : ""}`); continue; }
      const stillCovered = await p.evaluate((id) => {
        const e = document.getElementById(id) || document.querySelector("." + id);
        if (!e) return false;
        e.scrollIntoView({ block: "center" });
        const r = e.getBoundingClientRect();
        const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return t && !e.contains(t) && !t.contains(e) ? (t.id || t.className.toString().split(" ")[0]) : false;
      }, f.el).catch(() => false);
      if (stillCovered) issues.push(`${pname} · ${sname} · COVERED even when centred · ${f.el} under ${stillCovered}`);
    }
    await p.screenshot({ path: `out/mobile-${pname}-${sname}.png` }).catch(() => {});
    await ctx.close();
  }
  await br.close();
}
const uniq = [...new Set(issues)];
console.log(uniq.length + " issues\n" + uniq.join("\n"));
