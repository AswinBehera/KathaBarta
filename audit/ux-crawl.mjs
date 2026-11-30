// UX interaction crawler. For each app state, taps every visible enabled
// control (fresh page each time) and records what changed. Controls with no
// observable effect are reported as DEAD for review.
//   ./audit/run.sh ux-crawl
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = "http://localhost:8080/";
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const COMMON = new Set(["lang-btn-or", "lang-btn-en", "privacy-btn", "demo-drawer-btn", "nav-record", "nav-ward", "nav-export", "open-map-sheet-btn"]);

async function newPage() {
  const ctx = await b.newContext({ ...devices["Pixel 7"], permissions: ["microphone", "geolocation", "clipboard-read", "clipboard-write"], geolocation: { latitude: 20.1846, longitude: 85.6142, accuracy: 20 }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.setDefaultTimeout(4000);
  await p.addInitScript(() => {
    window.__fx = [];
    const mark = (k) => window.__fx.push(k);
    if (window.speechSynthesis) {
      const sp = speechSynthesis.speak.bind(speechSynthesis);
      speechSynthesis.speak = (u) => { mark("speak"); return sp(u); };
      const cn = speechSynthesis.cancel.bind(speechSynthesis);
      speechSynthesis.cancel = () => { mark("cancel-speech"); return cn(); };
    }
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { mark("audio-play"); return play.call(this).catch(() => {}); };
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () { mark("audio-pause"); return pause.call(this); };
    try { navigator.clipboard.writeText = async () => mark("clipboard"); } catch (_e) {}
    navigator.share = async () => mark("share");
    window.open = () => { mark("window-open"); return null; };
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => { errors.push("dialog: " + d.message().slice(0, 80)); d.dismiss().catch(() => {}); });
  p.on("download", () => p.evaluate(() => window.__fx.push("download")).catch(() => {}));
  return { ctx, p, errors };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = async (p, sel, w = 450) => { const l = p.locator(sel).first(); if (await l.count() && await l.isVisible().catch(() => false)) { await l.click({ timeout: 3000 }).catch(() => {}); await sleep(w); return true; } return false; };

async function enterDemo(p) {
  await p.goto(BASE); await sleep(900);
  await click(p, "#demo-drawer-btn", 1200);
  await click(p, "#demo-close-btn", 500);
}
async function sample(p, key, offline) {
  await enterDemo(p);
  await click(p, "#demo-drawer-btn", 700);
  if (offline) await p.locator("#toggle-offline").check({ force: true }).catch(() => {});
  if (key === "v1Midway") await p.locator("#toggle-midway").check({ force: true }).catch(() => {});
  await click(p, `#sample-chip-${key === "v1Midway" ? "v1" : key}`, 4500);
}

const SCREENS = {
  home: async (p) => { await enterDemo(p); },
  drawer: async (p) => { await enterDemo(p); await click(p, "#demo-drawer-btn", 700); },
  confirmV1: async (p) => { await sample(p, "v1"); },
  confirmV2: async (p) => { await sample(p, "v2"); },
  confirmV3: async (p) => { await sample(p, "v3"); },
  disambig: async (p) => { await sample(p, "v1Midway"); },
  offlineAnchor: async (p) => { await sample(p, "v1", true); },
  ward: async (p) => { await enterDemo(p); await click(p, "#nav-ward", 600); },
  history: async (p) => { await enterDemo(p); await click(p, "#nav-ward", 600); await click(p, ".register-row-btn", 700); await click(p, "#subtab-history", 500); },
  mapSheet: async (p) => { await enterDemo(p); await click(p, "#open-map-sheet-btn", 900); },
  mamata: async (p) => { await enterDemo(p); await click(p, "#mamata-sheet-open-btn", 800); },
  helper: async (p) => { await enterDemo(p); await click(p, "#nav-export", 700); },
  supervisor: async (p) => { await enterDemo(p); await click(p, "#demo-drawer-btn", 600); await click(p, "#role-btn-supervisor", 300); await click(p, "#demo-close-btn", 700); },
  privacy: async (p) => { await enterDemo(p); await click(p, "#privacy-btn", 700); },
  fallback: async (p) => { await enterDemo(p); await click(p, "#open-fallback-btn", 600); },
  keypad: async (p) => { await sample(p, "v1"); await click(p, ".confirm-value-btn", 700); },
  register: async (p) => { await enterDemo(p); await click(p, "#nav-export", 600); await click(p, "#preview-register-btn", 800); },
  anm: async (p) => { await enterDemo(p); const n = p.locator("button:has-text('Notify ANM'), button:has-text('ANM ଙ୍କୁ'), .anm-notify-btn").first(); if (await n.count()) { await n.click().catch(() => {}); await sleep(800); } }
};

async function snapshot(p) {
  return p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest(".hidden"); };
    const sheets = Array.from(document.querySelectorAll("[id$='-sheet'],[id$='-modal'],[id$='-card'],[id$='-tray']")).filter(vis).map((e) => e.id).sort();
    const states = Array.from(document.querySelectorAll("button,[role=tab],input")).filter(vis).map((e) => `${e.id}|${e.className}|${e.getAttribute("aria-pressed")}|${e.getAttribute("aria-selected")}|${e.checked}|${e.value || ""}`).join(";");
    const text = document.body.innerText;
    let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return { sheets, tab: document.querySelector(".bottom-nav-btn.active")?.id || "", role: document.getElementById("supervisor-workspace")?.classList.contains("hidden") ? "asha" : "sup", textHash: h, states, scrollY: Math.round(scrollY), fx: [...(window.__fx || [])], focus: document.activeElement?.id || document.activeElement?.tagName };
  });
}

function describeChange(a, b2) {
  const ch = [];
  if (a.tab !== b2.tab) ch.push(`tab ${a.tab}→${b2.tab}`);
  if (a.role !== b2.role) ch.push(`role→${b2.role}`);
  const opened = b2.sheets.filter((s) => !a.sheets.includes(s));
  const closed = a.sheets.filter((s) => !b2.sheets.includes(s));
  if (opened.length) ch.push(`opened ${opened.join(",")}`);
  if (closed.length) ch.push(`closed ${closed.join(",")}`);
  const fx = b2.fx.slice(a.fx.length);
  if (fx.length) ch.push(`fx ${[...new Set(fx)].join(",")}`);
  if (a.textHash !== b2.textHash) ch.push("text changed");
  if (a.states !== b2.states) ch.push("control state changed");
  if (Math.abs(a.scrollY - b2.scrollY) > 40) ch.push("scrolled");
  if (a.focus !== b2.focus && /INPUT|TEXTAREA|SELECT|type-input|search/.test(b2.focus)) ch.push(`focus ${b2.focus}`);
  return ch;
}

const report = { screens: {}, dead: [], errors: [] };
const only = process.argv[2] ? process.argv[2].split(",") : null;
for (const [name, setup] of Object.entries(SCREENS)) {
  if (only && !only.includes(name)) continue;
  let { ctx, p, errors } = await newPage();
  await setup(p);
  const controls = await p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest(".hidden") && !e.disabled && getComputedStyle(e).visibility !== "hidden"; };
    const seen = new Set(); const out = [];
    for (const e of document.querySelectorAll("button, [role=button], [role=tab], a[href], input[type=checkbox], label[for]")) {
      if (!vis(e)) continue;
      let sel = e.id ? `#${e.id}` : null;
      if (!sel) {
        for (const a of ["data-s2-zone", "data-s2-risk", "data-review-pq", "data-hh-id", "data-sheet-hh", "data-trans-hh", "data-map-mode", "data-map-zone", "data-sample", "data-key", "data-demo-geom", "data-tab"]) {
          if (e.hasAttribute(a)) { sel = `[${a}="${e.getAttribute(a)}"]`; break; }
        }
      }
      if (!sel) sel = `text=${(e.innerText || e.getAttribute("aria-label") || "").trim().split("\n")[0].slice(0, 30)}`;
      if (seen.has(sel) || sel === "text=") continue;
      seen.add(sel);
      out.push({ sel, label: (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40) });
    }
    return out;
  });
  await ctx.close();
  const rows = [];
  for (const c of controls) {
    if (name !== "home" && COMMON.has(c.sel.replace("#", ""))) continue;
    ({ ctx, p, errors } = await newPage());
    try {
      await setup(p);
      const before = await snapshot(p);
      const loc = c.sel.startsWith("text=") ? p.getByText(c.sel.slice(5), { exact: false }).first() : p.locator(c.sel).first();
      let clicked = true;
      await loc.click({ timeout: 3000 }).catch(async () => { clicked = await loc.click({ timeout: 2000, force: true }).then(() => "forced").catch(() => false); });
      await sleep(900);
      const after = await snapshot(p);
      const ch = clicked ? describeChange(before, after) : ["COULD NOT CLICK"];
      rows.push({ control: c.sel, label: c.label, effect: ch.join("; ") || "NONE" });
      if (!ch.length || ch[0] === "COULD NOT CLICK") {
        const line = `${name} · ${c.sel} "${c.label}" → ${ch[0] || "no visible effect"}`;
        report.dead.push(line);
        console.log("DEAD " + line);
      }
      for (const e of errors) report.errors.push(`${name} · ${c.sel}: ${e}`);
    } catch (e) {
      rows.push({ control: c.sel, label: c.label, effect: "ERROR " + e.message.split("\n")[0] });
    }
    await ctx.close();
  }
  report.screens[name] = rows;
  console.log(`${name}: ${rows.length} controls, ${rows.filter((r) => r.effect === "NONE" || r.effect.startsWith("COULD")).length} dead`);
}
fs.writeFileSync("out/ux-crawl.json", JSON.stringify(report, null, 1));
console.log("\nDEAD / UNCLICKABLE:\n" + report.dead.join("\n"));
console.log("\nERRORS:\n" + [...new Set(report.errors)].slice(0, 30).join("\n"));
await b.close();
