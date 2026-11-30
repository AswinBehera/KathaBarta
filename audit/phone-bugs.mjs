// Regression for the 30 Nov phone report: player timer, stale TTS, Android back.
import { chromium, devices } from "playwright";
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const out = {};
const wav = (sec) => { const n = 24000 * sec | 0, buf = Buffer.alloc(44 + n * 2); buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(24000, 24); buf.writeUInt32LE(48000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40); return buf; };
async function page(mockTts) {
  const ctx = await b.newContext({ ...devices["Pixel 7"], permissions: ["microphone", "geolocation"], geolocation: { latitude: 20.1846, longitude: 85.6142, accuracy: 20 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000);
  if (mockTts) {
    await p.route("**/api/health", (r) => r.fulfill({ json: { ok: true, sarvam: false, gemini: true } }));
    await p.route("**/api/tts", async (r) => { const t = JSON.parse(r.request().postData()).text; await new Promise((res) => setTimeout(res, 2500)); r.fulfill({ status: 200, contentType: "audio/wav", body: wav(/କେଉଁ|Which/.test(t) ? 2 : 1) }); });
    await p.addInitScript(() => { window.__plays = 0; window.__playLog = []; const pl = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__plays++; const src = this.src; fetch(src).then((r) => r.blob()).then((bl) => window.__playLog.push({ kind: bl.size > 60000 ? "WHICH-HOUSEHOLD question" : "confirm read-back", size: bl.size, t: Math.round(performance.now()) })).catch(() => window.__playLog.push({ kind: "non-blob", src: String(src).slice(0, 40) })); return pl.call(this).catch(() => {}); }; });
  }
  await p.goto("http://localhost:8080/"); await p.waitForTimeout(1000);
  await p.click("#demo-drawer-btn"); await p.waitForTimeout(1200);
  return { ctx, p };
}
// 1. timer
{
  const { ctx, p } = await page(false);
  await p.click("#demo-close-btn"); await p.waitForTimeout(400);
  await p.click("#record-btn"); await p.waitForTimeout(4200); await p.click("#record-btn"); await p.waitForTimeout(2500);
  const saved = await p.evaluate(async () => { const r = indexedDB.open("kb_demo"); const db = await new Promise((res) => (r.onsuccess = () => res(r.result))); return await new Promise((res) => { const q = db.transaction("pendingQueue").objectStore("pendingQueue").getAll(); q.onsuccess = () => res(q.result.map((x) => x.durationSec)); }); });
  out.timer = { savedDurations: saved };
  await ctx.close();
}
// 2. stale TTS
{
  const { ctx, p } = await page(true);
  await p.locator("#toggle-midway").check({ force: true }); await p.waitForTimeout(200);
  await p.click("#sample-chip-v1"); await p.waitForTimeout(3600);
  const disambigOpen = await p.evaluate(() => !document.getElementById("disambig-card").classList.contains("hidden"));
  const playsBeforePick = await p.evaluate(() => window.__plays);
  await p.locator(".disambig-chip-btn").first().click(); // pick while the question's audio is still in flight
  await p.waitForTimeout(6500);
  const afterPick = await p.evaluate(() => window.__playLog.map((x) => x.kind));
  // Phone report: save right away, while the read-back is still loading
  await p.evaluate(() => { window.__playLog = []; });
  await p.click("#record-again-btn").catch(() => {}); await p.waitForTimeout(300);
  await p.click("#demo-drawer-btn"); await p.waitForTimeout(700);
  await p.locator("#toggle-midway").uncheck({ force: true }); await p.waitForTimeout(200);
  const ttsReq = p.waitForRequest("**/api/tts", { timeout: 15000 });
  await p.click("#sample-chip-v2");
  await ttsReq; // the read-back for THIS card is now in flight (mock answers after 2.5 s)
  await p.waitForTimeout(300);
  await p.click("#confirm-reply-chip").catch((e) => console.log("save click:", e.message.split("\n")[0]));
  await p.waitForTimeout(5000);
  out.staleAfterSave = { playsAfterSave: await p.evaluate(() => window.__playLog.map((x) => x.kind)), expect: "[] (nothing plays after submit)" };
  out.afterPickKinds = afterPick;
  out.staleTts = { disambigOpen, playsBeforePick, playsAfterPick: await p.evaluate(() => window.__plays), log: await p.evaluate(() => window.__playLog) };
  await ctx.close();
}
// 3. Android back
{
  const { ctx, p } = await page(false);
  await p.click("#demo-close-btn"); await p.waitForTimeout(300);
  const where = () => p.evaluate(() => ({ tab: document.querySelector(".bottom-nav-btn.active")?.id, card: (() => { const c = document.getElementById("household-card-view"); return !!c && !c.classList.contains("hidden") && c.getBoundingClientRect().height > 0; })(), sheet: [...document.querySelectorAll("[id$=-sheet]")].filter((e) => !e.classList.contains("hidden")).map((e) => e.id), toast: (() => { const t = document.getElementById("app-toast"); return t && !t.classList.contains("hidden") ? (document.getElementById("app-toast-text") || t).innerText : null; })() }));
  await p.click("#nav-ward"); await p.waitForTimeout(400); await p.click(".register-row-btn"); await p.waitForTimeout(600);
  out.back = { start: await where() };
  await p.click("#open-map-sheet-btn").catch(() => {});
  await p.goBack().catch(() => {}); await p.waitForTimeout(500); out.back.b1 = await where();
  await p.goBack().catch(() => {}); await p.waitForTimeout(500); out.back.b2 = await where();
  await p.goBack().catch(() => {}); await p.waitForTimeout(500); out.back.b3 = await where();
  await p.goBack().catch(() => {}); await p.waitForTimeout(500); out.back.b4 = { ...(await where()), url: p.url() };
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close();
