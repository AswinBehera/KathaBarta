// Smoke test for the 30 Nov UX fixes: Discard on a live draft, Listen
// toggles off, no Wispr co-brand, voice status says "key not set".
import { chromium, devices } from "playwright";
const b = await chromium.launch(); const p = await (await b.newContext({ ...devices["Pixel 7"] })).newPage();
p.setDefaultTimeout(5000);
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
const out = {};
await p.addInitScript(() => { window.__spk = 0; if (window.speechSynthesis) { const s = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = (u) => { window.__spk++; return s(u); }; } });
await p.goto("http://localhost:8080/"); await p.waitForTimeout(900);
await p.click("#demo-drawer-btn"); await p.waitForTimeout(1200);
out.cobrandVisible = await p.evaluate(() => { const e = document.getElementById("brand-cobrand"); return !!e && e.getBoundingClientRect().width > 2; });
await p.click("#sample-chip-v1"); await p.waitForTimeout(4300);
const listen = () => p.evaluate(() => { const b = document.getElementById("replay-confirm-speech-btn"); return { speaking: b.classList.contains("is-speaking"), label: b.innerText.trim() }; });
out.listenAfterAutoRead = await listen();
await p.click("#replay-confirm-speech-btn"); await p.waitForTimeout(300);
out.listenAfterTap1 = await listen();
await p.click("#replay-confirm-speech-btn"); await p.waitForTimeout(300);
out.listenAfterTap2 = await listen();
out.discardVisible = await p.locator("#discard-draft-btn").isVisible();
await p.click("#discard-draft-btn"); await p.waitForTimeout(300);
out.discardArmedLabel = (await p.locator("#discard-draft-btn").innerText()).trim();
await p.click("#discard-draft-btn"); await p.waitForTimeout(1200);
out.afterDiscard = await p.evaluate(() => ({ tab: document.querySelector(".bottom-nav-btn.active")?.id, confirmOpen: (() => { const e = document.getElementById("subpanel-confirm"); return !!e && e.getBoundingClientRect().height > 0; })(), toast: document.getElementById("app-toast-text")?.innerText }));
await p.click("#privacy-btn"); await p.waitForTimeout(1200);
out.voiceStatus = (await p.locator("#voice-status").innerText()).replace(/\s+/g, " ");
out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await b.close();
