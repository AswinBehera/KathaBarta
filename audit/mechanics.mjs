// Field mechanics: GPS ring on the chakra, offline slips typing themselves
// up on reconnect, karaoke read-back. Mocks /api so no keys are needed.
import { chromium, devices } from "playwright";
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await b.newContext({ ...devices["Pixel 7"], permissions: ["microphone", "geolocation"], geolocation: { latitude: 20.1836, longitude: 85.6152, accuracy: 150 } });
const p = await ctx.newPage();
const out = {};
let sttDelay = 1800;
await p.route("**/api/health", (r) => r.fulfill({ json: { ok: true, sarvam: true, gemini: true } }));
await p.route("**/api/stt**", async (r) => { await new Promise((res) => setTimeout(res, sttDelay)); const text = await p.evaluate(() => window.__KATHABARTA_CORE__.DEMO_SAMPLES.v1.text); r.fulfill({ json: { transcript: text } }); });
await p.route("**/api/tts", (r) => { const n = 24000 * 2.4 | 0, buf = Buffer.alloc(44 + n * 2); buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(24000, 24); buf.writeUInt32LE(48000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40); r.fulfill({ status: 200, contentType: "audio/wav", body: buf }); });
await p.goto("http://localhost:8080/"); await p.waitForTimeout(1200);
await p.click("#demo-drawer-btn"); await p.waitForTimeout(1100); await p.click("#demo-close-btn").catch(() => {}); await p.waitForTimeout(400);

// 1. GPS ring
await p.click("#record-btn"); await p.waitForTimeout(900);
const g1 = await p.evaluate(() => ({ gps: document.getElementById("konark-wheel-wrap").dataset.gps, lock: document.getElementById("konark-wheel-wrap").style.getPropertyValue("--gps-lock"), status: document.getElementById("record-gps-status").textContent }));
await p.locator(".record-hero, #konark-wheel-wrap").first().screenshot({ path: "out/mech-gps-rough.png" }).catch(() => {});
await ctx.setGeolocation({ latitude: 20.1836, longitude: 85.6152, accuracy: 20 }); await p.waitForTimeout(900);
const g2 = await p.evaluate(() => ({ gps: document.getElementById("konark-wheel-wrap").dataset.gps, lock: document.getElementById("konark-wheel-wrap").style.getPropertyValue("--gps-lock"), status: document.getElementById("record-gps-status").textContent }));
await p.screenshot({ path: "out/mech-gps-locked.png", clip: { x: 0, y: 150, width: 412, height: 420 } });
out.gps = { rough: g1, locked: g2 };
sttDelay = 300;
await p.click("#record-btn"); await p.waitForTimeout(2500);

// 3. Karaoke on the confirm card
const listen = p.locator("#replay-confirm-speech-btn");
if (await listen.isVisible().catch(() => false)) {
  await listen.click(); await p.waitForTimeout(1300);
  out.karaokeMid = await p.evaluate(() => { const c = document.getElementById("odia-caption-text"); return { nums: c.querySelectorAll(".kb-k-num").length, said: c.querySelectorAll(".is-said").length, saying: c.querySelector(".is-saying")?.textContent || null }; });
  await p.locator("#odia-caption-box").screenshot({ path: "out/mech-karaoke.png" });
  await p.waitForTimeout(1600);
  out.karaokeEnd = await p.evaluate(() => document.getElementById("odia-caption-text").querySelectorAll(".is-said").length);
} else out.karaoke = "confirm card not visible";

// 2. Offline slips
await p.click("#nav-record"); await p.waitForTimeout(400);
await ctx.setOffline(true); await p.waitForTimeout(400);
sttDelay = 1800;
for (let i = 0; i < 2; i++) { await p.click("#record-btn"); await p.waitForTimeout(1600); await p.click("#record-btn"); await p.waitForTimeout(1200); await p.click("#offline-anchor-skip-btn").catch(() => {}); await p.waitForTimeout(300); }
await p.locator("#pending-review-tray").scrollIntoViewIfNeeded().catch(() => {});
out.slipsOffline = await p.$$eval(".kb-slip", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
await p.locator("#pending-review-tray").screenshot({ path: "out/mech-slips-offline.png" }).catch(() => {});
await ctx.setOffline(false); await p.waitForTimeout(900);
out.slipsTyping = await p.$$eval(".kb-slip.is-typing", (els) => els.length);
await p.locator("#pending-review-tray").screenshot({ path: "out/mech-slips-typing.png" }).catch(() => {});
await p.waitForTimeout(3600);
out.typedIn = await p.$$eval(".pending-review-row", (els) => els.map((e) => ({ typed: e.classList.contains("is-typed-in"), preview: e.querySelector(".pending-review-preview")?.textContent.slice(0, 50) || null })));
await p.locator("#pending-review-tray").screenshot({ path: "out/mech-slips-typed.png" }).catch(() => {});
console.log(JSON.stringify(out, null, 1));
await b.close();
