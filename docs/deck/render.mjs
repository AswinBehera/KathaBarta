// Renders docs/deck/deck.html to a 16:9 PDF and per-slide PNG previews.
//   docker run --rm -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.63.0-noble \
//     sh -c "cd audit && npm i -s && cd .. && node docs/deck/render.mjs"
import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto("file:///work/docs/deck/deck.html", { waitUntil: "load" });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(600);
const slides = await p.$$(".slide");
for (let i = 0; i < slides.length; i++) await slides[i].screenshot({ path: `/work/docs/deck/preview-${String(i + 1).padStart(2, "0")}.png` });
await p.pdf({ path: "/work/docs/KathaBarta-pitch-deck.pdf", width: "1280px", height: "720px", printBackground: true, preferCSSPageSize: true });
const overflow = await p.evaluate(() => [...document.querySelectorAll(".slide")].map((s, i) => { const bad = [...s.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(), sr = s.getBoundingClientRect(); return r.height > 0 && (r.bottom > sr.bottom - 4 || r.right > sr.right + 1); }).map((e) => e.tagName.toLowerCase() + "." + (e.className || "")); return bad.length ? `slide ${i + 1}: ${bad.slice(0, 3).join(", ")}` : null; }).filter(Boolean));
const fonts = await p.evaluate(() => ["Deck Figtree", "Instrument Serif", "Deck Noto Serif Oriya", "Geist Mono"].map((f) => `${f}:${document.fonts.check(`16px "${f}"`)}`));
console.log(JSON.stringify({ slides: slides.length, fonts, overflow }, null, 1));
await b.close();
