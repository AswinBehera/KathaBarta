/*
 * KathaBarta demo dataset: Keranga Ward 4 (village view) + Khordha Block
 * (supervisor view). Synthetic: every person, household and ID is invented.
 *
 * Loaded before app.js. It touches nothing on its own; app.js calls
 * window.KB_DEMO_DATA.buildWard(now) / .buildBlock(now) and writes the
 * result into the kb_demo IndexedDB only. kb_live is never seeded.
 *
 * Shape notes (schema audited against app.js on 2026-11-30):
 * - Households, members and visits carry every field the ward list,
 *   household card, history, map, priority list, Mamata Diwas sheet,
 *   supervisor alerts, worker register, block export and portal list read.
 * - Numbers are plain numbers (weightKg, muacCm, hbGdl); null means "not
 *   measured on this visit". Units live only in display strings.
 * - Dates are relative (daysAgo / days before `now`), so "X days ago"
 *   badges stay right on any demo day. Anchored to 30 Nov 2026 they fall
 *   in October-November 2026.
 * - summaryOdia / flagLabelOdia are natural spoken Odia; app.js falls back
 *   to machine-localising the English when they are absent.
 *
 * Triage (both cohorts): 3 red / 8 amber / 19 green, after NFHS-5 rural
 * Odisha prevalence. Vitals were checked against WHO growth references for
 * age (see scripts in audit/demo-data-check.mjs).
 *
 * SHOWCASE SLOTS: five households are marked "SHOWCASE SLOT" below. Three
 * are already used by the scripted demo samples (V1-V3); two are reserved
 * for scenarios still to be written. Tag them there; the base data is
 * deliberately ordinary.
 */
(function (root) {
  "use strict";

  const VERSION = "keranga-w4-2026-11-30.3";
  const DAY_MS = 86400000;

  const VILLAGE = {
    nameEn: "Keranga",
    nameOr: "କେରଙ୍ଗ",
    wardEn: "Ward 4",
    wardOr: "ୱାର୍ଡ ୪",
    blockEn: "Khordha",
    blockOr: "ଖୋର୍ଦ୍ଧା",
    referralEn: "CHC Khordha · 6 km",
    referralOr: "CHC ଖୋର୍ଦ୍ଧା · ୬ କି.ମି."
  };

  // Sahi centres. Households sit on a ring 80-150 m out (the authored
  // radii x RING_SCALE), so the middle of each Sahi, where the map draws
  // its label, stays clear, and hamlets read as hamlets, not one cluster.
  const SAHIS = {
    UPAR: { en: "Upar Sahi", or: "ଉପର ସାହି", lat: 20.1846, lng: 85.6142 },
    TALA: { en: "Tala Sahi", or: "ତଳ ସାହି", lat: 20.1806, lng: 85.6191 },
    BHOI: { en: "Bhoi Sahi", or: "ଭୋଇ ସାହି", lat: 20.1812, lng: 85.6127 }
  };
  const RING_SCALE = 1.6;

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------
  const ODIA_DIGITS = "୦୧୨୩୪୫୬୭୮୯";
  const od = (v) => String(v).replace(/[0-9]/g, (d) => ODIA_DIGITS[+d]);

  function ringCoords(sahiKey, angleDeg, radiusM) {
    const c = SAHIS[sahiKey];
    const t = (angleDeg * Math.PI) / 180;
    radiusM *= RING_SCALE;
    return {
      lat: +(c.lat + (radiusM * Math.cos(t)) / 110950).toFixed(6),
      lng: +(c.lng + (radiusM * Math.sin(t)) / 104400).toFixed(6)
    };
  }

  function ageLabelFromDays(days) {
    if (days < 31) return `${days}d`;
    const months = Math.floor(days / 30.4375);
    if (months < 24) return `${months}m`;
    return `${Math.floor(days / 365.25)}y`;
  }

  // ---------------------------------------------------------------------
  // VILLAGE COHORT · Keranga Ward 4 · 30 households
  // Compact records; expandWard() turns them into the app.js schema.
  //
  // member: [relation, gender, [fullEn, fullOr], [shortEn, shortOr], age, extra]
  //   age: { y } for adults, { d } (days old) for children
  //   extra: weightKg, muacCm, hbGdl, immunisation, statusNote,
  //          underweightWatch, preg: { months, stage, progress, anc },
  //          deliveredDaysAgo, motherOf (index of child)
  // visit: [daysAgo, memberShort, { w, muac, hb, imm, anc, en, or, note,
  //          noteOr, flag: [severity, labelEn, labelOr], alert: [or, en] }]
  // ---------------------------------------------------------------------
  const G = "green";
  const A = "amber";
  const R = "red";

  const WARD = [
    // ============================== UPAR SAHI (12) ==============================

    // SHOWCASE SLOT 1 · used by demo sample V1 (and V1 Midway, which leaves
    // the Sahi unsaid so the two Ramesh Balia households must be told apart).
    {
      sahi: "UPAR", n: 1, ring: [300, 70],
      head: ["Ramesh Balia", "ରମେଶ ବାଲିଆ"],
      note: "Wife Mamata 5m pregnant (Td-2 & IFA due); Mili 8m (7.9 kg)",
      remind: ["Mamata, 5 months: check Td-2 and IFA tablets", "ମନେରଖନ୍ତୁ: ମମତା (୫ ମାସ) — Td-2 ଟିକା ଓ IFA ବଟିକା ଯାଞ୍ଚ କରନ୍ତୁ।"],
      priority: { order: 4, en: "Ramesh Balia — Td-2 & IFA due", or: "ରମେଶ ବାଲିଆ — Td-2 ଓ IFA ବାକି", subEn: "Upar Sahi · Mamata 5 months pregnant", subOr: "ଉପର ସାହି · ମମତା ୫ ମାସ ଗର୍ଭବତୀ" },
      members: [
        ["Wife", "F", ["Mamata Balia", "ମମତା ବାଲିଆ"], ["Mamata", "ମମତା"], { y: 25 }, { preg: { months: 5, stage: 1, progress: "due", anc: "Td-1 given; Td-2 and IFA due" } }],
        ["Son", "M", ["Rinku Balia", "ରିଙ୍କୁ ବାଲିଆ"], ["Rinku", "ରିଙ୍କୁ"], { d: 1077 }, { weightKg: 13.2 }],
        ["Daughter", "F", ["Mili Balia", "ମିଲି ବାଲିଆ"], ["Mili", "ମିଲି"], { d: 245 }, { weightKg: 7.9, muacCm: 13.4, immunisation: "Penta-3, OPV-3" }]
      ],
      visits: [
        [14, "Mili", { w: 7.9, muac: 13.4, imm: "OPV-3, Penta-3", anc: "Mamata 5m · Td-1 given; Td-2 & IFA due", en: "Mili weight 7.9 kg; Mamata Td-1 done, Td-2 and IFA due next", or: "ମିଲିର ଓଜନ ୭.୯ କିଲୋ; ମମତାଙ୍କ Td-୧ ହେଲା, Td-୨ ଓ IFA ବାକି", note: "Routine doorstep visit", noteOr: "ସାଧାରଣ ଘର ଭେଟ" }],
        [42, "Mili", { w: 7.4, anc: "Mamata 4m · ANC registered", en: "Mili 7.4 kg; Mamata's pregnancy registered, MCP card given", or: "ମିଲି ୭.୪ କିଲୋ; ମମତାଙ୍କ ଗର୍ଭ ପଞ୍ଜୀକରଣ ହେଲା, MCP କାର୍ଡ ଦିଆଗଲା", note: "VHND day", noteOr: "VHND ଦିନ" }]
      ],
      portal: [
        { member: "Mamata", scheme: "MAMATA-PMMVY", milestone: ["1st instalment · pregnancy registered + ANC-1", "ପ୍ରଥମ କିସ୍ତି · ଗର୍ଭ ପଞ୍ଜୀକରଣ + ANC-୧"], status: "pending_entry" },
        { member: "Rinku", scheme: "POSHAN Tracker", milestone: ["Move to Children 3y–6y · pre-school at the AWC", "ଶିଶୁ ୩–୬ ବର୍ଷକୁ ବଦଳ · ଅଙ୍ଗନୱାଡ଼ି ପାଠଶାଳା"], status: "due_soon" }
      ]
    },

    // SHOWCASE SLOT 2 · used by demo sample V3 (MUAC 30 cm, a slip of the
    // tape that the WHO plausibility check should catch).
    {
      sahi: "UPAR", n: 2, ring: [20, 62],
      head: ["Bijay Pradhan", "ବିଜୟ ପ୍ରଧାନ"],
      note: "Puja 2y (9.8 kg, MUAC 13.8 cm) · growing steadily",
      remind: ["Puja, 2 years: next weight and MUAC on Mamata Diwas", "ମନେରଖନ୍ତୁ: ପୂଜା (୨ ବର୍ଷ) — ମମତା ଦିବସରେ ଓଜନ ଓ MUAC ମାପନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Gitanjali Pradhan", "ଗୀତାଞ୍ଜଳି ପ୍ରଧାନ"], ["Gitanjali", "ଗୀତାଞ୍ଜଳି"], { y: 29 }, {}],
        ["Daughter", "F", ["Puja Pradhan", "ପୂଜା ପ୍ରଧାନ"], ["Puja", "ପୂଜା"], { d: 770 }, { weightKg: 9.8, muacCm: 13.8 }]
      ],
      visits: [
        [15, "Puja", { w: 9.8, muac: 13.8, en: "Puja 9.8 kg, MUAC 13.8 cm; eating well, growth on track", or: "ପୂଜା ୯.୮ କିଲୋ, MUAC ୧୩.୮ ସେମି; ଭଲ ଖାଉଛି, ବଢ଼ୁଛି", note: "Growth monitoring", noteOr: "ବୃଦ୍ଧି ମାପ" }],
        [46, "Puja", { w: 9.6, muac: 13.7, en: "Puja 9.6 kg; Chhatua packet given for the month", or: "ପୂଜା ୯.୬ କିଲୋ; ମାସର ଛତୁଆ ପ୍ୟାକେଟ ଦିଆଗଲା", note: "THR day", noteOr: "ଛତୁଆ ଦିନ" }]
      ]
    },

    // RED · severe anaemia in pregnancy
    {
      sahi: "UPAR", n: 3, ring: [70, 78],
      head: ["Kanhu Jena", "କାହ୍ନୁ ଜେନା"],
      note: "Rashmita 8m pregnant · Hb 7.4 g/dL · CHC delivery plan",
      remind: ["Rashmita, 8 months: Hb 7.4 — confirm CHC Khordha referral and 102 number", "ମନେରଖନ୍ତୁ: ରଶ୍ମିତା (୮ ମାସ) — Hb ୭.୪, CHC ଖୋର୍ଦ୍ଧା ରେଫର୍ ଓ ୧୦୨ ନମ୍ବର ନିଶ୍ଚିତ କରନ୍ତୁ।"],
      priority: { order: 2, en: "Kanhu Jena — 8m pregnant, Hb 7.4", or: "କାହ୍ନୁ ଜେନା — ୮ ମାସ ଗର୍ଭବତୀ, Hb ୭.୪", subEn: "Upar Sahi · Rashmita · CHC referral today", subOr: "ଉପର ସାହି · ରଶ୍ମିତା · ଆଜି CHC ରେଫର୍" },
      members: [
        ["Wife", "F", ["Rashmita Jena", "ରଶ୍ମିତା ଜେନା"], ["Rashmita", "ରଶ୍ମିତା"], { y: 22 }, { hbGdl: 7.4, preg: { months: 8, stage: 1, progress: "done", anc: "ANC-3 done; Hb 7.4 g/dL, referred" } }],
        ["Mother", "F", ["Sabitri Jena", "ସାବିତ୍ରୀ ଜେନା"], ["Sabitri", "ସାବିତ୍ରୀ"], { y: 54 }, {}]
      ],
      visits: [
        [2, "Rashmita", { hb: 7.4, imm: "IFA 2 tablets daily", anc: "8m pregnant · Hb 7.4 g/dL · CHC delivery plan", en: "Hb 7.4 g/dL, breathless and tired; refer CHC Khordha today, 102 briefed", or: "Hb ୭.୪, ଧଇଁସଇଁ ଓ ଦୁର୍ବଳ ଲାଗୁଛି; ଆଜି CHC ଖୋର୍ଦ୍ଧା ପଠାନ୍ତୁ, ୧୦୨ କୁହାଗଲା", note: "Family agreed to go today", noteOr: "ପରିବାର ଆଜି ଯିବାକୁ ରାଜି", flag: [R, "Severe anaemia (Hb 7.4 g/dL) · Refer now", "ଅତି କମ୍ ରକ୍ତ (Hb ୭.୪) · ଏବେ ରେଫର୍"], alert: ["ରଶ୍ମିତା (୮ ମାସ ଗର୍ଭବତୀ) · Hb ୭.୪ (ରେଫର୍ କରନ୍ତୁ)", "Rashmita Jena (ANC 8m) · Hb 7.4 g/dL (severe anaemia)"] }],
        [33, "Rashmita", { hb: 8.9, imm: "Td-2 given", anc: "7m pregnant · ANC-3", en: "ANC-3 at sub-centre, Hb 8.9; IFA doubled, iron-rich food advised", or: "ଉପକେନ୍ଦ୍ରରେ ANC-୩, Hb ୮.୯; IFA ଦୁଇଟା, ଶାଗ-ଡାଲି ଖାଇବାକୁ କୁହାଗଲା", note: "Td-2 given", noteOr: "Td-୨ ଦିଆଗଲା" }]
      ]
    },

    // GREEN · HBNC day 14
    {
      sahi: "UPAR", n: 4, ring: [120, 58],
      head: ["Debasis Mohanty", "ଦେବାଶିଷ ମହାନ୍ତି"],
      note: "Newborn Pihu, day 14 · 3.2 kg, feeding well",
      remind: ["Pihu, 14 days: next HBNC visit on day 21", "ମନେରଖନ୍ତୁ: ପିହୁ (୧୪ ଦିନ) — ପରବର୍ତ୍ତୀ HBNC ଭେଟ ୨୧ ଦିନରେ।"],
      members: [
        ["Wife", "F", ["Lipsa Mohanty", "ଲିପ୍ସା ମହାନ୍ତି"], ["Lipsa", "ଲିପ୍ସା"], { y: 24 }, { deliveredDaysAgo: 14, preg: null, mamata: { stage: 2, progress: "due" } }],
        ["Daughter", "F", ["Pihu Mohanty", "ପିହୁ ମହାନ୍ତି"], ["Pihu", "ପିହୁ"], { d: 14 }, { weightKg: 3.2, immunisation: "BCG, OPV-0, Hep-B", motherOf: true }]
      ],
      visits: [
        [0, "Pihu", { w: 3.2, imm: "BCG, OPV-0, Hep-B done", en: "HBNC day 14: Pihu 3.2 kg, breastfeeding well, cord dry", or: "HBNC ୧୪ ଦିନ: ପିହୁ ୩.୨ କିଲୋ, ଭଲ ମା'କ୍ଷୀର ପିଉଛି, ନାଭି ଶୁଖିଲା", note: "No danger signs", noteOr: "କୌଣସି ବିପଦ ଲକ୍ଷଣ ନାହିଁ" }],
        [7, "Pihu", { w: 2.96, en: "HBNC day 7: Pihu 2.96 kg, warm, sucking well", or: "HBNC ୭ ଦିନ: ପିହୁ ୨.୯୬ କିଲୋ, ଦେହ ଗରମ, ଭଲ ଚୁଷୁଛି", note: "Kangaroo care shown", noteOr: "କଙ୍ଗାରୁ ଯତ୍ନ ଦେଖାଗଲା" }],
        [11, "Pihu", { w: 2.81, en: "HBNC day 3: Pihu 2.81 kg (birth 2.9 kg), normal first-week dip", or: "HBNC ୩ ଦିନ: ପିହୁ ୨.୮୧ କିଲୋ (ଜନ୍ମ ୨.୯), ପ୍ରଥମ ସପ୍ତାହର ସାଧାରଣ କମ୍", note: "Home delivery check", noteOr: "ଘର ଯାଞ୍ଚ" }]
      ],
      portal: [{ member: "Lipsa", scheme: "MAMATA-PMMVY", milestone: ["2nd instalment · birth registered, 14-week vaccines pending", "ଦ୍ୱିତୀୟ କିସ୍ତି · ଜନ୍ମ ପଞ୍ଜୀକରଣ ହେଲା, ୧୪ ସପ୍ତାହ ଟିକା ବାକି"], status: "pending_entry" }]
    },

    // AMBER · MAM child
    {
      sahi: "UPAR", n: 5, ring: [170, 85],
      head: ["Sanjay Swain", "ସଞ୍ଜୟ ସ୍ୱାଇଁ"],
      note: "Gudu 14m · MUAC 12.1 cm (MAM) · on THR",
      remind: ["Gudu, 14 months: MUAC 12.1 — weigh again in 2 weeks, check Chhatua is eaten", "ମନେରଖନ୍ତୁ: ଗୁଡୁ (୧୪ ମାସ) — MUAC ୧୨.୧, ୨ ସପ୍ତାହରେ ପୁଣି ମାପନ୍ତୁ, ଛତୁଆ ଖାଉଛି କି ଦେଖନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Priyanka Swain", "ପ୍ରିୟଙ୍କା ସ୍ୱାଇଁ"], ["Priyanka", "ପ୍ରିୟଙ୍କା"], { y: 23 }, {}],
        ["Son", "M", ["Gudu Swain", "ଗୁଡୁ ସ୍ୱାଇଁ"], ["Gudu", "ଗୁଡୁ"], { d: 428 }, { weightKg: 7.9, muacCm: 12.1, statusNote: "MAM — watch" }]
      ],
      visits: [
        [9, "Gudu", { w: 7.9, muac: 12.1, en: "Gudu 7.9 kg, MUAC 12.1 cm (MAM); extra Chhatua and egg advised", or: "ଗୁଡୁ ୭.୯ କିଲୋ, MUAC ୧୨.୧ (ମଧ୍ୟମ ଅପପୁଷ୍ଟି); ଅଧିକ ଛତୁଆ ଓ ଅଣ୍ଡା କୁହାଗଲା", note: "Recheck in 2 weeks", noteOr: "୨ ସପ୍ତାହରେ ପୁଣି ଦେଖନ୍ତୁ", flag: [A, "MAM (MUAC 12.1 cm) · Watch", "ମଧ୍ୟମ ଅପପୁଷ୍ଟି (MUAC ୧୨.୧) · ନଜର"], alert: ["ଗୁଡୁ (୧୪ ମାସ) · MUAC ୧୨.୧ — ମଧ୍ୟମ ଅପପୁଷ୍ଟି", "Gudu Swain (14m) · MUAC 12.1 cm (MAM)"] }],
        [40, "Gudu", { w: 7.8, muac: 12.3, en: "Gudu 7.8 kg, MUAC 12.3 cm; feeding counselling done", or: "ଗୁଡୁ ୭.୮ କିଲୋ, MUAC ୧୨.୩; ଖାଇବା ବିଷୟରେ ବୁଝାଗଲା", note: "AWC enrolment", noteOr: "ଅଙ୍ଗନୱାଡ଼ି ପଞ୍ଜୀକରଣ" }]
      ]
    },

    // GREEN · routine ANC, newly in 2nd trimester
    {
      sahi: "UPAR", n: 6, ring: [215, 64],
      head: ["Prasanta Biswal", "ପ୍ରଶାନ୍ତ ବିଶ୍ୱାଳ"],
      note: "Sujata 4m pregnant · ANC-1 done, IFA 60 given",
      remind: ["Sujata, 4 months: send MCP card copy for MAMATA", "ମନେରଖନ୍ତୁ: ସୁଜାତା (୪ ମାସ) — ମମତା ପାଇଁ MCP କାର୍ଡ କପି ଦରକାର।"],
      members: [
        ["Wife", "F", ["Sujata Biswal", "ସୁଜାତା ବିଶ୍ୱାଳ"], ["Sujata", "ସୁଜାତା"], { y: 21 }, { preg: { months: 4, stage: 1, progress: "due", anc: "ANC-1 done; Td-1 given; IFA 60" } }]
      ],
      visits: [
        [10, "Sujata", { imm: "Td-1 given", anc: "4m pregnant · ANC-1 · BP 112/72", en: "ANC-1 done, BP 112/72, Td-1 given; 60 IFA tablets handed over", or: "ANC-୧ ହେଲା, BP ୧୧୨/୭୨, Td-୧ ଦିଆଗଲା; ୬୦ଟି IFA ବଟିକା ଦିଆଗଲା", note: "First pregnancy", noteOr: "ପ୍ରଥମ ଗର୍ଭ" }],
        [38, "Sujata", { anc: "3m pregnant · registered", en: "Pregnancy registered, MCP card issued; folic acid started", or: "ଗର୍ଭ ପଞ୍ଜୀକରଣ, MCP କାର୍ଡ ମିଳିଲା; ଫୋଲିକ୍ ଏସିଡ୍ ଆରମ୍ଭ", note: "Registration", noteOr: "ପଞ୍ଜୀକରଣ" }]
      ],
      portal: [{ member: "Sujata", scheme: "MAMATA-PMMVY", milestone: ["1st instalment · registration + ANC-1", "ପ୍ରଥମ କିସ୍ତି · ପଞ୍ଜୀକରଣ + ANC-୧"], status: "docs_awaited", statusNote: ["MCP card copy", "MCP କାର୍ଡ କପି"] }]
    },

    // GREEN · HBYC 9 months
    {
      sahi: "UPAR", n: 7, ring: [255, 90],
      head: ["Manas Rout", "ମାନସ ରାଉତ"],
      note: "Chinu 9m (8.6 kg) · MR-1 and Vitamin A given",
      remind: ["Chinu, 9 months: HBYC 12-month visit due in 3 months", "ମନେରଖନ୍ତୁ: ଚିନୁ (୯ ମାସ) — ୧୨ ମାସ HBYC ଭେଟ ୩ ମାସ ପରେ।"],
      members: [
        ["Wife", "F", ["Rojalin Rout", "ରୋଜାଲିନ୍ ରାଉତ"], ["Rojalin", "ରୋଜାଲିନ୍"], { y: 26 }, {}],
        ["Son", "M", ["Chinu Rout", "ଚିନୁ ରାଉତ"], ["Chinu", "ଚିନୁ"], { d: 276 }, { weightKg: 8.6, muacCm: 13.9, immunisation: "MR-1, Vitamin A" }]
      ],
      visits: [
        [6, "Chinu", { w: 8.6, muac: 13.9, imm: "MR-1, Vitamin A", en: "HBYC 9 months: Chinu 8.6 kg, sitting and crawling; MR-1 done", or: "HBYC ୯ ମାସ: ଚିନୁ ୮.୬ କିଲୋ, ବସୁଛି ଓ ଗୁରୁଣ୍ଡୁଛି; MR-୧ ହେଲା", note: "Wednesday session", noteOr: "ବୁଧବାର ଟିକା" }],
        [36, "Chinu", { w: 8.1, en: "Chinu 8.1 kg; khichdi and mashed dal started", or: "ଚିନୁ ୮.୧ କିଲୋ; ଖେଚୁଡ଼ି ଓ ଚକଟା ଡାଲି ଆରମ୍ଭ", note: "Complementary feeding", noteOr: "ଉପର ଖାଦ୍ୟ" }]
      ]
    },

    // AMBER · Penta-3 missed; crosses into 6m-3y soon
    {
      sahi: "UPAR", n: 8, ring: [345, 52],
      head: ["Bhagaban Lenka", "ଭଗବାନ ଲେଙ୍କା"],
      note: "Silu 5m · Penta-3 missed · 6.6 kg",
      remind: ["Silu, 5 months: Penta-3 overdue — bring her on Wednesday", "ମନେରଖନ୍ତୁ: ସିଲୁ (୫ ମାସ) — Penta-୩ ବାକି, ବୁଧବାର ଆଣନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Mamina Lenka", "ମମିନା ଲେଙ୍କା"], ["Mamina", "ମମିନା"], { y: 27 }, { mamata: { stage: 2, progress: "done" } }],
        ["Daughter", "F", ["Silu Lenka", "ସିଲୁ ଲେଙ୍କା"], ["Silu", "ସିଲୁ"], { d: 170 }, { weightKg: 6.6, immunisation: "Penta-2, OPV-2", motherOf: true }]
      ],
      visits: [
        [17, "Silu", { w: 6.6, imm: "Penta-3 overdue", en: "Silu 6.6 kg; Penta-3 missed at 14 weeks, family was away", or: "ସିଲୁ ୬.୬ କିଲୋ; ୧୪ ସପ୍ତାହର Penta-୩ ବାକି, ପରିବାର ବାହାରେ ଥିଲେ", note: "Bring to Wednesday session", noteOr: "ବୁଧବାର ଟିକାକୁ ଆଣନ୍ତୁ", flag: [A, "Penta-3 missed · Catch up", "Penta-୩ ବାକି · ପୂରଣ କରନ୍ତୁ"], alert: ["ସିଲୁ (୫ ମାସ) · Penta-୩ ବାକି", "Silu Lenka (5m) · Penta-3 missed"] }]
      ],
      portal: [{ member: "Silu", scheme: "POSHAN Tracker", milestone: ["Move to Children 6m–3y · start Chhatua (THR)", "ଶିଶୁ ୬ ମାସ–୩ ବର୍ଷକୁ ବଦଳ · ଛତୁଆ ଆରମ୍ଭ"], status: "due_soon" }]
    },

    // GREEN · ANC-3, first instalment already paid
    {
      sahi: "UPAR", n: 9, ring: [40, 92],
      head: ["Sarat Sahu", "ଶରତ ସାହୁ"],
      note: "Kabita 7m pregnant · ANC-3 done, Td-2 given",
      remind: ["Kabita, 7 months: plan delivery at CHC Khordha", "ମନେରଖନ୍ତୁ: କବିତା (୭ ମାସ) — CHC ଖୋର୍ଦ୍ଧାରେ ପ୍ରସବ ଯୋଜନା।"],
      members: [
        ["Daughter-in-law", "F", ["Kabita Sahu", "କବିତା ସାହୁ"], ["Kabita", "କବିତା"], { y: 24 }, { hbGdl: 11.2, preg: { months: 7, stage: 1, progress: "done", anc: "ANC-3 done; Td-2 given; IFA 90" } }],
        ["Wife", "F", ["Kalyani Sahu", "କଲ୍ୟାଣୀ ସାହୁ"], ["Kalyani", "କଲ୍ୟାଣୀ"], { y: 52 }, {}]
      ],
      visits: [
        [12, "Kabita", { hb: 11.2, imm: "Td-2 given", anc: "7m pregnant · ANC-3 · Hb 11.2", en: "ANC-3: Hb 11.2, BP 118/76, baby moving well; 90 IFA and calcium given", or: "ANC-୩: Hb ୧୧.୨, BP ୧୧୮/୭୬, ଶିଶୁ ଭଲ ହଲୁଛି; ୯୦ IFA ଓ କ୍ୟାଲସିୟମ ଦିଆଗଲା", note: "Birth plan discussed", noteOr: "ପ୍ରସବ ଯୋଜନା କଥା ହେଲା" }],
        [44, "Kabita", { anc: "6m pregnant · ANC-2", en: "ANC-2 done; MAMATA first instalment received", or: "ANC-୨ ହେଲା; ମମତା ପ୍ରଥମ କିସ୍ତି ମିଳିଗଲା", note: "Bank SMS seen", noteOr: "ବ୍ୟାଙ୍କ SMS ଦେଖାଗଲା" }]
      ]
    },

    // GREEN · two children, one weighed per visit
    {
      sahi: "UPAR", n: 10, ring: [140, 95],
      head: ["Ganesh Patra", "ଗଣେଶ ପାତ୍ର"],
      note: "Papu 4y (15.2 kg) and Kuni 2y · both on track",
      remind: ["Papu, 4 years: keep him coming to the AWC pre-school", "ମନେରଖନ୍ତୁ: ପାପୁ (୪ ବର୍ଷ) — ଅଙ୍ଗନୱାଡ଼ି ପାଠଶାଳାକୁ ନିୟମିତ ପଠାନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Kalpana Patra", "କଳ୍ପନା ପାତ୍ର"], ["Kalpana", "କଳ୍ପନା"], { y: 30 }, {}],
        ["Son", "M", ["Papu Patra", "ପାପୁ ପାତ୍ର"], ["Papu", "ପାପୁ"], { d: 1488 }, { weightKg: 15.2 }],
        ["Daughter", "F", ["Kuni Patra", "କୁନି ପାତ୍ର"], ["Kuni", "କୁନି"], { d: 812 }, { weightKg: 11.4 }]
      ],
      visits: [
        [12, "Papu", { w: 15.2, en: "Papu 15.2 kg, active, attends AWC daily; Albendazole given", or: "ପାପୁ ୧୫.୨ କିଲୋ, ଚଞ୍ଚଳ, ରୋଜ ଅଙ୍ଗନୱାଡ଼ି ଯାଉଛି; ଆଲବେଣ୍ଡାଜୋଲ୍ ଦିଆଗଲା", note: "Deworming", noteOr: "କୃମି ଔଷଧ" }],
        [44, "Kuni", { w: 11.4, en: "Kuni 11.4 kg; Chhatua packets for both children", or: "କୁନି ୧୧.୪ କିଲୋ; ଦୁହିଁଙ୍କ ପାଇଁ ଛତୁଆ ପ୍ୟାକେଟ", note: "THR day", noteOr: "ଛତୁଆ ଦିନ" }]
      ]
    },

    // GREEN · Penta-3 on time, mother lactating (2nd instalment ready)
    {
      sahi: "UPAR", n: 11, ring: [95, 50],
      head: ["Pabitra Barik", "ପବିତ୍ର ବାରିକ"],
      note: "Litu 4m (6.4 kg) · Penta-3 done at 14 weeks",
      remind: ["Litu, 4 months: exclusive breastfeeding till 6 months", "ମନେରଖନ୍ତୁ: ଲିଟୁ (୪ ମାସ) — ୬ ମାସ ଯାଏଁ କେବଳ ମା'କ୍ଷୀର।"],
      members: [
        ["Wife", "F", ["Manasi Barik", "ମାନସୀ ବାରିକ"], ["Manasi", "ମାନସୀ"], { y: 25 }, { mamata: { stage: 2, progress: "due" } }],
        ["Son", "M", ["Litu Barik", "ଲିଟୁ ବାରିକ"], ["Litu", "ଲିଟୁ"], { d: 122 }, { weightKg: 6.4, immunisation: "Penta-3, OPV-3, Rota-3", motherOf: true }]
      ],
      visits: [
        [21, "Litu", { w: 6.4, imm: "Penta-3, OPV-3, Rota-3", en: "Litu 6.4 kg; 14-week vaccines complete, only breastmilk", or: "ଲିଟୁ ୬.୪ କିଲୋ; ୧୪ ସପ୍ତାହ ଟିକା ପୂରା, କେବଳ ମା'କ୍ଷୀର", note: "HBYC 3 months", noteOr: "HBYC ୩ ମାସ" }],
        [52, "Litu", { w: 5.3, imm: "Penta-2", en: "Litu 5.3 kg; Penta-2 given, mother eating well", or: "ଲିଟୁ ୫.୩ କିଲୋ; Penta-୨ ଦିଆଗଲା, ମା' ଭଲ ଖାଉଛନ୍ତି", note: "Wednesday session", noteOr: "ବୁଧବାର ଟିକା" }]
      ],
      portal: [{ member: "Manasi", scheme: "MAMATA-PMMVY", milestone: ["2nd instalment · 14-week vaccines complete", "ଦ୍ୱିତୀୟ କିସ୍ତି · ୧୪ ସପ୍ତାହ ଟିକା ପୂରା"], status: "ready" }]
    },

    // GREEN · pre-schooler + adolescent girl on WIFS
    {
      sahi: "UPAR", n: 12, ring: [190, 55],
      head: ["Trilochan Mallick", "ତ୍ରିଲୋଚନ ମଲ୍ଲିକ"],
      note: "Somu 3y (13.1 kg) · Lipi 16y on weekly IFA",
      remind: ["Lipi, 16 years: weekly blue IFA tablet every Monday", "ମନେରଖନ୍ତୁ: ଲିପି (୧୬ ବର୍ଷ) — ସୋମବାର ନୀଳ IFA ବଟିକା।"],
      members: [
        ["Wife", "F", ["Basanti Mallick", "ବସନ୍ତୀ ମଲ୍ଲିକ"], ["Basanti", "ବସନ୍ତୀ"], { y: 38 }, {}],
        ["Daughter", "F", ["Lipi Mallick", "ଲିପି ମଲ୍ଲିକ"], ["Lipi", "ଲିପି"], { y: 16 }, {}],
        ["Grandson", "M", ["Somu Mallick", "ସୋମୁ ମଲ୍ଲିକ"], ["Somu", "ସୋମୁ"], { d: 1155 }, { weightKg: 13.1 }]
      ],
      visits: [
        [20, "Somu", { w: 13.1, en: "Somu 13.1 kg, talking in sentences; Lipi got 4 weekly IFA", or: "ସୋମୁ ୧୩.୧ କିଲୋ, ପୂରା ବାକ୍ୟ କହୁଛି; ଲିପିକୁ ୪ଟି ସାପ୍ତାହିକ IFA", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }],
        [50, "Somu", { w: 12.8, en: "Somu 12.8 kg; hand-washing shown to the family", or: "ସୋମୁ ୧୨.୮ କିଲୋ; ପରିବାରକୁ ହାତ ଧୋଇବା ଦେଖାଗଲା", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    },

    // ============================== TALA SAHI (11) ==============================

    // Duplicate head name with HH-UPAR-001 (Sahi disambiguation).
    {
      sahi: "TALA", n: 1, ring: [300, 60],
      head: ["Ramesh Balia", "ରମେଶ ବାଲିଆ"],
      note: "Wife Sabita; Bapun 2y (11.4 kg)",
      remind: ["Bapun, 2 years: routine weight check next month", "ମନେରଖନ୍ତୁ: ବାପୁନ (୨ ବର୍ଷ) — ଆସନ୍ତା ମାସରେ ଓଜନ ମାପନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Sabita Balia", "ସବିତା ବାଲିଆ"], ["Sabita", "ସବିତା"], { y: 27 }, {}],
        ["Son", "M", ["Bapun Balia", "ବାପୁନ ବାଲିଆ"], ["Bapun", "ବାପୁନ"], { d: 790 }, { weightKg: 11.4, muacCm: 14.2 }]
      ],
      visits: [
        [18, "Bapun", { w: 11.4, muac: 14.2, imm: "Vitamin A", en: "Bapun 11.4 kg, MUAC 14.2 cm; Vitamin A dose given", or: "ବାପୁନ ୧୧.୪ କିଲୋ, MUAC ୧୪.୨; ଭିଟାମିନ୍ A ଦିଆଗଲା", note: "Tala Sahi round", noteOr: "ତଳ ସାହି ବୁଲା" }],
        [51, "Bapun", { w: 11.1, muac: 14.0, en: "Bapun 11.1 kg; eats with the family now", or: "ବାପୁନ ୧୧.୧ କିଲୋ; ଏବେ ପରିବାର ସହ ଖାଉଛି", note: "Routine check", noteOr: "ସାଧାରଣ ଯାଞ୍ଚ" }]
      ]
    },

    // SHOWCASE SLOT 3 · used by demo sample V2 (self-correction: "6 kilo...
    // no, 6.2"), falling weight.
    {
      sahi: "TALA", n: 2, ring: [20, 72],
      head: ["Sabita Nayak", "ସବିତା ନାୟକ"],
      note: "Pinky 1y (6.5 kg) · underweight — watch",
      remind: ["Pinky, 1 year: underweight — watch; tell the ANM", "ମନେରଖନ୍ତୁ: ପିଙ୍କି (୧ ବର୍ଷ) — କମ୍ ଓଜନ ନଜରରେ, ANM ଙ୍କୁ ଜଣାନ୍ତୁ।"],
      members: [
        ["Daughter", "F", ["Pinky Nayak", "ପିଙ୍କି ନାୟକ"], ["Pinky", "ପିଙ୍କି"], { d: 366 }, { weightKg: 6.5, muacCm: 12.1, underweightWatch: true, statusNote: "Underweight — watch" }],
        ["Head", "F", ["Sabita Nayak", "ସବିତା ନାୟକ"], ["Sabita", "ସବିତା"], { y: 24 }, {}]
      ],
      visits: [
        [12, "Pinky", { w: 6.5, muac: 12.1, en: "Pinky 6.5 kg, MUAC 12.1 cm; slipping, energy-dense food advised", or: "ପିଙ୍କି ୬.୫ କିଲୋ, MUAC ୧୨.୧; ଓଜନ କମୁଛି, ଘିଅ-ଛତୁଆ ଲଡ଼ୁ କୁହାଗଲା", note: "Follow up in 2 weeks", noteOr: "୨ ସପ୍ତାହରେ ପୁଣି ଦେଖନ୍ତୁ", flag: [A, "Underweight — watch", "କମ୍ ଓଜନ — ନଜର"], alert: ["ପିଙ୍କି (୧ ବର୍ଷ) · ୬.୫ କିଲୋ — କମ୍ ଓଜନ", "Pinky Nayak (1y) · 6.5 kg — underweight, watch"] }],
        [43, "Pinky", { w: 6.6, imm: "MR-1 given", en: "Pinky 6.6 kg; MR-1 given, slow gain noted", or: "ପିଙ୍କି ୬.୬ କିଲୋ; MR-୧ ଦିଆଗଲା, ଓଜନ ଧୀରେ ବଢ଼ୁଛି", note: "Wednesday session", noteOr: "ବୁଧବାର ଟିକା" }]
      ]
    },

    // Duplicate head name with HH-BHOI-001.
    // SHOWCASE SLOT 4 · reserved: "Prakash Behera" without a Sahi should
    // trigger the Sahi question (Tala vs Bhoi).
    {
      sahi: "TALA", n: 3, ring: [70, 88],
      head: ["Prakash Behera", "ପ୍ରକାଶ ବେହେରା"],
      note: "Lipi 5y (16.8 kg) · school-ready",
      remind: ["Lipi, 5 years: Vitamin A and deworming due in December", "ମନେରଖନ୍ତୁ: ଲିପି (୫ ବର୍ଷ) — ଡିସେମ୍ବରରେ ଭିଟାମିନ୍ A ଓ କୃମି ଔଷଧ।"],
      members: [
        ["Wife", "F", ["Jharana Behera", "ଝରଣା ବେହେରା"], ["Jharana", "ଝରଣା"], { y: 31 }, {}],
        ["Daughter", "F", ["Lipi Behera", "ଲିପି ବେହେରା"], ["Lipi", "ଲିପି"], { d: 1846 }, { weightKg: 16.8 }]
      ],
      visits: [
        [24, "Lipi", { w: 16.8, en: "Lipi 16.8 kg, healthy; enrolled for Class 1 next year", or: "ଲିପି ୧୬.୮ କିଲୋ, ସୁସ୍ଥ; ଆସନ୍ତା ବର୍ଷ ପ୍ରଥମ ଶ୍ରେଣୀ", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    },

    // RED · SAM
    {
      sahi: "TALA", n: 4, ring: [120, 66],
      head: ["Rabindra Das", "ରବୀନ୍ଦ୍ର ଦାସ"],
      note: "Tiki 22m · MUAC 11.2 cm (SAM) · NRC referral",
      remind: ["Tiki, 22 months: SAM — take her to NRC Khordha this week", "ମନେରଖନ୍ତୁ: ଟିକି (୨୨ ମାସ) — ଗୁରୁତର ଅପପୁଷ୍ଟି, ଏହି ସପ୍ତାହ NRC ଖୋର୍ଦ୍ଧା।"],
      priority: { order: 3, en: "Rabindra Das — Tiki SAM, NRC referral", or: "ରବୀନ୍ଦ୍ର ଦାସ — ଟିକି ଗୁରୁତର ଅପପୁଷ୍ଟି", subEn: "Tala Sahi · MUAC 11.2 cm · NRC Khordha", subOr: "ତଳ ସାହି · MUAC ୧୧.୨ · NRC ଖୋର୍ଦ୍ଧା" },
      members: [
        ["Wife", "F", ["Sasmita Das", "ସସ୍ମିତା ଦାସ"], ["Sasmita", "ସସ୍ମିତା"], { y: 26 }, {}],
        ["Daughter", "F", ["Tiki Das", "ଟିକି ଦାସ"], ["Tiki", "ଟିକି"], { d: 670 }, { weightKg: 8.0, muacCm: 11.2, statusNote: "SAM — refer NRC" }]
      ],
      visits: [
        [1, "Tiki", { w: 8.0, muac: 11.2, en: "Tiki 8.0 kg, MUAC 11.2 cm, thin and listless; refer NRC Khordha", or: "ଟିକି ୮.୦ କିଲୋ, MUAC ୧୧.୨, ଦୁବଳା ଓ ନିସ୍ତେଜ; NRC ଖୋର୍ଦ୍ଧା ପଠାନ୍ତୁ", note: "Appetite test failed", noteOr: "ଭୋକ ପରୀକ୍ଷା ପାସ୍ ହେଲା ନାହିଁ", flag: [R, "SAM (MUAC 11.2 cm) · Refer NRC", "ଗୁରୁତର ଅପପୁଷ୍ଟି (MUAC ୧୧.୨) · NRC ରେଫର୍"], alert: ["ଟିକି (୨୨ ମାସ) · MUAC ୧୧.୨ — NRC ରେଫର୍", "Tiki Das (22m) · MUAC 11.2 cm (SAM) · refer NRC"] }],
        [29, "Tiki", { w: 8.3, muac: 11.8, en: "Tiki 8.3 kg, MUAC 11.8 cm; diet counselling, recheck soon", or: "ଟିକି ୮.୩ କିଲୋ, MUAC ୧୧.୮; ଖାଦ୍ୟ ବିଷୟରେ ବୁଝାଗଲା", note: "THR given", noteOr: "ଛତୁଆ ଦିଆଗଲା" }]
      ]
    },

    // AMBER · moderate anaemia in pregnancy
    {
      sahi: "TALA", n: 5, ring: [170, 80],
      head: ["Sukanta Parida", "ସୁକାନ୍ତ ପରିଡ଼ା"],
      note: "Smita 6m pregnant · Hb 9.6 g/dL",
      remind: ["Smita, 6 months: Hb 9.6 — two IFA daily, recheck at ANC-3", "ମନେରଖନ୍ତୁ: ସ୍ମିତା (୬ ମାସ) — Hb ୯.୬, ଦିନକୁ ଦୁଇଟା IFA।"],
      members: [
        ["Wife", "F", ["Smita Parida", "ସ୍ମିତା ପରିଡ଼ା"], ["Smita", "ସ୍ମିତା"], { y: 23 }, { hbGdl: 9.6, preg: { months: 6, stage: 1, progress: "due", anc: "ANC-2 done; Hb 9.6; IFA doubled" } }]
      ],
      visits: [
        [8, "Smita", { hb: 9.6, imm: "IFA 2 daily", anc: "6m pregnant · ANC-2 · Hb 9.6", en: "Hb 9.6 g/dL at ANC-2; two IFA a day, greens and jaggery advised", or: "ANC-୨ରେ Hb ୯.୬; ଦିନକୁ ଦୁଇଟା IFA, ଶାଗ ଓ ଗୁଡ଼ ଖାଇବାକୁ କୁହାଗଲା", note: "Recheck Hb at ANC-3", noteOr: "ANC-୩ରେ ପୁଣି Hb", flag: [A, "Moderate anaemia (Hb 9.6 g/dL) · Watch", "ମଧ୍ୟମ ରକ୍ତହୀନତା (Hb ୯.୬) · ନଜର"], alert: ["ସ୍ମିତା (୬ ମାସ ଗର୍ଭବତୀ) · Hb ୯.୬", "Smita Parida (ANC 6m) · Hb 9.6 g/dL (moderate anaemia)"] }],
        [37, "Smita", { hb: 10.3, imm: "Td-1 given", anc: "5m pregnant · ANC-1", en: "ANC-1, Hb 10.3, Td-1 given; IFA started", or: "ANC-୧, Hb ୧୦.୩, Td-୧ ଦିଆଗଲା; IFA ଆରମ୍ଭ", note: "Registration", noteOr: "ପଞ୍ଜୀକରଣ" }]
      ],
      portal: [{ member: "Smita", scheme: "MAMATA-PMMVY", milestone: ["1st instalment · registration + ANC-1", "ପ୍ରଥମ କିସ୍ତି · ପଞ୍ଜୀକରଣ + ANC-୧"], status: "ready" }]
    },

    // GREEN · HBYC 12 months
    {
      sahi: "TALA", n: 6, ring: [215, 58],
      head: ["Narayan Sethi", "ନାରାୟଣ ସେଠୀ"],
      note: "Bapi 12m (9.3 kg) · MR-1 and Vitamin A done",
      remind: ["Bapi, 12 months: MR-2 due at 16 months", "ମନେରଖନ୍ତୁ: ବାପି (୧୨ ମାସ) — ୧୬ ମାସରେ MR-୨।"],
      members: [
        ["Wife", "F", ["Puspa Sethi", "ପୁଷ୍ପା ସେଠୀ"], ["Puspa", "ପୁଷ୍ପା"], { y: 28 }, {}],
        ["Son", "M", ["Bapi Sethi", "ବାପି ସେଠୀ"], ["Bapi", "ବାପି"], { d: 368 }, { weightKg: 9.3, muacCm: 14.1, immunisation: "MR-1, Vitamin A" }]
      ],
      visits: [
        [4, "Bapi", { w: 9.3, muac: 14.1, en: "HBYC 12 months: Bapi 9.3 kg, standing with support, first words", or: "HBYC ୧୨ ମାସ: ବାପି ୯.୩ କିଲୋ, ଧରି ଠିଆ ହେଉଛି, ପ୍ରଥମ ଶବ୍ଦ କହୁଛି", note: "Play and talk counselling", noteOr: "ଖେଳ ଓ କଥା କହିବା ପରାମର୍ଶ" }],
        [34, "Bapi", { w: 9.0, en: "Bapi 9.0 kg; ORS and zinc explained for loose motions", or: "ବାପି ୯.୦ କିଲୋ; ପତଳା ଝାଡ଼ା ପାଇଁ ORS ଓ ଜିଙ୍କ ବୁଝାଗଲା", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    },

    // AMBER · MR-1 missed
    {
      sahi: "TALA", n: 7, ring: [255, 84],
      head: ["Ajay Rout", "ଅଜୟ ରାଉତ"],
      note: "Mitu 11m (8.2 kg) · MR-1 missed",
      remind: ["Mitu, 11 months: MR-1 overdue since 9 months", "ମନେରଖନ୍ତୁ: ମିଟୁ (୧୧ ମାସ) — ୯ ମାସର MR-୧ ବାକି।"],
      members: [
        ["Wife", "F", ["Archana Rout", "ଅର୍ଚ୍ଚନା ରାଉତ"], ["Archana", "ଅର୍ଚ୍ଚନା"], { y: 25 }, {}],
        ["Daughter", "F", ["Mitu Rout", "ମିଟୁ ରାଉତ"], ["Mitu", "ମିଟୁ"], { d: 337 }, { weightKg: 8.2, immunisation: "Penta-3, OPV-3" }]
      ],
      visits: [
        [16, "Mitu", { w: 8.2, imm: "MR-1 overdue", en: "Mitu 8.2 kg; MR-1 missed at 9 months, mother was at her parents'", or: "ମିଟୁ ୮.୨ କିଲୋ; ୯ ମାସର MR-୧ ବାକି, ମା' ବାପଘରେ ଥିଲେ", note: "Wednesday session", noteOr: "ବୁଧବାର ଟିକା", flag: [A, "MR-1 missed · Catch up", "MR-୧ ବାକି · ପୂରଣ କରନ୍ତୁ"], alert: ["ମିଟୁ (୧୧ ମାସ) · MR-୧ ବାକି", "Mitu Rout (11m) · MR-1 missed"] }]
      ]
    },

    // GREEN · HBNC day 42, second instalment already paid
    {
      sahi: "TALA", n: 8, ring: [345, 92],
      head: ["Sudhir Pradhan", "ସୁଧୀର ପ୍ରଧାନ"],
      note: "Babu 6 weeks (4.6 kg) · HBNC visits complete",
      remind: ["Babu, 6 weeks: Penta-1, OPV-1, Rota-1 this Wednesday", "ମନେରଖନ୍ତୁ: ବାବୁ (୬ ସପ୍ତାହ) — ଏହି ବୁଧବାର Penta-୧, OPV-୧, ରୋଟା-୧।"],
      members: [
        ["Wife", "F", ["Nirmala Pradhan", "ନିର୍ମଳା ପ୍ରଧାନ"], ["Nirmala", "ନିର୍ମଳା"], { y: 29 }, { deliveredDaysAgo: 42, mamata: { stage: 2, progress: "done" } }],
        ["Son", "M", ["Babu Pradhan", "ବାବୁ ପ୍ରଧାନ"], ["Babu", "ବାବୁ"], { d: 42 }, { weightKg: 4.6, immunisation: "BCG, OPV-0, Hep-B", motherOf: true }]
      ],
      visits: [
        [1, "Babu", { w: 4.6, en: "HBNC day 42: Babu 4.6 kg, smiling, all HBNC visits done", or: "HBNC ୪୨ ଦିନ: ବାବୁ ୪.୬ କିଲୋ, ହସୁଛି, ସବୁ HBNC ଭେଟ ସରିଲା", note: "Family planning talked", noteOr: "ପରିବାର ଯୋଜନା କଥା" }],
        [14, "Babu", { w: 4.1, en: "HBNC day 28: Babu 4.1 kg, feeding 8-10 times a day", or: "HBNC ୨୮ ଦିନ: ବାବୁ ୪.୧ କିଲୋ, ଦିନକୁ ୮-୧୦ ଥର ପିଉଛି", note: "No danger signs", noteOr: "ବିପଦ ଲକ୍ଷଣ ନାହିଁ" }]
      ]
    },

    // GREEN · early pregnancy (3m, below the MAMATA banner threshold)
    {
      sahi: "TALA", n: 9, ring: [45, 54],
      head: ["Hrushikesh Nayak", "ହୃଷିକେଶ ନାୟକ"],
      note: "Pramila 3m pregnant · newly registered",
      remind: ["Pramila, 3 months: ANC-1 at the sub-centre next week", "ମନେରଖନ୍ତୁ: ପ୍ରମିଳା (୩ ମାସ) — ଆସନ୍ତା ସପ୍ତାହ ଉପକେନ୍ଦ୍ରରେ ANC-୧।"],
      members: [
        ["Wife", "F", ["Pramila Nayak", "ପ୍ରମିଳା ନାୟକ"], ["Pramila", "ପ୍ରମିଳା"], { y: 22 }, { preg: { months: 3, stage: null, progress: "due", anc: "Registered; folic acid started" } }]
      ],
      visits: [
        [5, "Pramila", { anc: "3m pregnant · registered", en: "Pregnancy registered, MCP card given; folic acid started", or: "ଗର୍ଭ ପଞ୍ଜୀକରଣ, MCP କାର୍ଡ ଦିଆଗଲା; ଫୋଲିକ୍ ଏସିଡ୍ ଆରମ୍ଭ", note: "First visit", noteOr: "ପ୍ରଥମ ଭେଟ" }]
      ]
    },

    // AMBER · static weight across two visits
    {
      sahi: "TALA", n: 10, ring: [150, 50],
      head: ["Kailash Mohanty", "କୈଳାସ ମହାନ୍ତି"],
      note: "Soni 2y (10.6 kg) · no weight gain in a month",
      remind: ["Soni, 2 years: no gain in a month — check for worms and feeding", "ମନେରଖନ୍ତୁ: ସୋନି (୨ ବର୍ଷ) — ମାସେ ହେଲା ଓଜନ ବଢ଼ିନି, କୃମି ଓ ଖାଇବା ଦେଖନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Tapaswini Mohanty", "ତପସ୍ୱିନୀ ମହାନ୍ତି"], ["Tapaswini", "ତପସ୍ୱିନୀ"], { y: 27 }, {}],
        ["Son", "M", ["Soni Mohanty", "ସୋନି ମହାନ୍ତି"], ["Soni", "ସୋନି"], { d: 915 }, { weightKg: 10.6, muacCm: 13.6, statusNote: "No gain — watch" }]
      ],
      visits: [
        [11, "Soni", { w: 10.6, muac: 13.6, en: "Soni 10.6 kg, same as last month; deworming and feeding plan", or: "ସୋନି ୧୦.୬ କିଲୋ, ଗତ ମାସ ପରି; କୃମି ଔଷଧ ଓ ଖାଇବା ଯୋଜନା", note: "Recheck next month", noteOr: "ଆସନ୍ତା ମାସ ପୁଣି ମାପ", flag: [A, "No weight gain in 30 days · Watch", "୩୦ ଦିନରେ ଓଜନ ବଢ଼ିନି · ନଜର"], alert: ["ସୋନି (୨ ବର୍ଷ) · ଓଜନ ବଢ଼ିନି (୧୦.୬ କିଲୋ)", "Soni Mohanty (2y) · no weight gain (10.6 kg)"] }],
        [39, "Soni", { w: 10.6, muac: 13.7, en: "Soni 10.6 kg; had fever last week, recovered", or: "ସୋନି ୧୦.୬ କିଲୋ; ଗତ ସପ୍ତାହ ଜ୍ୱର ହୋଇଥିଲା, ଭଲ ହେଲାଣି", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    },

    // GREEN · pre-schooler
    {
      sahi: "TALA", n: 11, ring: [255, 46],
      head: ["Dillip Swain", "ଦିଲ୍ଲୀପ ସ୍ୱାଇଁ"],
      note: "Kuni 4y (14.8 kg) · healthy",
      remind: ["Kuni, 4 years: keep up the AWC pre-school", "ମନେରଖନ୍ତୁ: କୁନି (୪ ବର୍ଷ) — ଅଙ୍ଗନୱାଡ଼ି ପାଠଶାଳା ଜାରି ରଖନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Bandana Swain", "ବନ୍ଦନା ସ୍ୱାଇଁ"], ["Bandana", "ବନ୍ଦନା"], { y: 32 }, {}],
        ["Daughter", "F", ["Kuni Swain", "କୁନି ସ୍ୱାଇଁ"], ["Kuni", "କୁନି"], { d: 1520 }, { weightKg: 14.8 }]
      ],
      visits: [
        [22, "Kuni", { w: 14.8, en: "Kuni 14.8 kg, healthy, knows her colours", or: "କୁନି ୧୪.୮ କିଲୋ, ସୁସ୍ଥ, ରଙ୍ଗ ଚିହ୍ନୁଛି", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    },

    // ============================== BHOI SAHI (7) ==============================

    // Duplicate head name with HH-TALA-003.
    {
      sahi: "BHOI", n: 1, ring: [330, 60],
      head: ["Prakash Behera", "ପ୍ରକାଶ ବେହେରା"],
      note: "Gudu 3y (14.1 kg) · active",
      remind: ["Gudu, 3 years: Vitamin A due in December", "ମନେରଖନ୍ତୁ: ଗୁଡୁ (୩ ବର୍ଷ) — ଡିସେମ୍ବରରେ ଭିଟାମିନ୍ A।"],
      members: [
        ["Wife", "F", ["Basanti Behera", "ବସନ୍ତୀ ବେହେରା"], ["Basanti", "ବସନ୍ତୀ"], { y: 28 }, {}],
        ["Son", "M", ["Gudu Behera", "ଗୁଡୁ ବେହେରା"], ["Gudu", "ଗୁଡୁ"], { d: 1312 }, { weightKg: 14.1 }]
      ],
      visits: [
        [19, "Gudu", { w: 14.1, en: "Gudu 14.1 kg, playing well; AWC pre-school daily", or: "ଗୁଡୁ ୧୪.୧ କିଲୋ, ଭଲ ଖେଳୁଛି; ରୋଜ ଅଙ୍ଗନୱାଡ଼ି", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }],
        [48, "Gudu", { w: 13.8, en: "Gudu 13.8 kg; Chhatua for the month given", or: "ଗୁଡୁ ୧୩.୮ କିଲୋ; ମାସର ଛତୁଆ ଦିଆଗଲା", note: "THR day", noteOr: "ଛତୁଆ ଦିନ" }]
      ]
    },

    // RED · low birth weight newborn with danger signs
    // SHOWCASE SLOT 5 · reserved: newborn danger-sign referral scenario.
    {
      sahi: "BHOI", n: 2, ring: [30, 75],
      head: ["Santosh Bhoi", "ସନ୍ତୋଷ ଭୋଇ"],
      note: "Newborn Babu, day 3 · 1.9 kg, poor suck, cold to touch",
      remind: ["Newborn, day 3: 1.9 kg with danger signs — SNCU Khordha now", "ମନେରଖନ୍ତୁ: ନବଜାତ (୩ ଦିନ) — ୧.୯ କିଲୋ, ବିପଦ ଲକ୍ଷଣ, ଏବେ SNCU ଖୋର୍ଦ୍ଧା।"],
      priority: { order: 1, en: "Santosh Bhoi — newborn 1.9 kg, danger signs", or: "ସନ୍ତୋଷ ଭୋଇ — ନବଜାତ ୧.୯ କିଲୋ, ବିପଦ ଲକ୍ଷଣ", subEn: "Bhoi Sahi · day 3 · refer SNCU now", subOr: "ଭୋଇ ସାହି · ୩ ଦିନ · ଏବେ SNCU" },
      members: [
        ["Wife", "F", ["Puspa Bhoi", "ପୁଷ୍ପା ଭୋଇ"], ["Puspa", "ପୁଷ୍ପା"], { y: 20 }, { deliveredDaysAgo: 3, mamata: { stage: 2, progress: "due" } }],
        ["Son", "M", ["Babu Bhoi", "ବାବୁ ଭୋଇ"], ["Babu", "ବାବୁ"], { d: 3 }, { weightKg: 1.9, immunisation: "BCG, OPV-0", statusNote: "LBW + danger signs", motherOf: true }]
      ],
      visits: [
        [0, "Babu", { w: 1.9, en: "HBNC day 3: 1.9 kg, poor suck, cold feet; refer SNCU Khordha now", or: "HBNC ୩ ଦିନ: ୧.୯ କିଲୋ, ଚୁଷୁନି, ଗୋଡ଼ ଥଣ୍ଡା; ଏବେ SNCU ଖୋର୍ଦ୍ଧା ପଠାନ୍ତୁ", note: "Kangaroo care started, 102 called", noteOr: "କଙ୍ଗାରୁ ଯତ୍ନ ଆରମ୍ଭ, ୧୦୨ ଡକାଗଲା", flag: [R, "Low birth weight 1.9 kg + danger signs · Refer now", "କମ୍ ଜନ୍ମ ଓଜନ ୧.୯ କିଲୋ + ବିପଦ ଲକ୍ଷଣ · ଏବେ ରେଫର୍"], alert: ["ନବଜାତ ବାବୁ (୩ ଦିନ) · ୧.୯ କିଲୋ, ବିପଦ ଲକ୍ଷଣ", "Babu Bhoi (day 3) · 1.9 kg + danger signs · refer SNCU"] }]
      ],
      portal: [{ member: "Puspa", scheme: "POSHAN Tracker", milestone: ["New birth · register baby (0–6m) and move mother to Lactating", "ନୂଆ ଜନ୍ମ · ଶିଶୁ (୦–୬ ମାସ) ପଞ୍ଜୀକରଣ, ମା'ଙ୍କୁ ସ୍ତନ୍ୟପାନ ବର୍ଗକୁ"], status: "pending_entry" }]
    },

    // AMBER · Td-2 missed in pregnancy
    {
      sahi: "BHOI", n: 3, ring: [90, 88],
      head: ["Biswajit Sethi", "ବିଶ୍ୱଜିତ୍ ସେଠୀ"],
      note: "Tapaswini 7m pregnant · Td-2 missed",
      remind: ["Tapaswini, 7 months: Td-2 overdue — give at Mamata Diwas", "ମନେରଖନ୍ତୁ: ତପସ୍ୱିନୀ (୭ ମାସ) — Td-୨ ବାକି, ମମତା ଦିବସରେ ଦିଅନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Tapaswini Sethi", "ତପସ୍ୱିନୀ ସେଠୀ"], ["Tapaswini", "ତପସ୍ୱିନୀ"], { y: 24 }, { hbGdl: 10.8, preg: { months: 7, stage: 1, progress: "due", anc: "ANC-2 done; Td-2 overdue" } }]
      ],
      visits: [
        [13, "Tapaswini", { hb: 10.8, imm: "Td-2 overdue", anc: "7m pregnant · Td-2 missed", en: "Td-2 missed last month; Hb 10.8, BP 116/74, baby moving", or: "ଗତ ମାସ Td-୨ ବାକି ରହିଲା; Hb ୧୦.୮, BP ୧୧୬/୭୪, ଶିଶୁ ହଲୁଛି", note: "Give Td-2 on Mamata Diwas", noteOr: "ମମତା ଦିବସରେ Td-୨", flag: [A, "Td-2 missed · Catch up", "Td-୨ ବାକି · ପୂରଣ କରନ୍ତୁ"], alert: ["ତପସ୍ୱିନୀ (୭ ମାସ ଗର୍ଭବତୀ) · Td-୨ ବାକି", "Tapaswini Sethi (ANC 7m) · Td-2 missed"] }]
      ],
      portal: [{ member: "Tapaswini", scheme: "MAMATA-PMMVY", milestone: ["1st instalment · registration + ANC-1", "ପ୍ରଥମ କିସ୍ତି · ପଞ୍ଜୀକରଣ + ANC-୧"], status: "rejected", statusNote: ["Bank IFSC mismatch", "ବ୍ୟାଙ୍କ IFSC ଭୁଲ"] }]
    },

    // AMBER · MAMATA second instalment stuck on bank seeding
    {
      sahi: "BHOI", n: 4, ring: [150, 64],
      head: ["Pradeep Mallick", "ପ୍ରଦୀପ ମଲ୍ଲିକ"],
      note: "Pihu 3m (5.6 kg) · MAMATA 2nd instalment stuck",
      remind: ["Nirupama: link bank account to Aadhaar for MAMATA", "ମନେରଖନ୍ତୁ: ନିରୁପମା — ମମତା ପାଇଁ ବ୍ୟାଙ୍କ ଖାତା ଆଧାର ସହ ଯୋଡ଼ନ୍ତୁ।"],
      members: [
        ["Wife", "F", ["Nirupama Mallick", "ନିରୁପମା ମଲ୍ଲିକ"], ["Nirupama", "ନିରୁପମା"], { y: 26 }, { mamata: { stage: 2, progress: "due" } }],
        ["Daughter", "F", ["Pihu Mallick", "ପିହୁ ମଲ୍ଲିକ"], ["Pihu", "ପିହୁ"], { d: 98 }, { weightKg: 5.6, immunisation: "Penta-3, OPV-3, Rota-3", motherOf: true }]
      ],
      visits: [
        [7, "Pihu", { w: 5.6, imm: "Penta-3, OPV-3, Rota-3", en: "Pihu 5.6 kg, 14-week vaccines done; MAMATA blocked, bank not Aadhaar-linked", or: "ପିହୁ ୫.୬ କିଲୋ, ୧୪ ସପ୍ତାହ ଟିକା ହେଲା; ଖାତା ଆଧାର ସହ ଯୋଡ଼ା ନାହିଁ, ମମତା ଅଟକିଛି", note: "Bank visit planned Friday", noteOr: "ଶୁକ୍ରବାର ବ୍ୟାଙ୍କ ଯିବେ", flag: [A, "MAMATA-PMMVY 2nd instalment pending · Bank seeding", "ମମତା ଦ୍ୱିତୀୟ କିସ୍ତି ବାକି · ବ୍ୟାଙ୍କ-ଆଧାର"], alert: ["ନିରୁପମା · ମମତା ଦ୍ୱିତୀୟ କିସ୍ତି ଅଟକିଛି", "Nirupama Mallick · MAMATA 2nd instalment pending (bank seeding)"] }]
      ],
      portal: [{ member: "Nirupama", scheme: "MAMATA-PMMVY", milestone: ["2nd instalment · 14-week vaccines complete", "ଦ୍ୱିତୀୟ କିସ୍ତି · ୧୪ ସପ୍ତାହ ଟିକା ପୂରା"], status: "docs_awaited", statusNote: ["Bank account not Aadhaar-seeded", "ବ୍ୟାଙ୍କ ଖାତା ଆଧାର ସହ ଯୋଡ଼ା ନାହିଁ"] }]
    },

    // GREEN · ANC-2, first instalment paid
    {
      sahi: "BHOI", n: 5, ring: [200, 90],
      head: ["Bikash Bhoi", "ବିକାଶ ଭୋଇ"],
      note: "Kalpana 5m pregnant · ANC-2 done",
      remind: ["Kalpana, 5 months: ANC-3 at 7 months", "ମନେରଖନ୍ତୁ: କଳ୍ପନା (୫ ମାସ) — ୭ ମାସରେ ANC-୩।"],
      members: [
        ["Wife", "F", ["Kalpana Bhoi", "କଳ୍ପନା ଭୋଇ"], ["Kalpana", "କଳ୍ପନା"], { y: 25 }, { hbGdl: 11.4, preg: { months: 5, stage: 1, progress: "done", anc: "ANC-2 done; Td-2 given; IFA 90" } }]
      ],
      visits: [
        [25, "Kalpana", { hb: 11.4, imm: "Td-2 given", anc: "5m pregnant · ANC-2 · Hb 11.4", en: "ANC-2: Hb 11.4, BP 110/70, Td-2 given; MAMATA first instalment received", or: "ANC-୨: Hb ୧୧.୪, BP ୧୧୦/୭୦, Td-୨ ଦିଆଗଲା; ମମତା ପ୍ରଥମ କିସ୍ତି ମିଳିଲା", note: "Calcium started", noteOr: "କ୍ୟାଲସିୟମ ଆରମ୍ଭ" }]
      ]
    },

    // GREEN · HBYC 15 months
    {
      sahi: "BHOI", n: 6, ring: [255, 70],
      head: ["Ranjan Sethi", "ରଞ୍ଜନ ସେଠୀ"],
      note: "Tutu 15m (9.8 kg) · walking",
      remind: ["Tutu, 15 months: MR-2 and DPT booster at 16 months", "ମନେରଖନ୍ତୁ: ଟୁଟୁ (୧୫ ମାସ) — ୧୬ ମାସରେ MR-୨ ଓ DPT ବୁଷ୍ଟର।"],
      members: [
        ["Wife", "F", ["Sabita Sethi", "ସବିତା ସେଠୀ"], ["Sabita", "ସବିତା"], { y: 27 }, {}],
        ["Son", "M", ["Tutu Sethi", "ଟୁଟୁ ସେଠୀ"], ["Tutu", "ଟୁଟୁ"], { d: 458 }, { weightKg: 9.8, muacCm: 14.3 }]
      ],
      visits: [
        [3, "Tutu", { w: 9.8, muac: 14.3, en: "HBYC 15 months: Tutu 9.8 kg, walking alone, eats family food", or: "HBYC ୧୫ ମାସ: ଟୁଟୁ ୯.୮ କିଲୋ, ଏକା ଚାଲୁଛି, ଘର ଖାଦ୍ୟ ଖାଉଛି", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    },

    // GREEN · grandmother-headed household
    {
      sahi: "BHOI", n: 7, ring: [100, 48],
      head: ["Laxmi Bhoi", "ଲକ୍ଷ୍ମୀ ଭୋଇ"],
      note: "Chinu 3y (13.4 kg) · lives with grandmother",
      remind: ["Chinu, 3 years: pre-school at the AWC from next month", "ମନେରଖନ୍ତୁ: ଚିନୁ (୩ ବର୍ଷ) — ଆସନ୍ତା ମାସରୁ ଅଙ୍ଗନୱାଡ଼ି ପାଠଶାଳା।"],
      members: [
        ["Granddaughter", "F", ["Chinu Bhoi", "ଚିନୁ ଭୋଇ"], ["Chinu", "ଚିନୁ"], { d: 1225 }, { weightKg: 13.4 }],
        ["Head", "F", ["Laxmi Bhoi", "ଲକ୍ଷ୍ମୀ ଭୋଇ"], ["Laxmi", "ଲକ୍ଷ୍ମୀ"], { y: 58 }, {}]
      ],
      visits: [
        [27, "Chinu", { w: 13.4, en: "Chinu 13.4 kg; parents working in Bhubaneswar, grandmother caring", or: "ଚିନୁ ୧୩.୪ କିଲୋ; ବାପା-ମା' ଭୁବନେଶ୍ୱରରେ କାମ କରନ୍ତି, ଜେଜେମା' ଦେଖୁଛନ୍ତି", note: "Routine visit", noteOr: "ସାଧାରଣ ଭେଟ" }]
      ]
    }
  ];

  // ---------------------------------------------------------------------
  // BLOCK COHORT · Khordha Block · 5 GPs × 6 cases = 30
  // One ASHA + one AWW per GP. Shown on the supervisor dashboard next to
  // the live Ward 4 data (Sunita Mohanty, Keranga Ward 4).
  // ---------------------------------------------------------------------
  const GPS = [
    { code: "KER", en: "Keranga", or: "କେରଙ୍ଗ", ward: 2, asha: ["Minati Das", "ମିନତୀ ଦାସ"], aww: ["Sabitri Pradhan", "ସାବିତ୍ରୀ ପ୍ରଧାନ"], visitsToday: 7, entered: 5 },
    { code: "KPD", en: "Kaipadar", or: "କାଇପଦର", ward: 3, asha: ["Pratima Sahu", "ପ୍ରତିମା ସାହୁ"], aww: ["Rina Parida", "ରୀନା ପରିଡ଼ା"], visitsToday: 6, entered: 4 },
    { code: "PLT", en: "Pallatotapada", or: "ପଲ୍ଲାଟୋଟାପଡ଼ା", ward: 6, asha: ["Bandana Swain", "ବନ୍ଦନା ସ୍ୱାଇଁ"], aww: ["Puspanjali Jena", "ପୁଷ୍ପାଞ୍ଜଳି ଜେନା"], visitsToday: 8, entered: 6 },
    { code: "BJP", en: "Bajapur", or: "ବାଜପୁର", ward: 1, asha: ["Sasmita Behera", "ସସ୍ମିତା ବେହେରା"], aww: ["Manorama Rout", "ମନୋରମା ରାଉତ"], visitsToday: 5, entered: 5 },
    { code: "GHD", en: "Garh-Haladia", or: "ଗଡ଼ ହଳଦିଆ", ward: 5, asha: ["Sanjukta Lenka", "ସଞ୍ଜୁକ୍ତା ଲେଙ୍କା"], aww: ["Hemalata Barik", "ହେମଲତା ବାରିକ"], visitsToday: 6, entered: 3 }
  ];

  // case: [gp, hhNo, severity, programme, [headEn, headOr], [sahiEn, sahiOr],
  //        [memberEn, memberOr], ageMonths, { w, muac, hb }, [titleEn, titleOr],
  //        [detailEn, detailOr], immAnc, daysAgo]
  const BLOCK = [
    // --- Keranga GP · Ward 2 · Minati Das (1 amber? see list) ---
    ["KER", 11, A, "Growth", ["Pabitra Nayak", "ପବିତ୍ର ନାୟକ"], ["Bada Sahi", "ବଡ଼ ସାହି"], ["Lipu (18m)", "ଲିପୁ (୧୮ ମାସ)"], 18, { w: 8.9, muac: 12.2 }, ["Lipu MUAC 12.2 cm — moderate malnutrition", "ଲିପୁ MUAC ୧୨.୨ — ମଧ୍ୟମ ଅପପୁଷ୍ଟି"], ["MUAC 12.2 cm · weight 8.9 kg · extra THR", "MUAC ୧୨.୨ · ଓଜନ ୮.୯ କିଲୋ · ଅଧିକ ଛତୁଆ"], "Penta-3, MR-1 done", 1],
    ["KER", 17, G, "ANC", ["Ashok Behera", "ଅଶୋକ ବେହେରା"], ["Bada Sahi", "ବଡ଼ ସାହି"], ["Rina Behera (6m pregnant)", "ରୀନା ବେହେରା (୬ ମାସ ଗର୍ଭବତୀ)"], 288, { hb: 11.3 }, ["Rina ANC-2 · Hb 11.3", "ରୀନା ANC-୨ · Hb ୧୧.୩"], ["ANC-2 normal · Td-2 given · IFA 90", "ANC-୨ ସାଧାରଣ · Td-୨ · IFA ୯୦"], "Td-2 given", 0],
    ["KER", 23, G, "HBNC", ["Suresh Das", "ସୁରେଶ ଦାସ"], ["Majhi Sahi", "ମଝି ସାହି"], ["Mini (day 7)", "ମିନି (୭ ଦିନ)"], 0, { w: 3.05 }, ["Mini HBNC day 7 · 3.05 kg", "ମିନି HBNC ୭ ଦିନ · ୩.୦୫ କିଲୋ"], ["Breastfeeding well · cord dry · no danger signs", "ଭଲ ମା'କ୍ଷୀର · ନାଭି ଶୁଖିଲା · ବିପଦ ନାହିଁ"], "BCG, OPV-0, Hep-B", 0],
    ["KER", 29, G, "HBYC", ["Rajendra Parida", "ରାଜେନ୍ଦ୍ର ପରିଡ଼ା"], ["Majhi Sahi", "ମଝି ସାହି"], ["Somu (6m)", "ସୋମୁ (୬ ମାସ)"], 6, { w: 7.6 }, ["Somu HBYC 6 months · 7.6 kg", "ସୋମୁ HBYC ୬ ମାସ · ୭.୬ କିଲୋ"], ["Complementary feeding started · Chhatua given", "ଉପର ଖାଦ୍ୟ ଆରମ୍ଭ · ଛତୁଆ ଦିଆଗଲା"], "Penta-3, Rota-3", 2],
    ["KER", 34, A, "Immunisation", ["Hari Sethi", "ହରି ସେଠୀ"], ["Harijan Sahi", "ହରିଜନ ସାହି"], ["Kuni (10m)", "କୁନି (୧୦ ମାସ)"], 10, { w: 7.9 }, ["Kuni MR-1 missed", "କୁନି MR-୧ ବାକି"], ["MR-1 due at 9 months · catch up on Wednesday", "୯ ମାସର MR-୧ ବାକି · ବୁଧବାର ଦିଅନ୍ତୁ"], "MR-1 overdue", 3],
    ["KER", 40, G, "Growth", ["Babuli Jena", "ବାବୁଲି ଜେନା"], ["Harijan Sahi", "ହରିଜନ ସାହି"], ["Papu (3y)", "ପାପୁ (୩ ବର୍ଷ)"], 37, { w: 13.6 }, ["Papu growth check · 13.6 kg", "ପାପୁ ବୃଦ୍ଧି ମାପ · ୧୩.୬ କିଲୋ"], ["Normal growth · deworming done", "ସାଧାରଣ ବୃଦ୍ଧି · କୃମି ଔଷଧ"], "Vitamin A", 4],

    // --- Kaipadar GP · Ward 3 · Pratima Sahu ---
    ["KPD", 14, R, "Growth", ["Kailash Jena", "କୈଳାସ ଜେନା"], ["Pana Sahi", "ପାଣ ସାହି"], ["Tiki (18m)", "ଟିକି (୧୮ ମାସ)"], 18, { w: 7.2, muac: 11.1 }, ["Tiki MUAC 11.1 cm — severe acute malnutrition (refer NRC)", "ଟିକି MUAC ୧୧.୧ — ଗୁରୁତର ଅପପୁଷ୍ଟି (NRC ରେଫର୍)"], ["MUAC 11.1 cm (< 11.5 SAM) · weight 7.2 kg · NRC Khordha", "MUAC ୧୧.୧ (SAM) · ଓଜନ ୭.୨ କିଲୋ · NRC ଖୋର୍ଦ୍ଧା"], "Referred to NRC Khordha", 0],
    ["KPD", 19, G, "ANC", ["Manoj Barik", "ମନୋଜ ବାରିକ"], ["Pana Sahi", "ପାଣ ସାହି"], ["Swati Barik (4m pregnant)", "ସ୍ୱାତି ବାରିକ (୪ ମାସ ଗର୍ଭବତୀ)"], 288, { hb: 11.6 }, ["Swati ANC-1 · Hb 11.6", "ସ୍ୱାତି ANC-୧ · Hb ୧୧.୬"], ["Registered · Td-1 · IFA 60", "ପଞ୍ଜୀକରଣ · Td-୧ · IFA ୬୦"], "Td-1 given", 1],
    ["KPD", 22, G, "HBYC", ["Deepak Rout", "ଦୀପକ ରାଉତ"], ["Bauri Sahi", "ବାଉରି ସାହି"], ["Pihu (9m)", "ପିହୁ (୯ ମାସ)"], 9, { w: 8.0 }, ["Pihu HBYC 9 months · 8.0 kg", "ପିହୁ HBYC ୯ ମାସ · ୮.୦ କିଲୋ"], ["MR-1 and Vitamin A given", "MR-୧ ଓ ଭିଟାମିନ୍ A"], "MR-1, Vitamin A", 2],
    ["KPD", 26, G, "HBNC", ["Prafulla Mallick", "ପ୍ରଫୁଲ୍ଲ ମଲ୍ଲିକ"], ["Bauri Sahi", "ବାଉରି ସାହି"], ["Babu (day 21)", "ବାବୁ (୨୧ ଦିନ)"], 1, { w: 3.6 }, ["Babu HBNC day 21 · 3.6 kg", "ବାବୁ HBNC ୨୧ ଦିନ · ୩.୬ କିଲୋ"], ["Gaining well · warm · feeding 8 times", "ଭଲ ବଢ଼ୁଛି · ଗରମ · ୮ ଥର ପିଉଛି"], "BCG, OPV-0", 3],
    ["KPD", 31, A, "ANC", ["Gopal Swain", "ଗୋପାଳ ସ୍ୱାଇଁ"], ["Kumbhar Sahi", "କୁମ୍ଭାର ସାହି"], ["Lipsa Swain (7m pregnant)", "ଲିପ୍ସା ସ୍ୱାଇଁ (୭ ମାସ ଗର୍ଭବତୀ)"], 288, { hb: 9.4 }, ["Lipsa Hb 9.4 — moderate anaemia", "ଲିପ୍ସା Hb ୯.୪ — ମଧ୍ୟମ ରକ୍ତହୀନତା"], ["Hb 9.4 g/dL · two IFA daily · recheck in 4 weeks", "Hb ୯.୪ · ଦିନକୁ ଦୁଇ IFA · ୪ ସପ୍ତାହ ପରେ ପୁଣି"], "IFA doubled", 1],
    ["KPD", 37, G, "Growth", ["Sarat Patra", "ଶରତ ପାତ୍ର"], ["Kumbhar Sahi", "କୁମ୍ଭାର ସାହି"], ["Gudu (4y)", "ଗୁଡୁ (୪ ବର୍ଷ)"], 49, { w: 15.4 }, ["Gudu growth check · 15.4 kg", "ଗୁଡୁ ବୃଦ୍ଧି ମାପ · ୧୫.୪ କିଲୋ"], ["Normal · attends AWC pre-school", "ସାଧାରଣ · ଅଙ୍ଗନୱାଡ଼ି ପାଠଶାଳା"], "—", 5],

    // --- Pallatotapada GP · Ward 6 · Bandana Swain ---
    ["PLT", 12, A, "Growth", ["Jagannath Biswal", "ଜଗନ୍ନାଥ ବିଶ୍ୱାଳ"], ["Brahmana Sahi", "ବ୍ରାହ୍ମଣ ସାହି"], ["Chinu (2y)", "ଚିନୁ (୨ ବର୍ଷ)"], 26, { w: 9.7 }, ["Chinu weight falling two visits running", "ଚିନୁର ଓଜନ ଦୁଇ ଥର କମିଲା"], ["9.9 → 9.7 kg · diarrhoea last week · ORS and zinc", "୯.୯ → ୯.୭ କିଲୋ · ଗତ ସପ୍ତାହ ଝାଡ଼ା · ORS ଓ ଜିଙ୍କ"], "Vitamin A", 0],
    ["PLT", 16, G, "ANC", ["Ramakanta Lenka", "ରମାକାନ୍ତ ଲେଙ୍କା"], ["Brahmana Sahi", "ବ୍ରାହ୍ମଣ ସାହି"], ["Mamata Lenka (8m pregnant)", "ମମତା ଲେଙ୍କା (୮ ମାସ ଗର୍ଭବତୀ)"], 288, { hb: 11.1 }, ["Mamata ANC-4 · Hb 11.1", "ମମତା ANC-୪ · Hb ୧୧.୧"], ["Birth plan: CHC Khordha · bag packed", "ପ୍ରସବ ଯୋଜନା: CHC ଖୋର୍ଦ୍ଧା · ବ୍ୟାଗ ପ୍ରସ୍ତୁତ"], "Td-2 given", 1],
    ["PLT", 21, G, "HBYC", ["Bijaya Sahu", "ବିଜୟା ସାହୁ"], ["Kandha Sahi", "କନ୍ଧ ସାହି"], ["Litu (12m)", "ଲିଟୁ (୧୨ ମାସ)"], 12, { w: 9.1 }, ["Litu HBYC 12 months · 9.1 kg", "ଲିଟୁ HBYC ୧୨ ମାସ · ୯.୧ କିଲୋ"], ["Standing · first words · fully immunised", "ଠିଆ ହେଉଛି · ପ୍ରଥମ ଶବ୍ଦ · ସବୁ ଟିକା ପୂରା"], "MR-1, Vitamin A", 2],
    ["PLT", 27, A, "ANC", ["Nabaghana Das", "ନବଘନ ଦାସ"], ["Kandha Sahi", "କନ୍ଧ ସାହି"], ["Jyoti Das (5m pregnant)", "ଜ୍ୟୋତି ଦାସ (୫ ମାସ ଗର୍ଭବତୀ)"], 288, {}, ["Jyoti MAMATA 1st instalment pending", "ଜ୍ୟୋତି ମମତା ପ୍ରଥମ କିସ୍ତି ବାକି"], ["ANC-1 done · bank passbook copy awaited", "ANC-୧ ହେଲା · ବ୍ୟାଙ୍କ ପାସବୁକ କପି ବାକି"], "Td-1 given", 2],
    ["PLT", 33, G, "HBNC", ["Kishore Pradhan", "କିଶୋର ପ୍ରଧାନ"], ["Gauda Sahi", "ଗଉଡ଼ ସାହି"], ["Lili (day 14)", "ଲିଲି (୧୪ ଦିନ)"], 0, { w: 3.3 }, ["Lili HBNC day 14 · 3.3 kg", "ଲିଲି HBNC ୧୪ ଦିନ · ୩.୩ କିଲୋ"], ["Feeding well · no fever · cord healed", "ଭଲ ପିଉଛି · ଜ୍ୱର ନାହିଁ · ନାଭି ଶୁଖିଲା"], "BCG, OPV-0, Hep-B", 3],
    ["PLT", 39, G, "Growth", ["Sudam Barik", "ସୁଦାମ ବାରିକ"], ["Gauda Sahi", "ଗଉଡ଼ ସାହି"], ["Kuni (5y)", "କୁନି (୫ ବର୍ଷ)"], 60, { w: 17.2 }, ["Kuni growth check · 17.2 kg", "କୁନି ବୃଦ୍ଧି ମାପ · ୧୭.୨ କିଲୋ"], ["Normal · school-ready", "ସାଧାରଣ · ସ୍କୁଲ ପାଇଁ ପ୍ରସ୍ତୁତ"], "—", 6],

    // --- Bajapur GP · Ward 1 · Sasmita Behera ---
    ["BJP", 10, R, "ANC", ["Bhaskar Nayak", "ଭାସ୍କର ନାୟକ"], ["Sabar Sahi", "ଶବର ସାହି"], ["Sangita Nayak (8m pregnant)", "ସଙ୍ଗୀତା ନାୟକ (୮ ମାସ ଗର୍ଭବତୀ)"], 288, { hb: 7.6 }, ["Sangita Hb 7.6, BP 146/94, swollen feet — refer CHC", "ସଙ୍ଗୀତା Hb ୭.୬, BP ୧୪୬/୯୪, ପାଦ ଫୁଲା — CHC ରେଫର୍"], ["Severe anaemia + raised BP · 102 arranged · CHC Khordha", "ଗୁରୁତର ରକ୍ତହୀନତା + ଉଚ୍ଚ BP · ୧୦୨ · CHC ଖୋର୍ଦ୍ଧା"], "8m pregnant · high-risk ANC", 0],
    ["BJP", 15, G, "HBYC", ["Pitambar Rout", "ପୀତାମ୍ବର ରାଉତ"], ["Sabar Sahi", "ଶବର ସାହି"], ["Bapi (3m)", "ବାପି (୩ ମାସ)"], 3, { w: 6.1 }, ["Bapi HBYC 3 months · 6.1 kg", "ବାପି HBYC ୩ ମାସ · ୬.୧ କିଲୋ"], ["Exclusive breastfeeding · Penta-2 done", "କେବଳ ମା'କ୍ଷୀର · Penta-୨ ହେଲା"], "Penta-2, OPV-2", 1],
    ["BJP", 20, G, "ANC", ["Kartik Sethi", "କାର୍ତ୍ତିକ ସେଠୀ"], ["Teli Sahi", "ତେଲି ସାହି"], ["Mina Sethi (3m pregnant)", "ମୀନା ସେଠୀ (୩ ମାସ ଗର୍ଭବତୀ)"], 288, {}, ["Mina registered · MCP card", "ମୀନା ପଞ୍ଜୀକରଣ · MCP କାର୍ଡ"], ["First pregnancy · folic acid started", "ପ୍ରଥମ ଗର୍ଭ · ଫୋଲିକ୍ ଏସିଡ୍ ଆରମ୍ଭ"], "—", 2],
    ["BJP", 24, A, "Immunisation", ["Rabi Biswal", "ରବି ବିଶ୍ୱାଳ"], ["Teli Sahi", "ତେଲି ସାହି"], ["Somu (7m)", "ସୋମୁ (୭ ମାସ)"], 7, { w: 7.3 }, ["Somu Penta-3 missed", "ସୋମୁ Penta-୩ ବାକି"], ["14-week dose missed · family migrated for work, back now", "୧୪ ସପ୍ତାହ ଟିକା ବାକି · ପରିବାର କାମକୁ ଯାଇଥିଲେ"], "Penta-3 overdue", 2],
    ["BJP", 30, G, "Growth", ["Hemanta Patra", "ହେମନ୍ତ ପାତ୍ର"], ["Sahu Sahi", "ସାହୁ ସାହି"], ["Pinky (2y)", "ପିଙ୍କି (୨ ବର୍ଷ)"], 28, { w: 11.2 }, ["Pinky growth check · 11.2 kg", "ପିଙ୍କି ବୃଦ୍ଧି ମାପ · ୧୧.୨ କିଲୋ"], ["Normal · THR collected", "ସାଧାରଣ · ଛତୁଆ ନେଲେ"], "Vitamin A", 3],
    ["BJP", 36, G, "HBNC", ["Debendra Bhoi", "ଦେବେନ୍ଦ୍ର ଭୋଇ"], ["Sahu Sahi", "ସାହୁ ସାହି"], ["Muni (day 28)", "ମୁନି (୨୮ ଦିନ)"], 1, { w: 3.9 }, ["Muni HBNC day 28 · 3.9 kg", "ମୁନି HBNC ୨୮ ଦିନ · ୩.୯ କିଲୋ"], ["Gaining well · Penta-1 due at 6 weeks", "ଭଲ ବଢ଼ୁଛି · ୬ ସପ୍ତାହରେ Penta-୧"], "BCG, OPV-0, Hep-B", 4],

    // --- Garh-Haladia GP · Ward 5 · Sanjukta Lenka ---
    ["GHD", 13, R, "HBNC", ["Raghunath Swain", "ରଘୁନାଥ ସ୍ୱାଇଁ"], ["Bada Sahi", "ବଡ଼ ସାହି"], ["Baby of Anjali (day 2)", "ଅଞ୍ଜଳିଙ୍କ ଶିଶୁ (୨ ଦିନ)"], 0, { w: 2.1 }, ["Newborn day 2 · 2.1 kg, fast breathing — refer SNCU", "ନବଜାତ ୨ ଦିନ · ୨.୧ କିଲୋ, ଜୋରରେ ନିଶ୍ୱାସ — SNCU ରେଫର୍"], ["Breathing 68/min · not feeding · 102 called · SNCU Khordha", "ନିଶ୍ୱାସ ୬୮/ମିନିଟ · ପିଉନି · ୧୦୨ · SNCU ଖୋର୍ଦ୍ଧା"], "BCG, OPV-0", 0],
    ["GHD", 18, A, "Growth", ["Sankar Das", "ଶଙ୍କର ଦାସ"], ["Bada Sahi", "ବଡ଼ ସାହି"], ["Mitu (15m)", "ମିଟୁ (୧୫ ମାସ)"], 15, { w: 8.1 }, ["Mitu no weight gain in 2 months", "ମିଟୁର ୨ ମାସ ହେଲା ଓଜନ ବଢ଼ିନି"], ["8.1 kg both visits · feeding counselled · deworming", "ଦୁଇ ଥର ୮.୧ କିଲୋ · ଖାଇବା ପରାମର୍ଶ · କୃମି ଔଷଧ"], "MR-1 done", 1],
    ["GHD", 23, G, "ANC", ["Trinath Mohanty", "ତ୍ରିନାଥ ମହାନ୍ତି"], ["Gopal Sahi", "ଗୋପାଳ ସାହି"], ["Sumitra Mohanty (6m pregnant)", "ସୁମିତ୍ରା ମହାନ୍ତି (୬ ମାସ ଗର୍ଭବତୀ)"], 288, { hb: 11.0 }, ["Sumitra ANC-2 · Hb 11.0", "ସୁମିତ୍ରା ANC-୨ · Hb ୧୧.୦"], ["Normal · calcium and IFA refilled", "ସାଧାରଣ · କ୍ୟାଲସିୟମ ଓ IFA"], "Td-2 given", 2],
    ["GHD", 28, A, "ANC", ["Dhruba Parida", "ଧ୍ରୁବ ପରିଡ଼ା"], ["Gopal Sahi", "ଗୋପାଳ ସାହି"], ["Lata Parida (7m pregnant)", "ଲତା ପରିଡ଼ା (୭ ମାସ ଗର୍ଭବତୀ)"], 288, {}, ["Lata Td-2 missed", "ଲତା Td-୨ ବାକି"], ["Td-2 overdue · give at Mamata Diwas", "Td-୨ ବାକି · ମମତା ଦିବସରେ ଦିଅନ୍ତୁ"], "Td-2 overdue", 2],
    ["GHD", 32, G, "HBYC", ["Bijay Lenka", "ବିଜୟ ଲେଙ୍କା"], ["Keuta Sahi", "କେଉଟ ସାହି"], ["Chiku (6m)", "ଚିକୁ (୬ ମାସ)"], 6, { w: 7.4 }, ["Chiku HBYC 6 months · 7.4 kg", "ଚିକୁ HBYC ୬ ମାସ · ୭.୪ କିଲୋ"], ["Complementary feeding started", "ଉପର ଖାଦ୍ୟ ଆରମ୍ଭ"], "Penta-3, Rota-3", 3],
    ["GHD", 38, G, "Growth", ["Akshaya Sahu", "ଅକ୍ଷୟ ସାହୁ"], ["Keuta Sahi", "କେଉଟ ସାହି"], ["Litu (3y)", "ଲିଟୁ (୩ ବର୍ଷ)"], 40, { w: 13.9 }, ["Litu growth check · 13.9 kg", "ଲିଟୁ ବୃଦ୍ଧି ମାପ · ୧୩.୯ କିଲୋ"], ["Normal · attends AWC", "ସାଧାରଣ · ଅଙ୍ଗନୱାଡ଼ି ଯାଉଛି"], "—", 5]
  ];

  // ---------------------------------------------------------------------
  // Portal status vocabulary (POSHAN Tracker + MAMATA-PMMVY)
  // ---------------------------------------------------------------------
  const PORTAL_STATUS = {
    pending_entry: { en: "Pending entry", or: "ଏଣ୍ଟ୍ରି ବାକି", tone: "amber" },
    docs_awaited: { en: "Documents awaited", or: "କାଗଜ ବାକି", tone: "amber" },
    ready: { en: "Ready to submit", or: "ପଠାଇବାକୁ ପ୍ରସ୍ତୁତ", tone: "teal" },
    rejected: { en: "Rejected · resubmit", or: "ଫେରିଆସିଲା · ପୁଣି ପଠାନ୍ତୁ", tone: "red" },
    due_soon: { en: "Due soon", or: "ଶୀଘ୍ର ବାକି", tone: "teal" }
  };
  const SCHEMES = {
    "MAMATA-PMMVY": { en: "MAMATA-PMMVY", or: "ମମତା-PMMVY" },
    "POSHAN Tracker": { en: "POSHAN Tracker", or: "ପୋଷଣ ଟ୍ରାକର" }
  };

  // ---------------------------------------------------------------------
  // Expanders
  // ---------------------------------------------------------------------
  function expandWard(now) {
    const nowMs = typeof now === "number" ? now : Date.now();
    const iso = (daysAgo) => new Date(nowMs - Math.round(daysAgo * DAY_MS)).toISOString().slice(0, 10);

    const households = [];
    const visits = [];
    const portalQueue = [];

    for (const h of WARD) {
      const s = SAHIS[h.sahi];
      const hhId = `HH-${h.sahi}-${String(h.n).padStart(3, "0")}`;
      const [headEn, headOr] = h.head;

      // Members
      const members = h.members.map((m, i) => {
        const [relation, gender, [fullEn, fullOr], [shortEn, shortOr], age, extra] = m;
        const x = extra || {};
        const isChild = typeof age.d === "number";
        const ageDays = isChild ? age.d : Math.round(age.y * 365.25);
        const out = {
          id: `m-${h.sahi}-${String(h.n).padStart(3, "0")}-${i + 1}`,
          name: fullEn,
          fullName: fullEn,
          fullOdia: fullOr,
          odia: shortOr,
          namePair: { or: shortOr, en: fullEn },
          shortName: shortEn,
          relation,
          gender,
          ageLabel: isChild ? ageLabelFromDays(ageDays) : `${age.y}y`,
          ageMonths: isChild ? Math.round(ageDays / 30.4375) : age.y * 12
        };
        if (isChild) out.dob = iso(ageDays);
        if (typeof x.weightKg === "number") out.weightKg = x.weightKg;
        if (typeof x.muacCm === "number") out.muacCm = x.muacCm;
        if (typeof x.hbGdl === "number") out.hbGdl = x.hbGdl;
        if (x.immunisation) out.immunisation = x.immunisation;
        if (x.underweightWatch) out.underweightWatch = true;
        if (x.statusNote) out.statusNote = x.statusNote;
        if (x.preg) {
          out.pregnantMonths = x.preg.months;
          out.lmpDate = iso(Math.round(x.preg.months * 30.4));
          if (typeof x.preg.stage === "number") {
            out.mamataStage = x.preg.stage;
            out.mamataProgress = x.preg.progress;
          }
          out.ancStatus = x.preg.anc;
        }
        if (x.mamata) {
          out.mamataStage = x.mamata.stage;
          out.mamataProgress = x.mamata.progress;
        }
        if (typeof x.deliveredDaysAgo === "number") out.deliveryDate = iso(x.deliveredDaysAgo);
        return out;
      });
      // Link newborns/infants to their mother (the household's Wife/Head woman)
      const mother = members.find((m) => m.relation === "Wife" && m.gender === "F");
      h.members.forEach((m, i) => {
        if (m[5] && m[5].motherOf && mother) members[i].motherId = mother.id;
      });

      const aliases = [headEn.toLowerCase(), headOr];
      for (const m of members) {
        aliases.push(m.shortName.toLowerCase(), m.odia, m.fullName.toLowerCase());
      }

      const hh = {
        hhId,
        headName: headEn,
        headOdia: headOr,
        namePair: { or: headOr, en: headEn },
        sahi: s.en,
        sahiOdia: s.or,
        sahiPair: { or: s.or, en: s.en },
        village: VILLAGE.nameEn,
        villageOdia: VILLAGE.nameOr,
        coords: ringCoords(h.sahi, h.ring[0], h.ring[1]),
        aliases: Array.from(new Set(aliases)),
        summaryNote: h.note,
        careReminderEn: h.remind[0],
        careReminderOdia: h.remind[1],
        members,
        portalSync: []
      };
      if (h.priority) {
        Object.assign(hh, {
          priorityDue: true,
          priorityOrder: h.priority.order,
          priorityOdia: h.priority.or,
          priorityEn: h.priority.en,
          priorityPair: { or: h.priority.or, en: h.priority.en },
          prioritySub: h.priority.subOr,
          prioritySubPair: { or: h.priority.subOr, en: h.priority.subEn }
        });
      }

      // Visits
      h.visits.forEach((v, i) => {
        const [daysAgo, memberShort, d] = v;
        const flag = d.flag || [G, "", ""];
        const visit = {
          id: `V-${h.sahi}-${String(h.n).padStart(3, "0")}-${i + 1}`,
          hhId,
          daysAgo,
          memberName: memberShort,
          weightKg: typeof d.w === "number" ? d.w : null,
          muacCm: typeof d.muac === "number" ? d.muac : null,
          immunisation: d.imm || "",
          ancInfo: d.anc || "",
          summary: d.en,
          summaryOdia: d.or,
          note: d.note || "",
          noteOdia: d.noteOr || "",
          flagLabel: flag[1],
          flagLabelOdia: flag[2],
          flagSeverity: flag[0],
          // Saved and confirmed by the ASHA; today's visits still need
          // copying into the portal (they show in the Portal Form Helper).
          confirmed: true,
          portalEntered: daysAgo > 0,
          supervisorReviewed: false
        };
        if (typeof d.hb === "number") visit.hbGdl = d.hb;
        if (d.alert) {
          visit.odiaAlertTitle = d.alert[0];
          visit.enAlertTitle = d.alert[1];
        }
        if (flag[0] === R) visit.anmNotifiedAt = null;
        visits.push(visit);
      });

      // Portal queue
      for (const p of h.portal || []) {
        const m = members.find((mm) => mm.shortName === p.member);
        const st = PORTAL_STATUS[p.status];
        const item = {
          id: `PQ-${hhId}-${m ? m.id.split("-").pop() : "0"}`,
          hhId,
          memberId: m ? m.id : "",
          beneficiaryEn: m ? m.fullName : headEn,
          beneficiaryOr: m ? m.fullOdia : headOr,
          village: VILLAGE.nameEn,
          villageOdia: VILLAGE.nameOr,
          ward: VILLAGE.wardEn,
          wardOdia: VILLAGE.wardOr,
          sahi: s.en,
          sahiOdia: s.or,
          scheme: p.scheme,
          schemeOdia: SCHEMES[p.scheme].or,
          milestoneEn: p.milestone[0],
          milestoneOr: p.milestone[1],
          status: p.status,
          statusEn: st.en + (p.statusNote ? ` · ${p.statusNote[0]}` : ""),
          statusOr: st.or + (p.statusNote ? ` · ${p.statusNote[1]}` : ""),
          tone: st.tone
        };
        hh.portalSync.push(item);
        portalQueue.push(item);
      }

      households.push(hh);
    }
    return { households, visits, portalQueue };
  }

  function expandBlock(now) {
    const nowMs = typeof now === "number" ? now : Date.now();
    const iso = (daysAgo) => new Date(nowMs - Math.round(daysAgo * DAY_MS)).toISOString().slice(0, 10);
    const gpByCode = Object.fromEntries(GPS.map((g) => [g.code, g]));

    const workers = GPS.map((g) => ({
      id: `w-${g.code.toLowerCase()}-${g.ward}`,
      nameOdia: g.asha[1],
      nameEn: g.asha[0],
      awwOdia: g.aww[1],
      awwEn: g.aww[0],
      gp: g.en,
      gpOdia: g.or,
      ward: `${g.en} · Ward ${g.ward}`,
      wardOdia: `${g.or} · ୱାର୍ଡ ${od(g.ward)}`,
      sourceLabel: "Seeded",
      visitsToday: g.visitsToday,
      portalEnteredToday: g.entered
    }));
    const workerByCode = Object.fromEntries(GPS.map((g, i) => [g.code, workers[i]]));

    const cases = BLOCK.map((c) => {
      const [code, hhNo, sev, programme, [headEn, headOr], [sahiEn, sahiOr], [memEn, memOr], ageMonths, vit, [titleEn, titleOr], [detailEn, detailOr], immAnc, daysAgo] = c;
      const g = gpByCode[code];
      const w = workerByCode[code];
      return {
        id: `BLK-${code}-${String(hhNo).padStart(3, "0")}`,
        source: "seeded",
        gp: g.en,
        gpOdia: g.or,
        ward: w.ward,
        wardOdia: w.wardOdia,
        workerId: w.id,
        workerName: `${w.nameOdia} (${w.wardOdia})`,
        workerNamePair: { or: `${w.nameOdia} (${w.wardOdia})`, en: `${w.nameEn} (${w.ward})` },
        awwNamePair: { or: w.awwOdia, en: w.awwEn },
        hhId: `HH-${code}-W${g.ward}-${String(hhNo).padStart(3, "0")}`,
        householdName: headEn,
        householdOdia: headOr,
        sahi: sahiEn,
        sahiOdia: sahiOr,
        memberName: memEn,
        memberOdia: memOr,
        ageMonths,
        programme,
        severity: sev,
        badgeOdia: sev === R ? "ରେଫର୍ କରନ୍ତୁ" : sev === A ? "ଯାଞ୍ଚ କରନ୍ତୁ" : "ଠିକ୍ ଅଛି",
        badgeEn: sev === R ? "Refer" : sev === A ? "Check" : "OK",
        titleOdia: titleOr,
        titleEn,
        detailEn,
        detailOdia: detailOr,
        daysAgo,
        dateIso: iso(daysAgo),
        weightKg: typeof vit.w === "number" ? vit.w : null,
        muacCm: typeof vit.muac === "number" ? vit.muac : null,
        hbGdl: typeof vit.hb === "number" ? vit.hb : null,
        immAnc,
        reviewed: false
      };
    });

    return {
      workers,
      cases,
      // Supervisor alert queue = the red and amber cases
      alerts: cases.filter((c) => c.severity === R || c.severity === A)
    };
  }

  root.KB_DEMO_DATA = {
    version: VERSION,
    village: VILLAGE,
    sahis: Object.values(SAHIS).map((s) => ({ name: s.en, odia: s.or, lat: s.lat, lng: s.lng })),
    gps: GPS.map((g) => ({ code: g.code, en: g.en, or: g.or, ward: g.ward })),
    portalStatus: PORTAL_STATUS,
    buildWard: expandWard,
    buildBlock: expandBlock
  };
})(typeof window !== "undefined" ? window : globalThis);
