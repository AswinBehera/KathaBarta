// Verifies demo-data.js against the schema app.js reads and against WHO
// plausibility. Run from the repo root:  node audit/demo-data-check.mjs
// Exits non-zero if any check fails.
import fs from "node:fs";
import vm from "node:vm";

const NOW = Date.parse("2026-11-30T10:00:00+05:30");
const ctx = { globalThis: {} };
ctx.window = ctx.globalThis;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../demo-data.js", import.meta.url), "utf8"), ctx, { filename: "demo-data.js" });
const D = ctx.globalThis.KB_DEMO_DATA;
const ward = D.buildWard(NOW);
const block = D.buildBlock(NOW);
const fails = [];
const fail = (check, msg) => fails.push(`[${check}] ${msg}`);

// ---- Schema: fields app.js renders (audited 2026-11-30) ----
const REQ = {
  household: ["hhId", "headName", "headOdia", "namePair", "sahi", "sahiOdia", "sahiPair", "coords", "aliases", "summaryNote", "careReminderEn", "careReminderOdia", "members", "portalSync"],
  priority: ["priorityDue", "priorityOrder", "priorityOdia", "priorityEn", "priorityPair", "prioritySub", "prioritySubPair"],
  member: ["id", "name", "fullName", "fullOdia", "odia", "namePair", "shortName", "relation", "gender", "ageLabel", "ageMonths"],
  visit: ["id", "hhId", "daysAgo", "memberName", "weightKg", "muacCm", "immunisation", "ancInfo", "summary", "summaryOdia", "note", "flagLabel", "flagLabelOdia", "flagSeverity"],
  alertVisit: ["odiaAlertTitle", "enAlertTitle"],
  portal: ["id", "hhId", "memberId", "beneficiaryEn", "beneficiaryOr", "village", "villageOdia", "ward", "wardOdia", "scheme", "schemeOdia", "milestoneEn", "milestoneOr", "status", "statusEn", "statusOr", "tone"],
  worker: ["id", "nameOdia", "nameEn", "awwOdia", "awwEn", "gp", "gpOdia", "ward", "wardOdia", "sourceLabel", "visitsToday", "portalEnteredToday"],
  blockCase: ["id", "source", "gp", "gpOdia", "ward", "workerId", "workerName", "workerNamePair", "hhId", "householdName", "householdOdia", "sahi", "sahiOdia", "memberName", "memberOdia", "ageMonths", "programme", "severity", "badgeOdia", "badgeEn", "titleOdia", "titleEn", "detailEn", "detailOdia", "dateIso", "immAnc", "reviewed"]
};
const NULLABLE = new Set(["weightKg", "muacCm", "hbGdl", "anmNotifiedAt"]);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function requireFields(kind, obj, label) {
  for (const k of REQ[kind]) {
    if (!has(obj, k)) fail("1 fields", `${label} missing ${k}`);
    else if (obj[k] === undefined) fail("1 fields", `${label}.${k} is undefined`);
    else if (obj[k] === null && !NULLABLE.has(k)) fail("1 fields", `${label}.${k} is null`);
    else if (typeof obj[k] === "string" && !obj[k].trim() && !["flagLabel", "flagLabelOdia", "immunisation", "ancInfo", "note"].includes(k)) fail("1 fields", `${label}.${k} is empty`);
  }
}
function deepScan(obj, path) {
  if (obj === undefined) return fail("1 fields", `${path} undefined`);
  if (typeof obj === "number" && !Number.isFinite(obj)) return fail("4 numbers", `${path} is ${obj}`);
  if (typeof obj === "string" && /\bundefined\b|\bNaN\b|\[object /.test(obj)) return fail("1 fields", `${path} contains "${obj}"`);
  if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) deepScan(v, `${path}.${k}`);
}

for (const h of ward.households) {
  requireFields("household", h, h.hhId);
  if (h.priorityDue) requireFields("priority", h, h.hhId);
  for (const k of ["namePair", "sahiPair"]) if (!h[k].or || !h[k].en) fail("1 fields", `${h.hhId}.${k} incomplete`);
  for (const m of h.members) {
    requireFields("member", m, `${h.hhId}/${m.id}`);
    if (!m.namePair.or || !m.namePair.en) fail("1 fields", `${m.id}.namePair incomplete`);
  }
  deepScan(h, h.hhId);
}
for (const v of ward.visits) {
  requireFields("visit", v, v.id);
  if (v.flagSeverity !== "green") requireFields("alertVisit", v, v.id);
  if (!["green", "amber", "red"].includes(v.flagSeverity)) fail("1 fields", `${v.id} bad flagSeverity ${v.flagSeverity}`);
  const hh = ward.households.find((h) => h.hhId === v.hhId);
  if (!hh) fail("1 fields", `${v.id} points to missing ${v.hhId}`);
  else if (!hh.members.some((m) => m.shortName === v.memberName)) fail("1 fields", `${v.id} memberName ${v.memberName} not in ${v.hhId}`);
  deepScan(v, v.id);
}
for (const p of ward.portalQueue) { requireFields("portal", p, p.id); deepScan(p, p.id); }
for (const w of block.workers) { requireFields("worker", w, w.id); deepScan(w, w.id); }
for (const c of block.cases) { requireFields("blockCase", c, c.id); deepScan(c, c.id); }

// ---- 2. Counts ----
const bySahi = {};
for (const h of ward.households) bySahi[h.sahi] = (bySahi[h.sahi] || 0) + 1;
if (ward.households.length !== 30) fail("2 counts", `households ${ward.households.length} != 30`);
for (const [s, n] of [["Upar Sahi", 12], ["Tala Sahi", 11], ["Bhoi Sahi", 7]]) if (bySahi[s] !== n) fail("2 counts", `${s} ${bySahi[s]} != ${n}`);
const byGp = {};
for (const c of block.cases) byGp[c.gp] = (byGp[c.gp] || 0) + 1;
if (block.cases.length !== 30) fail("2 counts", `block cases ${block.cases.length} != 30`);
for (const [g, n] of Object.entries(byGp)) if (n !== 6) fail("2 counts", `${g} has ${n} cases`);
if (Object.keys(byGp).length !== 5) fail("2 counts", `GPs ${Object.keys(byGp).length} != 5`);
if (ward.portalQueue.length < 8 || ward.portalQueue.length > 10) fail("2 counts", `portal queue ${ward.portalQueue.length} not 8-10`);
const perHhVisits = {};
for (const v of ward.visits) perHhVisits[v.hhId] = (perHhVisits[v.hhId] || 0) + 1;
for (const h of ward.households) { const n = perHhVisits[h.hhId] || 0; if (n < 1 || n > 3) fail("2 counts", `${h.hhId} has ${n} visits (want 1-3)`); }

// ---- 3. Unique IDs ----
function uniq(label, ids) { const seen = new Set(); for (const id of ids) { if (seen.has(id)) fail("3 ids", `duplicate ${label} ${id}`); seen.add(id); } }
uniq("hhId", ward.households.map((h) => h.hhId));
uniq("member id", ward.households.flatMap((h) => h.members.map((m) => m.id)));
uniq("visit id", ward.visits.map((v) => v.id));
uniq("portal id", ward.portalQueue.map((p) => p.id));
uniq("block case id", block.cases.map((c) => c.id));
uniq("block hhId", block.cases.map((c) => c.hhId));
uniq("worker id", block.workers.map((w) => w.id));

// ---- 4. Numeric hygiene ----
const numFields = ["weightKg", "muacCm", "hbGdl", "ageMonths", "daysAgo", "priorityOrder", "visitsToday", "portalEnteredToday"];
function numCheck(o, label) {
  for (const k of numFields) if (has(o, k) && o[k] !== null && typeof o[k] !== "number") fail("4 numbers", `${label}.${k} is ${typeof o[k]} (${JSON.stringify(o[k])})`);
}
ward.households.forEach((h) => { numCheck(h, h.hhId); h.members.forEach((m) => numCheck(m, m.id)); ["lat", "lng"].forEach((k) => typeof h.coords[k] !== "number" && fail("4 numbers", `${h.hhId}.coords.${k}`)); });
ward.visits.forEach((v) => numCheck(v, v.id));
block.cases.forEach((c) => numCheck(c, c.id));
block.workers.forEach((w) => numCheck(w, w.id));
// Weights ending in .0 / .5 are flagged by the app as digit heaping; keep them a minority.
const wts = ward.visits.map((v) => v.weightKg).filter((x) => typeof x === "number");
const heaped = wts.filter((x) => [0, 5].includes(Math.round((x * 10) % 10))).length;
if (heaped / wts.length > 0.35) fail("4 numbers", `digit heaping ${heaped}/${wts.length} weights end in .0/.5`);

// ---- 5. WHO plausibility (weight-for-age, -3SD .. +3SD, sex-specific) ----
// WHO Child Growth Standards weight-for-age, kg at -3SD / +3SD.
const WFA = {
  M: [[0, 2.1, 5.0], [1, 2.9, 6.6], [2, 3.8, 8.0], [3, 4.4, 9.0], [4, 4.9, 9.7], [6, 5.7, 10.9], [9, 6.6, 12.0], [12, 7.1, 13.3], [15, 7.6, 14.1], [18, 8.1, 14.8], [24, 9.0, 16.3], [36, 10.0, 19.7], [48, 11.2, 23.1], [60, 12.4, 26.6]],
  F: [[0, 2.0, 4.8], [1, 2.7, 6.2], [2, 3.4, 7.5], [3, 4.0, 8.5], [4, 4.4, 9.3], [6, 5.1, 10.6], [9, 5.9, 11.7], [12, 6.3, 12.8], [15, 6.9, 13.7], [18, 7.2, 14.4], [24, 8.1, 16.0], [36, 9.6, 20.2], [48, 10.9, 24.3], [60, 12.1, 28.2]]
};
function band(sex, months) {
  const t = WFA[sex] || WFA.F;
  for (let i = 1; i < t.length; i++) {
    if (months <= t[i][0]) {
      const [m0, lo0, hi0] = t[i - 1];
      const [m1, lo1, hi1] = t[i];
      const f = (months - m0) / (m1 - m0);
      return [lo0 + f * (lo1 - lo0), hi0 + f * (hi1 - hi0)];
    }
  }
  return [t[t.length - 1][1], t[t.length - 1][2]];
}
const plaus = [];
for (const h of ward.households) {
  for (const v of ward.visits.filter((x) => x.hhId === h.hhId && typeof x.weightKg === "number")) {
    const m = h.members.find((mm) => mm.shortName === v.memberName);
    if (!m || !m.dob) continue;
    const ageDaysAtVisit = (NOW - v.daysAgo * 86400000 - Date.parse(m.dob)) / 86400000;
    const months = Math.max(0, ageDaysAtVisit / 30.4375);
    let [lo, hi] = band(m.gender, months);
    const isLbwNewborn = months < 1 && v.flagSeverity === "red";
    if (isLbwNewborn) lo = 1.5; // declared LBW referral case
    const ok = v.weightKg >= lo - 0.05 && v.weightKg <= hi;
    plaus.push({ id: v.id, months: +months.toFixed(1), w: v.weightKg, lo: +lo.toFixed(1), hi: +hi.toFixed(1), ok });
    if (!ok) fail("5 WHO", `${v.id} ${m.gender} ${months.toFixed(1)}m weight ${v.weightKg} kg outside ${lo.toFixed(1)}-${hi.toFixed(1)}`);
  }
}
for (const v of ward.visits) {
  if (typeof v.muacCm === "number" && (v.muacCm < 9 || v.muacCm > 18)) fail("5 WHO", `${v.id} MUAC ${v.muacCm}`);
  if (typeof v.muacCm === "number" && v.muacCm < 11.5 && v.flagSeverity !== "red") fail("5 WHO", `${v.id} SAM MUAC not flagged red`);
  if (typeof v.hbGdl === "number" && (v.hbGdl < 5 || v.hbGdl > 16)) fail("5 WHO", `${v.id} Hb ${v.hbGdl}`);
  if (typeof v.hbGdl === "number" && v.hbGdl < 8 && v.flagSeverity !== "red" && v.daysAgo <= 29) fail("5 WHO", `${v.id} severe Hb not red`);
}
for (const c of block.cases) {
  if (typeof c.muacCm === "number" && c.muacCm < 11.5 && c.severity !== "red") fail("5 WHO", `${c.id} SAM not red`);
  if (typeof c.hbGdl === "number" && c.hbGdl < 8 && c.severity !== "red") fail("5 WHO", `${c.id} severe Hb not red`);
}

// ---- Triage: re-implements app.js household severity (30-day window) ----
const WIN = 30;
const SYNDROMIC = /fever|diarrh|dehydrat|convuls|severe|bleed/i;
const triage = { red: [], amber: [], green: [] };
for (const h of ward.households) {
  const vs = ward.visits.filter((v) => v.hhId === h.hhId).sort((a, b) => a.daysAgo - b.daysAgo);
  let sev = "green";
  let drops = 0;
  for (let i = 0; i < vs.length; i++) {
    const v = vs[i];
    const prev = vs[i + 1];
    if (v.daysAgo >= WIN) continue;
    if (prev && typeof v.weightKg === "number" && typeof prev.weightKg === "number") {
      if (Math.abs(prev.daysAgo - v.daysAgo) < 30 && Math.abs(v.weightKg - prev.weightKg) > 1.5) fail("triage", `${v.id} would be a WHO BIV jump`);
      if (v.weightKg < prev.weightKg) drops++;
    }
    const severeDrop = prev && typeof v.weightKg === "number" && typeof prev.weightKg === "number" && (prev.weightKg - v.weightKg) / prev.weightKg >= 0.05;
    if (v.flagSeverity === "red") sev = "red";
    else if (sev !== "red" && (v.flagSeverity === "amber" || severeDrop || drops >= 2 || SYNDROMIC.test(`${v.flagLabel} ${v.summary}`))) sev = "amber";
  }
  if (sev === "green" && h.members.some((m) => m.underweightWatch)) sev = "amber";
  triage[sev].push(h.hhId);
}
if (triage.red.length !== 3 || triage.amber.length !== 8 || triage.green.length !== 19) fail("triage", `village red/amber/green = ${triage.red.length}/${triage.amber.length}/${triage.green.length}, want 3/8/19`);
const bt = { red: 0, amber: 0, green: 0 };
for (const c of block.cases) bt[c.severity]++;
if (bt.red !== 3 || bt.amber !== 8 || bt.green !== 19) fail("triage", `block red/amber/green = ${bt.red}/${bt.amber}/${bt.green}, want 3/8/19`);
for (const v of ward.visits) if ((v.flagSeverity === "red" || v.flagSeverity === "amber") && v.daysAgo >= WIN) fail("triage", `${v.id} flagged but outside the 30-day window`);

// ---- Duplicate-name pairs ----
const heads = {};
for (const h of ward.households) (heads[h.headName] = heads[h.headName] || []).push(`${h.hhId} (${h.sahi})`);
const dupPairs = Object.entries(heads).filter(([, v]) => v.length > 1);
if (dupPairs.length !== 2) fail("dupes", `expected 2 duplicate head pairs, got ${dupPairs.length}`);
for (const [, v] of dupPairs) if (new Set(v.map((x) => x.split("(")[1])).size !== v.length) fail("dupes", `pair ${v} shares a Sahi`);

// ---- Dates: Oct-Nov 2026 when anchored to 30 Nov 2026 ----
for (const v of ward.visits) {
  const d = new Date(NOW - v.daysAgo * 86400000);
  if (d < new Date("2026-10-01") || d > new Date("2026-11-30T23:59:59+05:30")) fail("dates", `${v.id} on ${d.toISOString().slice(0, 10)}`);
}

// ---- Report ----
const report = {
  version: D.version,
  counts: { households: ward.households.length, bySahi, visits: ward.visits.length, portalQueue: ward.portalQueue.length, blockCases: block.cases.length, byGp, workers: block.workers.length, alerts: block.alerts.length },
  triageVillage: { red: triage.red, amber: triage.amber.length, green: triage.green.length },
  triageBlock: bt,
  duplicatePairs: Object.fromEntries(dupPairs),
  whoChecked: plaus.length,
  digitHeaping: `${heaped}/${wts.length}`,
  portalSchemes: ward.portalQueue.reduce((a, p) => ((a[p.scheme] = (a[p.scheme] || 0) + 1), a), {}),
  failures: fails
};
console.log(JSON.stringify(report, null, 1));
process.exit(fails.length ? 1 : 0);
