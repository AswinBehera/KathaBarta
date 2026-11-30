// Copies the app shell into dist/ for static hosting (Vercel). Only files the
// browser needs are published: no server code, audit scripts or docs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist");
const FILES = [
  "index.html",
  "voice-test.html",
  "styles.css",
  "glass.css",
  "app.js",
  "demo-data.js",
  "sw.js",
  "manifest.json",
  "kathabarta-glass-mark.svg"
];
const DIRS = ["fonts", "public"];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of FILES) fs.copyFileSync(path.join(root, f), path.join(out, f));
for (const d of DIRS) {
  if (fs.existsSync(path.join(root, d))) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
}
const count = fs.readdirSync(out, { recursive: true }).length;
console.log(`dist/ ready: ${count} entries`);
