const CONFIG = { WORKER_URL: "", STATE_PROFILE: "OD" };

(function () {
  "use strict";

  // =========================================================================
  // PROMPT 2 BACKEND & WARD-SCALING SEAMS (CLEANLY ISOLATED)
  // =========================================================================

  const WORKER_TIMEOUT_MS = 15000;
  const MAX_RECORD_SECONDS = 24;

  const STATE_SESSION_PROFILES = {
    OD: {
      code: "OD",
      splitImmunization: true,
      titleOr: "ମମତା ଦିବସ ତାଲିକା",
      titleEn: "Mamata Diwas Due List",
      subtitleOr: "ମଙ୍ଗଳବାର / ଶୁକ୍ରବାର (ମମତା ଦିବସ) · ବୁଧବାର (ଟିକାକରଣ)",
      subtitleEn: "Tue/Fri (Mamata Diwas ANC & Growth) · Wed (Immunization)",
      sheetBtnOr: "ମମତା ଦିବସ ତାଲିକା",
      sheetBtnEn: "Mamata Diwas Sheet",
      filters: [
        { key: "all", or: "ସବୁ ବାକି", en: "All Due" },
        {
          key: "mamata",
          or: "ମମତା ଦିବସ (ମଙ୍ଗଳ/ଶୁକ୍ର)",
          en: "Mamata Diwas (Tue/Fri)"
        },
        { key: "immunization", or: "ଟିକାକରଣ (ବୁଧ)", en: "Immunization (Wed)" }
      ]
    },
    DEFAULT: {
      code: "DEFAULT",
      splitImmunization: false,
      titleOr: "VHSND ସେସନ୍ ତାଲିକା",
      titleEn: "VHSND Session Due List",
      subtitleOr: "ANC, ଶିଶୁ ବୃଦ୍ଧି ଓ ଟିକାକରଣ ତାଲିକା",
      subtitleEn: "ANC, Child Growth & Immunization Session List",
      sheetBtnOr: "ସେସନ୍ ତାଲିକା",
      sheetBtnEn: "Session Sheet",
      filters: [{ key: "all", or: "ସବୁ ବାକି", en: "All Due" }]
    }
  };

  function getActiveStateProfile() {
    const code = (CONFIG && CONFIG.STATE_PROFILE) || "OD";
    return STATE_SESSION_PROFILES[code] || STATE_SESSION_PROFILES.DEFAULT;
  }

  const CLINICAL_RULES = {
    muac: {
      redBelow: 11.5,
      amberMax: 12.4,
      minPlausible: 7.0,
      maxPlausible: 22.0
    },
    weight: {
      newbornLowBelow: 2.5,
      minPlausible: 0.8,
      maxPlausible: 25.0
    },
    hb: {
      redBelow: 7.0,
      amberMax: 10.9,
      minPlausible: 2.0,
      maxPlausible: 18.0
    },
    bp: {
      redSys: 160,
      redDia: 110,
      amberSys: 140,
      amberDia: 90,
      minPlausibleSys: 60,
      maxPlausibleSys: 250
    }
  };

  function fetchWithTimeout(url, options, timeoutMs) {
    const ms = typeof timeoutMs === "number" ? timeoutMs : WORKER_TIMEOUT_MS;
    if (typeof AbortController === "undefined") {
      return fetch(url, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    const merged = Object.assign({}, options || {}, {
      signal: controller.signal
    });
    return fetch(url, merged).finally(() => clearTimeout(timer));
  }

  /**
   * Probes MediaRecorder.isTypeSupported() in strict cross-device order
   * for 24 kbps Opus recording on budget Android & iOS Safari.
   */
  function pickSupportedAudioMimeType(mediaRecorderCtor) {
    const MR =
      mediaRecorderCtor ||
      (typeof MediaRecorder !== "undefined" ? MediaRecorder : null);
    if (!MR || typeof MR.isTypeSupported !== "function") {
      return "";
    }
    const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    for (const mime of preferred) {
      try {
        if (MR.isTypeSupported(mime)) {
          return mime;
        }
      } catch (_e) {}
    }
    return "";
  }

  /**
   * Dual-script display helper with backward-compatible plain-string fallback.
   */
  function tName(field, lang) {
    if (field === null || field === undefined) return "";
    if (typeof field === "string") return field;
    if (typeof field === "object") {
      const useLang = lang || (typeof state !== "undefined" ? state.lang : "or");
      if (useLang === "en") {
        return field.en || field.or || "";
      }
      return field.or || field.en || "";
    }
    return String(field);
  }

  const demoBlobTexts = new WeakMap();

  /**
   * Ward-scoped local pre-filter (Prompt 2 seam):
   * Each worker's phone holds only her assigned ward (~200–250 families / ~2 MB
   * in production for DPDP data minimization; 12 Ward 4 families here).
   * Narrows the ward locally to top 10–15 candidate families before calling
   * the edge relay, keeping payloads small and within Sarvam keyterm limits.
   */
  function selectCandidateHouseholds(wardHouseholds, hint) {
    const list = Array.isArray(wardHouseholds) ? wardHouseholds : [];
    const maxCandidates = 15;
    if (list.length <= maxCandidates) {
      return list.slice();
    }

    const rawText = fromOdiaDigits((hint && hint.text) || "").toLowerCase();
    const spokenSahi = detectSpokenSahi(rawText);
    const locationSahi =
      hint && hint.locationHint && hint.locationHint.nearestHamlet
        ? hint.locationHint.nearestHamlet
        : null;

    const scored = list.map((hh) => {
      let score = hh.priorityDue ? 2 : 0;
      if (spokenSahi && hh.sahi === spokenSahi) score += 6;
      else if (locationSahi && hh.sahi === locationSahi) score += 2;
      if (rawText) {
        if (rawText.includes(hh.headName.toLowerCase()) || rawText.includes(hh.headOdia)) {
          score += 10;
        }
        for (const a of hh.aliases || []) {
          if (a && rawText.includes(String(a).toLowerCase())) {
            score += 5;
          }
        }
      }
      return { hh, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxCandidates).map((s) => s.hh);
  }

  /**
   * Single transcribe(audioBlob, lang, onWordChunk) seam:
   * - When CONFIG.WORKER_URL is empty, Demo Mode streams scripted text word by word.
   * - In Prompt 2 live relay mode, posts audioBlob + lang to CONFIG.WORKER_URL (15s timeout).
   */
  async function transcribe(audioBlob, lang, onWordChunk) {
    if (!CONFIG.WORKER_URL) {
      const text =
        (audioBlob && demoBlobTexts.get(audioBlob)) ||
        (audioBlob && audioBlob._demoTranscript) ||
        DEMO_SAMPLES.v1.text;

      const words = text.split(/\s+/).filter(Boolean);
      let built = "";
      for (let i = 0; i < words.length; i++) {
        built = built ? `${built} ${words[i]}` : words[i];
        if (typeof onWordChunk === "function") {
          onWordChunk(built);
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      return built;
    }

    const mime = (audioBlob && audioBlob.type) || "audio/webm";
    const ext = mime.includes("mp4") ? "m4a" : "webm";
    const formData = new FormData();
    formData.append("audio", audioBlob, `visit.${ext}`);
    formData.append("lang", lang || "or-IN");
    const response = await fetchWithTimeout(
      CONFIG.WORKER_URL,
      {
        method: "POST",
        body: formData
      },
      WORKER_TIMEOUT_MS
    );
    if (!response.ok) {
      throw new Error("Speech relay unavailable");
    }
    const data = await response.json();
    const transcript = data.transcript || "";
    if (typeof onWordChunk === "function") {
      onWordChunk(transcript);
    }
    return transcript;
  }

  /**
   * Unified Prompt 2 extraction seam for voice ("audio") or paper-note photo ("image"):
   * - When CONFIG.WORKER_URL is empty:
   *   - "audio": streams via transcribe() and parses with the local Odia/English parser.
   *   - "image": returns a local paper-note capture envelope for manual keypad confirmation
   *     (no heavy client OCR model).
   */
  async function extractFromCapture(blob, type, context) {
    const candidates = selectCandidateHouseholds(
      (context && context.wardHouseholds) || state.households,
      context || {}
    );

    if (!CONFIG.WORKER_URL) {
      if (type === "image") {
        return {
          mode: "manual-photo",
          transcript: "",
          candidates,
          blobSizeKb: blob ? Math.max(1, Math.round(blob.size / 1024)) : 0
        };
      }
      const transcript = await transcribe(
        blob,
        (context && context.lang) || "or-IN",
        context && context.onWordChunk
      );
      return {
        mode: "local-parser",
        transcript,
        candidates
      };
    }

    const mime = (blob && blob.type) || "";
    const audioExt = mime.includes("mp4") ? "m4a" : "webm";
    const formData = new FormData();
    formData.append(
      "capture",
      blob,
      type === "image" ? "note.jpg" : `visit.${audioExt}`
    );
    formData.append("type", type);
    formData.append(
      "candidates",
      JSON.stringify(
        candidates.map((h) => ({
          hhId: h.hhId,
          headName: h.headName,
          sahi: h.sahi
        }))
      )
    );
    const response = await fetchWithTimeout(
      CONFIG.WORKER_URL,
      {
        method: "POST",
        body: formData
      },
      WORKER_TIMEOUT_MS
    );
    if (!response.ok) {
      throw new Error("Capture relay unavailable");
    }
    return response.json();
  }

  // =========================================================================
  // CONSTANTS, ODIA DIGIT HELPERS & DEMO SAMPLES
  // =========================================================================

  const DB_NAME = "KathaBartaWard4DB";
  const DB_VERSION = 2;

  const WARD4_CENTRE = { lat: 20.1824, lng: 85.6164 };
  const SAHI_POINTS = [
    { name: "Upar Sahi", odia: "ଉପର ସାହି", lat: 20.1836, lng: 85.6152 },
    { name: "Tala Sahi", odia: "ତଳ ସାହି", lat: 20.1811, lng: 85.6178 }
  ];

  const DEMO_SAMPLES = {
    v1: {
      key: "v1",
      lang: "or-IN",
      text: "Ramesh Balia ghara, Upar Sahi. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti.",
      transcriptOr:
        "ରମେଶ ବାଲିଆ ଘର, ଉପର ସାହି। ଝିଅ ମିଲିର ଓଜନ ସାଢ଼େ ଆଠ କିଲୋ ହେଲା, ପୋଲିଓ ବୁନ୍ଦା ନେଇଛି, ଆଉ ସ୍ତ୍ରୀ ମମତା ୫ ମାସ ଗର୍ଭବତୀ ଅଛନ୍ତି।",
      transcriptEn:
        "Ramesh Balia ghara, Upar Sahi. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti."
    },
    v1Midway: {
      key: "v1Midway",
      lang: "or-IN",
      // Automatically used for V1 when Midway GPS toggle is ON (omits Sahi to trigger disambiguation)
      text: "Ramesh Balia ghara. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti.",
      transcriptOr:
        "ରମେଶ ବାଲିଆ ଘର। ଝିଅ ମିଲିର ଓଜନ ସାଢ଼େ ଆଠ କିଲୋ ହେଲା, ପୋଲିଓ ବୁନ୍ଦା ନେଇଛି, ଆଉ ସ୍ତ୍ରୀ ମମତା ୫ ମାସ ଗର୍ଭବତୀ ଅଛନ୍ତି।",
      transcriptEn:
        "Ramesh Balia ghara. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti."
    },
    v2: {
      key: "v2",
      lang: "or-IN",
      text: "Tala Sahi, Sabita Nayak ghara. Pinky ra ojana chha kilo… na na, chha point dui kilo.",
      transcriptOr:
        "ତଳ ସାହି, ସବିତା ନାୟକ ଘର। ପିଙ୍କିର ଓଜନ ଛଅ କିଲୋ… ନା ନା, ଛଅ ପଏଣ୍ଟ ଦୁଇ କିଲୋ।",
      transcriptEn:
        "Tala Sahi, Sabita Nayak ghara. Pinky ra ojana chha kilo… na na, chha point dui kilo."
    },
    v3: {
      key: "v3",
      lang: "or-IN",
      text: "ଉପର ସାହି, ବିଜୟ ପ୍ରଧାନ ଘର। ପୂଜାର ଓଜନ ଦଶ କିଲୋ, ବାହୁର ମାପ ତିରିଶ ସେଣ୍ଟିମିଟର।",
      transcriptOr:
        "ଉପର ସାହି, ବିଜୟ ପ୍ରଧାନ ଘର। ପୂଜାର ଓଜନ ଦଶ କିଲୋ, ବାହୁର ମାପ ତିରିଶ ସେଣ୍ଟିମିଟର।",
      transcriptEn:
        "Upar Sahi, Bijay Pradhan ghara. Puja ra ojana dasa kilo, bahu ra mapa tirisha centimetre."
    }
  };

  function findMatchingDemoSample(rawText) {
    const clean = String(rawText || "").trim();
    if (!clean) return null;
    for (const key of Object.keys(DEMO_SAMPLES)) {
      const s = DEMO_SAMPLES[key];
      if (
        clean === s.text ||
        clean === s.transcriptOr ||
        clean === s.transcriptEn
      ) {
        return s;
      }
    }
    return null;
  }

  const LS_KEYS = {
    lang: "kb_lang",
    role: "kb_role",
    simOffline: "kb_simOffline",
    simMidway: "kb_simMidway",
    maskNames: "kb_maskNames",
    blockMaskNames: "kb_blockMaskNames",
    mamataReminded: "kb_mamata_reminded"
  };

  const SS_KEYS = {
    demoSessionActive: "kb_demo_session_active"
  };

  const ODIA_TO_ASCII = {
    "୦": "0",
    "୧": "1",
    "୨": "2",
    "୩": "3",
    "୪": "4",
    "୫": "5",
    "୬": "6",
    "୭": "7",
    "୮": "8",
    "୯": "9"
  };

  const ASCII_TO_ODIA = ["୦", "୧", "୨", "୩", "୪", "୫", "୬", "୭", "୮", "୯"];

  function fromOdiaDigits(str) {
    return String(str === null || str === undefined ? "" : str).replace(
      /[୦-୯]/g,
      (d) => ODIA_TO_ASCII[d] || d
    );
  }

  function toOdiaDigits(val) {
    return String(val === null || val === undefined ? "" : val).replace(
      /[0-9]/g,
      (d) => ASCII_TO_ODIA[parseInt(d, 10)] || d
    );
  }

  function formatOdiaNumber(num, fixedOne) {
    if (typeof num !== "number" || !Number.isFinite(num)) {
      return toOdiaDigits(num);
    }
    const str = fixedOne ? num.toFixed(1) : String(num);
    return toOdiaDigits(str);
  }

  function formatCardNumber(num, fixedOne, lang) {
    const useLang = lang || (typeof state !== "undefined" ? state.lang : "or");
    if (typeof num !== "number" || !Number.isFinite(num)) {
      return useLang === "en" ? fromOdiaDigits(num) : toOdiaDigits(num);
    }
    const str = fixedOne ? num.toFixed(1) : String(num);
    return useLang === "en" ? str : toOdiaDigits(str);
  }

  // =========================================================================
  // SEEDED WARD 4 DATASET (12 HOUSEHOLDS) + SEEDED BLOCK WORKERS (WARDS 2 & 5)
  // =========================================================================

  function buildSeedData() {
    const households = [
      {
        hhId: "HH-UPAR-019",
        headName: "Ramesh Balia",
        headOdia: "ରମେଶ ବାଲିଆ",
        namePair: { or: "ରମେଶ ବାଲିଆ", en: "Ramesh Balia" },
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        sahiPair: { or: "ଉପର ସାହି", en: "Upar Sahi" },
        priorityDue: true,
        priorityOrder: 3,
        priorityOdia: "ରମେଶ ବାଲିଆ — Td-2 ଓ IFA ବାକି",
        priorityEn: "Ramesh Balia — Td-2 & IFA due",
        priorityPair: {
          or: "ରମେଶ ବାଲିଆ — Td-2 ଓ IFA ବାକି",
          en: "Ramesh Balia — Td-2 & IFA due"
        },
        prioritySub: "ଉପର ସାହି · ମମତା ୫ ମାସ ଗର୍ଭବତୀ",
        prioritySubPair: {
          or: "ଉପର ସାହି · ମମତା ୫ ମାସ ଗର୍ଭବତୀ",
          en: "Upar Sahi · Mamata 5 months pregnant"
        },
        aliases: ["ramesh balia", "ରମେଶ ବାଲିଆ", "ରମେଶ ବଳିଆ", "mamata balia", "mili", "ମିଲି", "rinku", "ରିଙ୍କୁ"],
        summaryNote: "Wife Mamata 5m pregnant (Td-2 & IFA due); Mili 8m (7.9 kg)",
        careReminderEn: "Mamata, 5 months: check Td-2 and IFA tablets",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ମମତା (୫ ମାସ ଗର୍ଭବତୀ) — Td-2 ଟିକା ଏବଂ IFA ବଟିକା ଯାଞ୍ଚ କରନ୍ତୁ।",
        members: [
          {
            id: "m-019-1",
            name: "Mamata Balia",
            fullName: "Mamata Balia",
            fullOdia: "ମମତା ବାଲିଆ",
            odia: "ମମତା",
            namePair: { or: "ମମତା", en: "Mamata Balia" },
            shortName: "Mamata",
            relation: "Wife",
            ageLabel: "25y",
            ageMonths: 300,
            pregnantMonths: 5,
            ancStatus: "Td-1 given; Td-2 and IFA due"
          },
          {
            id: "m-019-2",
            name: "Rinku Balia",
            fullName: "Rinku Balia",
            fullOdia: "ରିଙ୍କୁ ବାଲିଆ",
            odia: "ରିଙ୍କୁ",
            namePair: { or: "ରିଙ୍କୁ", en: "Rinku Balia" },
            shortName: "Rinku",
            relation: "Son",
            ageLabel: "3y",
            ageMonths: 36,
            weightKg: 13.2
          },
          {
            id: "m-019-3",
            name: "Mili Balia",
            fullName: "Mili Balia",
            fullOdia: "ମିଲି ବାଲିଆ",
            odia: "ମିଲି",
            namePair: { or: "ମିଲି", en: "Mili Balia" },
            shortName: "Mili",
            relation: "Daughter",
            ageLabel: "8m",
            ageMonths: 8,
            weightKg: 7.9,
            muacCm: 13.4,
            immunisation: "Penta-3, OPV-3"
          }
        ]
      },
      {
        hhId: "HH-TALA-052",
        headName: "Ramesh Balia",
        headOdia: "ରମେଶ ବାଲିଆ",
        namePair: { or: "ରମେଶ ବାଲିଆ", en: "Ramesh Balia" },
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        sahiPair: { or: "ତଳ ସାହି", en: "Tala Sahi" },
        aliases: ["ramesh balia", "ରମେଶ ବାଲିଆ", "ରମେଶ ବଳିଆ", "sabita balia", "bapun", "ବାପୁନ"],
        summaryNote: "Wife Sabita; Bapun 2y (11.4 kg)",
        careReminderEn: "Bapun, 2 years: routine growth check next month",
        careReminderOdia: "ମନେରଖନ୍ତୁ: ବାପୁନ (୨ ବର୍ଷ) — ଆସନ୍ତା ମାସରେ ଓଜନ ମାପ କରନ୍ତୁ।",
        members: [
          {
            id: "m-052-1",
            name: "Sabita Balia",
            fullName: "Sabita Balia",
            fullOdia: "ସବିତା ବାଲିଆ",
            odia: "ସବିତା",
            namePair: { or: "ସବିତା", en: "Sabita Balia" },
            shortName: "Sabita",
            relation: "Wife",
            ageLabel: "27y",
            ageMonths: 324
          },
          {
            id: "m-052-2",
            name: "Bapun Balia",
            fullName: "Bapun Balia",
            fullOdia: "ବାପୁନ ବାଲିଆ",
            odia: "ବାପୁନ",
            namePair: { or: "ବାପୁନ", en: "Bapun Balia" },
            shortName: "Bapun",
            relation: "Son",
            ageLabel: "2y",
            ageMonths: 24,
            weightKg: 11.4,
            muacCm: 14.2
          }
        ]
      },
      {
        hhId: "HH-TALA-031",
        headName: "Sabita Nayak",
        headOdia: "ସବିତା ନାୟକ",
        namePair: { or: "ସବିତା ନାୟକ", en: "Sabita Nayak" },
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        sahiPair: { or: "ତଳ ସାହି", en: "Tala Sahi" },
        aliases: ["sabita nayak", "ସବିତା ନାୟକ", "pinky", "ପିଙ୍କି"],
        summaryNote: "Pinky 1y (6.5 kg) · Underweight — watch",
        careReminderEn: "Pinky, 1 year: marked Underweight — watch; tell the ANM",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ପିଙ୍କି (୧ ବର୍ଷ) — କମ୍ ଓଜନ ନଜରରେ ଅଛି, ANM ଙ୍କୁ ଜଣାନ୍ତୁ।",
        members: [
          {
            id: "m-031-1",
            name: "Pinky Nayak",
            fullName: "Pinky Nayak",
            fullOdia: "ପିଙ୍କି ନାୟକ",
            odia: "ପିଙ୍କି",
            namePair: { or: "ପିଙ୍କି", en: "Pinky Nayak" },
            shortName: "Pinky",
            relation: "Daughter",
            ageLabel: "1y",
            ageMonths: 12,
            weightKg: 6.5,
            muacCm: 12.1,
            underweightWatch: true,
            statusNote: "Underweight — watch"
          },
          {
            id: "m-031-2",
            name: "Sabita Nayak",
            fullName: "Sabita Nayak",
            fullOdia: "ସବିତା ନାୟକ",
            odia: "ସବିତା",
            namePair: { or: "ସବିତା", en: "Sabita Nayak" },
            shortName: "Sabita",
            relation: "Mother",
            ageLabel: "24y",
            ageMonths: 288,
            statusNote: "Counselling & IFA check"
          }
        ]
      },
      {
        hhId: "HH-UPAR-008",
        headName: "Bijay Pradhan",
        headOdia: "ବିଜୟ ପ୍ରଧାନ",
        namePair: { or: "ବିଜୟ ପ୍ରଧାନ", en: "Bijay Pradhan" },
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        sahiPair: { or: "ଉପର ସାହି", en: "Upar Sahi" },
        aliases: ["bijay pradhan", "ବିଜୟ ପ୍ରଧାନ", "puja", "ପୂଜା"],
        summaryNote: "Puja 2y (9.8 kg, MUAC 13.8 cm)",
        careReminderEn: "Puja, 2 years: continue monthly weight and MUAC check",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ପୂଜା (୨ ବର୍ଷ) — ମାସିକ ଓଜନ ଓ MUAC ଯାଞ୍ଚ ଜାରି ରଖନ୍ତୁ।",
        members: [
          {
            id: "m-008-1",
            name: "Puja Pradhan",
            fullName: "Puja Pradhan",
            fullOdia: "ପୂଜା ପ୍ରଧାନ",
            odia: "ପୂଜା",
            namePair: { or: "ପୂଜା", en: "Puja Pradhan" },
            shortName: "Puja",
            relation: "Daughter",
            ageLabel: "2y",
            ageMonths: 24,
            weightKg: 9.8,
            muacCm: 13.8
          }
        ]
      },
      {
        hhId: "HH-UPAR-023",
        headName: "Mamata Behera",
        headOdia: "ମମତା ବେହେରା",
        namePair: { or: "ମମତା ବେହେରା", en: "Mamata Behera" },
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        sahiPair: { or: "ଉପର ସାହି", en: "Upar Sahi" },
        priorityDue: true,
        priorityOrder: 1,
        priorityOdia: "ମମତା ବେହେରା — ନବଜାତ ୭ମ ଦିନ ଭେଟ",
        priorityEn: "Mamata Behera — Day-7 newborn visit",
        priorityPair: {
          or: "ମମତା ବେହେରା — ନବଜାତ ୭ମ ଦିନ ଭେଟ",
          en: "Mamata Behera — Day-7 newborn visit"
        },
        prioritySub: "ଉପର ସାହି · ଦିନ ୬ ନବଜାତ କନ୍ୟା (HBNC)",
        prioritySubPair: {
          or: "ଉପର ସାହି · ଦିନ ୬ ନବଜାତ କନ୍ୟା (HBNC)",
          en: "Upar Sahi · Day 6 newborn girl (HBNC)"
        },
        aliases: ["mamata behera", "ମମତା ବେହେରା", "newborn", "ନବଜାତ"],
        summaryNote: "Newborn girl, day 6 · Day-7 home visit due",
        careReminderEn: "Mamata Behera's newborn (day 6): Day-7 HBNC home visit due",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ମମତା ବେହେରାଙ୍କ ନବଜାତ ଶିଶୁ (ଦିନ ୬) — ୭ମ ଦିନ ଘର ଭେଟ ବାକି ଅଛି।",
        members: [
          {
            id: "m-023-1",
            name: "Newborn girl",
            fullName: "Newborn girl (Behera)",
            fullOdia: "ନବଜାତ କନ୍ୟା (ବେହେରା)",
            odia: "ନବଜାତ କନ୍ୟା",
            namePair: { or: "ନବଜାତ କନ୍ୟା", en: "Newborn girl" },
            shortName: "Newborn",
            relation: "Daughter",
            ageLabel: "6 days",
            ageMonths: 0,
            weightKg: 2.8,
            statusNote: "Day-7 home visit due"
          }
        ]
      },
      {
        hhId: "HH-UPAR-011",
        headName: "Kanhei Sahu",
        headOdia: "କହ୍ନେଇ ସାହୁ",
        namePair: { or: "କହ୍ନେଇ ସାହୁ", en: "Kanhei Sahu" },
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        sahiPair: { or: "ଉପର ସାହି", en: "Upar Sahi" },
        priorityDue: true,
        priorityOrder: 2,
        priorityOdia: "କହ୍ନେଇ ସାହୁ — ୮ ମାସ ଗର୍ଭବତୀ, କମ୍ Hb",
        priorityEn: "Kanhei Sahu — 8m pregnant, low Hb",
        priorityPair: {
          or: "କହ୍ନେଇ ସାହୁ — ୮ ମାସ ଗର୍ଭବତୀ, କମ୍ Hb",
          en: "Kanhei Sahu — 8m pregnant, low Hb"
        },
        prioritySub: "ଉପର ସାହି · ପ୍ରତିମା · CHC ପ୍ରସବ ଯୋଜନା",
        prioritySubPair: {
          or: "ଉପର ସାହି · ପ୍ରତିମା · CHC ପ୍ରସବ ଯୋଜନା",
          en: "Upar Sahi · Pratima · CHC delivery plan"
        },
        aliases: ["kanhei sahu", "କହ୍ନେଇ ସାହୁ", "pratima", "ପ୍ରତିମା"],
        summaryNote: "Wife 8m pregnant · Severe anemia Hb 6.4 g/dL · Refer to CHC",
        careReminderEn: "Pratima (8 months pregnant): Severe anemia Hb 6.4 g/dL — refer to ANM & CHC immediately",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ପ୍ରତିମା (୮ ମାସ ଗର୍ଭବତୀ) — Hb ୬.୪ g/dL (ଗୁରୁତର ରକ୍ତହୀନତା), ତୁରନ୍ତ ANM ଓ CHC ରେଫର୍ କରନ୍ତୁ।",
        members: [
          {
            id: "m-011-1",
            name: "Pratima Sahu",
            fullName: "Pratima Sahu",
            fullOdia: "ପ୍ରତିମା ସାହୁ",
            odia: "ପ୍ରତିମା",
            namePair: { or: "ପ୍ରତିମା", en: "Pratima Sahu" },
            shortName: "Pratima",
            relation: "Wife",
            ageLabel: "24y",
            ageMonths: 288,
            pregnantMonths: 8,
            hbGdl: 6.4,
            ancStatus: "Severe anemia (Hb 6.4 g/dL) · Refer to CHC"
          },
          {
            id: "m-011-2",
            name: "Kanhei Sahu",
            fullName: "Kanhei Sahu",
            fullOdia: "କହ୍ନେଇ ସାହୁ",
            odia: "କହ୍ନେଇ",
            namePair: { or: "କହ୍ନେଇ", en: "Kanhei Sahu" },
            shortName: "Kanhei",
            relation: "Husband",
            ageLabel: "28y",
            ageMonths: 336,
            statusNote: "108/102 transport readiness"
          }
        ]
      },
      {
        hhId: "HH-TALA-040",
        headName: "Laxmi Jena",
        headOdia: "ଲକ୍ଷ୍ମୀ ଜେନା",
        namePair: { or: "ଲକ୍ଷ୍ମୀ ଜେନା", en: "Laxmi Jena" },
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        sahiPair: { or: "ତଳ ସାହି", en: "Tala Sahi" },
        aliases: ["laxmi jena", "ଲକ୍ଷ୍ମୀ ଜେନା", "chintu", "ଚିଣ୍ଟୁ"],
        summaryNote: "Infant 9m · Measles-rubella first dose due",
        careReminderEn: "Infant (9 months): Measles-Rubella (MR-1) first dose due",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ଶିଶୁ (୯ ମାସ) — ମିଳିମିଳା-ରୁବେଲା (MR-1) ପ୍ରଥମ ଟିକା ବାକି ଅଛି।",
        members: [
          {
            id: "m-040-1",
            name: "Chintu Jena",
            fullName: "Chintu Jena",
            fullOdia: "ଚିଣ୍ଟୁ ଜେନା",
            odia: "ଚିଣ୍ଟୁ",
            namePair: { or: "ଚିଣ୍ଟୁ", en: "Chintu Jena" },
            shortName: "Chintu",
            relation: "Son",
            ageLabel: "9m",
            ageMonths: 9,
            weightKg: 8.1,
            immunisation: "MR-1 due"
          }
        ]
      },
      {
        hhId: "HH-TALA-017",
        headName: "Ghasi Swain",
        headOdia: "ଘାସି ସ୍ୱାଇଁ",
        namePair: { or: "ଘାସି ସ୍ୱାଇଁ", en: "Ghasi Swain" },
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        sahiPair: { or: "ତଳ ସାହି", en: "Tala Sahi" },
        aliases: ["ghasi swain", "ଘାସି ସ୍ୱାଇଁ", "kausalya"],
        summaryNote: "Elderly couple · No children · Nothing due",
        careReminderEn: "No maternal or child health items due for this household",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ଏହି ଘର ପାଇଁ କୌଣସି ଟିକା ବା ଗର୍ଭବତୀ ଯାଞ୍ଚ ବାକି ନାହିଁ।",
        members: [
          {
            id: "m-017-1",
            name: "Ghasi Swain",
            fullName: "Ghasi Swain",
            fullOdia: "ଘାସି ସ୍ୱାଇଁ",
            odia: "ଘାସି",
            namePair: { or: "ଘାସି", en: "Ghasi Swain" },
            shortName: "Ghasi",
            relation: "Head",
            ageLabel: "68y",
            ageMonths: 816
          },
          {
            id: "m-017-2",
            name: "Kausalya Swain",
            fullName: "Kausalya Swain",
            fullOdia: "କୌଶଲ୍ୟା ସ୍ୱାଇଁ",
            odia: "କୌଶଲ୍ୟା",
            namePair: { or: "କୌଶଲ୍ୟା", en: "Kausalya Swain" },
            shortName: "Kausalya",
            relation: "Wife",
            ageLabel: "64y",
            ageMonths: 768
          }
        ]
      },
      {
        hhId: "HH-UPAR-030",
        headName: "Sanatan Das",
        headOdia: "ସନାତନ ଦାସ",
        namePair: { or: "ସନାତନ ଦାସ", en: "Sanatan Das" },
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        sahiPair: { or: "ଉପର ସାହି", en: "Upar Sahi" },
        aliases: ["sanatan das", "ସନାତନ ଦାସ", "rabi", "ରବି", "ravi", "ରଭି"],
        summaryNote: "Twin boys Rabi (10.6 kg) and Ravi (10.2 kg), 2y",
        careReminderEn: "Check both twins separately: Rabi and Ravi (2 years)",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ଯମଜ ପୁଅ ରବି ଓ ରଭି (୨ ବର୍ଷ) ଉଭୟଙ୍କ ଓଜନ ଅଲଗା ଅଲଗା ଯାଞ୍ଚ କରନ୍ତୁ।",
        members: [
          {
            id: "m-030-1",
            name: "Rabi Das",
            fullName: "Rabi Das",
            fullOdia: "ରବି ଦାସ",
            odia: "ରବି",
            namePair: { or: "ରବି", en: "Rabi Das" },
            shortName: "Rabi",
            relation: "Twin son",
            ageLabel: "2y",
            ageMonths: 24,
            weightKg: 10.6,
            muacCm: 13.7
          },
          {
            id: "m-030-2",
            name: "Ravi Das",
            fullName: "Ravi Das",
            fullOdia: "ରଭି ଦାସ",
            odia: "ରଭି",
            namePair: { or: "ରଭି", en: "Ravi Das" },
            shortName: "Ravi",
            relation: "Twin son",
            ageLabel: "2y",
            ageMonths: 24,
            weightKg: 10.2,
            muacCm: 13.5
          }
        ]
      },
      {
        hhId: "HH-TALA-060",
        headName: "Bhagirathi Behera",
        headOdia: "ଭାଗୀରଥି ବେହେରା",
        namePair: { or: "ଭାଗୀରଥି ବେହେରା", en: "Bhagirathi Behera" },
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        sahiPair: { or: "ତଳ ସାହି", en: "Tala Sahi" },
        aliases: ["bhagirathi behera", "ଭାଗୀରଥି ବେହେରା"],
        summaryNote: "Family away for work · Visit pending",
        careReminderEn: "Family was away for work; revisit when returned",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ପରିବାର କାମ ପାଇଁ ବାହାରକୁ ଯାଇଛନ୍ତି — ଫେରିଲେ ଭେଟ କରନ୍ତୁ।",
        members: [
          {
            id: "m-060-1",
            name: "Bhagirathi Behera",
            fullName: "Bhagirathi Behera",
            fullOdia: "ଭାଗୀରଥି ବେହେରା",
            odia: "ଭାଗୀରଥି",
            namePair: { or: "ଭାଗୀରଥି", en: "Bhagirathi Behera" },
            shortName: "Bhagirathi",
            relation: "Head",
            ageLabel: "34y",
            ageMonths: 408,
            statusNote: "Family away for work"
          }
        ]
      },
      {
        hhId: "HH-TALA-025",
        headName: "Rasmita Pradhan",
        headOdia: "ରଶ୍ମିତା ପ୍ରଧାନ",
        namePair: { or: "ରଶ୍ମିତା ପ୍ରଧାନ", en: "Rasmita Pradhan" },
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        sahiPair: { or: "ତଳ ସାହି", en: "Tala Sahi" },
        aliases: ["rasmita pradhan", "ରଶ୍ମିତା ପ୍ରଧାନ", "tutu"],
        summaryNote: "Mother with 2-month-old · Breastfeeding check due",
        careReminderEn: "Rasmita Pradhan (2-month infant): breastfeeding check due",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ରଶ୍ମିତା ପ୍ରଧାନ (୨ ମାସ ଶିଶୁ) — ସ୍ତନ୍ୟପାନ ଯାଞ୍ଚ ବାକି ଅଛି।",
        members: [
          {
            id: "m-025-1",
            name: "Baby Pradhan",
            fullName: "Baby Pradhan",
            fullOdia: "ଶିଶୁ ପ୍ରଧାନ",
            odia: "ଶିଶୁ",
            namePair: { or: "ଶିଶୁ", en: "Baby Pradhan" },
            shortName: "Baby",
            relation: "Infant",
            ageLabel: "2m",
            ageMonths: 2,
            weightKg: 4.8,
            statusNote: "Breastfeeding check due"
          }
        ]
      },
      {
        hhId: "HH-UPAR-004",
        headName: "Dhaneswar Mohanty",
        headOdia: "ଧନେଶ୍ୱର ମହାନ୍ତି",
        namePair: { or: "ଧନେଶ୍ୱର ମହାନ୍ତି", en: "Dhaneswar Mohanty" },
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        sahiPair: { or: "ଉପର ସାହି", en: "Upar Sahi" },
        aliases: ["dhaneswar mohanty", "ଧନେଶ୍ୱର ମହାନ୍ତି", "lipi", "ଲିପି"],
        summaryNote: "Child Lipi 4y (14.2 kg) · Pulse polio campaign day noted",
        careReminderEn: "Lipi (4 years): Pulse Polio booth day reminder",
        careReminderOdia:
          "ମନେରଖନ୍ତୁ: ଲିପି (୪ ବର୍ଷ) — ପଲ୍ସ ପୋଲିଓ ଅଭିଯାନ ଦିନ ମନେ ରଖନ୍ତୁ।",
        members: [
          {
            id: "m-004-1",
            name: "Lipi Mohanty",
            fullName: "Lipi Mohanty",
            fullOdia: "ଲିପି ମହାନ୍ତି",
            odia: "ଲିପି",
            namePair: { or: "ଲିପି", en: "Lipi Mohanty" },
            shortName: "Lipi",
            relation: "Daughter",
            ageLabel: "4y",
            ageMonths: 48,
            weightKg: 14.2,
            statusNote: "Pulse polio campaign day noted"
          }
        ]
      }
    ];

    const visits = [
      // 1. HH-UPAR-019 Ramesh Balia (3 visits)
      {
        id: "seed-019-1",
        hhId: "HH-UPAR-019",
        daysAgo: 14,
        memberName: "Mili",
        weightKg: 7.9,
        muacCm: 13.4,
        immunisation: "OPV-3, Penta-3",
        ancInfo: "Mamata 5m · Td-1 given; Td-2 & IFA due",
        summary: "Mili weight 7.9 kg; Mamata Td-1 completed, Td-2 and IFA due",
        note: "Routine doorstep visit",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-019-2",
        hhId: "HH-UPAR-019",
        daysAgo: 42,
        memberName: "Mamata Balia",
        weightKg: 7.4,
        muacCm: null,
        immunisation: "Td-1 given",
        ancInfo: "Mamata 4m pregnant · ANC registered",
        summary: "Mamata ANC check at sub-centre; Mili 7.4 kg",
        note: "MCP card updated",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-019-3",
        hhId: "HH-UPAR-019",
        daysAgo: 74,
        memberName: "Mili",
        weightKg: 6.8,
        muacCm: null,
        immunisation: "Penta-2",
        ancInfo: "",
        summary: "Mili growth monitoring 6.8 kg; Rinku healthy",
        note: "VHND day",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 2. HH-TALA-052 Ramesh Balia (2 visits)
      {
        id: "seed-052-1",
        hhId: "HH-TALA-052",
        daysAgo: 18,
        memberName: "Bapun",
        weightKg: 11.4,
        muacCm: 14.2,
        immunisation: "Vitamin A",
        ancInfo: "",
        summary: "Bapun 11.4 kg, normal growth; Sabita counselled on diet",
        note: "Tala Sahi round",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-052-2",
        hhId: "HH-TALA-052",
        daysAgo: 51,
        memberName: "Bapun",
        weightKg: 11.1,
        muacCm: 14.0,
        immunisation: "",
        ancInfo: "",
        summary: "Bapun 11.1 kg, MUAC 14.0 cm",
        note: "Routine check",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 3. HH-TALA-031 Sabita Nayak (3 visits) — Pinky prior weight 6.5 kg for longitudinal delta
      {
        id: "seed-031-1",
        hhId: "HH-TALA-031",
        daysAgo: 12,
        memberName: "Pinky",
        weightKg: 6.5,
        muacCm: 12.1,
        immunisation: "",
        ancInfo: "",
        summary: "Pinky 6.5 kg — Underweight — watch",
        note: "Advised energy-dense feeding; follow up in 2 weeks",
        flagLabel: "Underweight — watch",
        flagSeverity: "amber"
      },
      {
        id: "seed-031-2",
        hhId: "HH-TALA-031",
        daysAgo: 38,
        memberName: "Pinky",
        weightKg: 6.3,
        muacCm: 12.0,
        immunisation: "MR-1 given",
        ancInfo: "",
        summary: "Pinky 6.3 kg — Underweight — watch; MR-1 given",
        note: "Informed ANM at VHND",
        flagLabel: "Underweight — watch",
        flagSeverity: "amber"
      },
      {
        id: "seed-031-3",
        hhId: "HH-TALA-031",
        daysAgo: 69,
        memberName: "Pinky",
        weightKg: 6.1,
        muacCm: 12.0,
        immunisation: "",
        ancInfo: "",
        summary: "Pinky 6.1 kg; slow weight gain noted",
        note: "Home feeding counselling",
        flagLabel: "Underweight — watch",
        flagSeverity: "amber"
      },

      // 4. HH-UPAR-008 Bijay Pradhan (3 visits)
      {
        id: "seed-008-1",
        hhId: "HH-UPAR-008",
        daysAgo: 15,
        memberName: "Puja",
        weightKg: 9.8,
        muacCm: 13.8,
        immunisation: "",
        ancInfo: "",
        summary: "Puja 9.8 kg, MUAC 13.8 cm",
        note: "Normal growth band",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-008-2",
        hhId: "HH-UPAR-008",
        daysAgo: 46,
        memberName: "Puja",
        weightKg: 9.6,
        muacCm: 13.7,
        immunisation: "DPT booster-1",
        ancInfo: "",
        summary: "Puja 9.6 kg; DPT booster completed",
        note: "Anganwadi check",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-008-3",
        hhId: "HH-UPAR-008",
        daysAgo: 78,
        memberName: "Puja",
        weightKg: 9.4,
        muacCm: 13.6,
        immunisation: "",
        ancInfo: "",
        summary: "Puja 9.4 kg, active and eating well",
        note: "Routine visit",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 5. HH-UPAR-023 Mamata Behera (2 visits)
      {
        id: "seed-023-1",
        hhId: "HH-UPAR-023",
        daysAgo: 3,
        memberName: "Newborn girl",
        weightKg: 2.8,
        muacCm: null,
        immunisation: "BCG, OPV-0, HepB-0",
        ancInfo: "Day-3 HBNC check done; Day-7 home visit due",
        summary: "Newborn day-3 check: breastfeeding well; day-7 visit due",
        note: "Warmth and exclusive breastfeeding advised",
        flagLabel: "Day-7 visit due",
        flagSeverity: "green"
      },
      {
        id: "seed-023-2",
        hhId: "HH-UPAR-023",
        daysAgo: 6,
        memberName: "Newborn girl",
        weightKg: 2.8,
        muacCm: null,
        immunisation: "Birth doses at CHC",
        ancInfo: "Institutional delivery at Khordha CHC",
        summary: "Newborn girl birth weight 2.8 kg; mother and baby discharged",
        note: "Day-1 registration",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 6. HH-UPAR-011 Kanhei Sahu (4 visits)
      {
        id: "seed-011-1",
        hhId: "HH-UPAR-011",
        daysAgo: 2,
        memberName: "Pratima Sahu",
        weightKg: null,
        muacCm: null,
        hbGdl: 6.4,
        immunisation: "IFA double dose",
        ancInfo: "8 months pregnant · Hb 6.4 g/dL · CHC delivery plan",
        summary: "Severe anemia (Hb 6.4 g/dL) noted; urgent ANM review & CHC referral needed",
        note: "108/102 transport readiness briefed to family",
        flagLabel: "Severe Anemia (Hb 6.4 g/dL) · Refer Now",
        flagSeverity: "red",
        odiaAlertTitle: "ପ୍ରତିମା (୮ ମାସ ଗର୍ଭବତୀ) · Hb ୬.୪ g/dL (ରେଫର୍ କରନ୍ତୁ)",
        enAlertTitle: "Pratima Sahu (ANC 8m) · Hb 6.4 g/dL (Severe Anemia <7.0)",
        anmNotifiedAt: null
      },
      {
        id: "seed-011-2",
        hhId: "HH-UPAR-011",
        daysAgo: 35,
        memberName: "Pratima Sahu",
        weightKg: null,
        muacCm: null,
        immunisation: "Td-2 given",
        ancInfo: "7 months pregnant · ANC-3 completed",
        summary: "ANC-3 completed; iron-rich diet explained",
        note: "BP normal",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-011-3",
        hhId: "HH-UPAR-011",
        daysAgo: 66,
        memberName: "Pratima Sahu",
        weightKg: null,
        muacCm: null,
        immunisation: "Td-1 given",
        ancInfo: "6 months pregnant · ANC-2",
        summary: "ANC-2 check done at sub-centre",
        note: "IFA tablets supplied",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-011-4",
        hhId: "HH-UPAR-011",
        daysAgo: 96,
        memberName: "Pratima Sahu",
        weightKg: null,
        muacCm: null,
        immunisation: "",
        ancInfo: "5 months pregnant · ANC-1",
        summary: "Pregnancy registered; MCP card issued",
        note: "Early check",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 7. HH-TALA-040 Laxmi Jena (3 visits)
      {
        id: "seed-040-1",
        hhId: "HH-TALA-040",
        daysAgo: 16,
        memberName: "Infant (Chintu)",
        weightKg: 8.1,
        muacCm: null,
        immunisation: "Measles-Rubella (MR-1) due",
        ancInfo: "",
        summary: "Infant 9m (8.1 kg); reminded mother for MR-1 first dose",
        note: "Next VHND session",
        flagLabel: "MR-1 due",
        flagSeverity: "green"
      },
      {
        id: "seed-040-2",
        hhId: "HH-TALA-040",
        daysAgo: 47,
        memberName: "Infant (Chintu)",
        weightKg: 7.6,
        muacCm: null,
        immunisation: "",
        ancInfo: "",
        summary: "Complementary feeding started at 6+ months; weight 7.6 kg",
        note: "Routine check",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-040-3",
        hhId: "HH-TALA-040",
        daysAgo: 82,
        memberName: "Infant (Chintu)",
        weightKg: 6.9,
        muacCm: null,
        immunisation: "Penta-3, OPV-3",
        ancInfo: "",
        summary: "Completed 14-week vaccines; weight 6.9 kg",
        note: "VHND session",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 8. HH-TALA-017 Ghasi Swain (2 visits)
      {
        id: "seed-017-1",
        hhId: "HH-TALA-017",
        daysAgo: 25,
        memberName: "Ghasi Swain",
        weightKg: null,
        muacCm: null,
        immunisation: "",
        ancInfo: "",
        summary: "Elderly couple well; no maternal/child items due",
        note: "Nothing due",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-017-2",
        hhId: "HH-TALA-017",
        daysAgo: 62,
        memberName: "Kausalya Swain",
        weightKg: null,
        muacCm: null,
        immunisation: "",
        ancInfo: "",
        summary: "Routine ward check; no changes",
        note: "Nothing due",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 9. HH-UPAR-030 Sanatan Das (3 visits)
      {
        id: "seed-030-1",
        hhId: "HH-UPAR-030",
        daysAgo: 19,
        memberName: "Rabi & Ravi",
        weightKg: 10.6,
        muacCm: 13.7,
        immunisation: "",
        ancInfo: "",
        summary: "Twin boys checked: Rabi 10.6 kg, Ravi 10.2 kg",
        note: "Both feeding well",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-030-2",
        hhId: "HH-UPAR-030",
        daysAgo: 49,
        memberName: "Ravi",
        weightKg: 10.0,
        muacCm: 13.5,
        immunisation: "Vitamin A",
        ancInfo: "",
        summary: "Ravi 10.0 kg; Rabi 10.4 kg; both received Vitamin A",
        note: "Anganwadi check",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-030-3",
        hhId: "HH-UPAR-030",
        daysAgo: 81,
        memberName: "Rabi",
        weightKg: 10.1,
        muacCm: 13.5,
        immunisation: "",
        ancInfo: "",
        summary: "Rabi 10.1 kg, Ravi 9.8 kg",
        note: "Routine visit",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 10. HH-TALA-060 Bhagirathi Behera (2 visits)
      {
        id: "seed-060-1",
        hhId: "HH-TALA-060",
        daysAgo: 21,
        memberName: "Bhagirathi Behera",
        weightKg: null,
        muacCm: null,
        immunisation: "",
        ancInfo: "",
        summary: "House locked; neighbour said family away for seasonal work",
        note: "Visit pending",
        flagLabel: "Visit pending",
        flagSeverity: "green"
      },
      {
        id: "seed-060-2",
        hhId: "HH-TALA-060",
        daysAgo: 55,
        memberName: "Bhagirathi Behera",
        weightKg: null,
        muacCm: null,
        immunisation: "",
        ancInfo: "",
        summary: "Household survey verified before travel",
        note: "Routine check",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 11. HH-TALA-025 Rasmita Pradhan (3 visits)
      {
        id: "seed-025-1",
        hhId: "HH-TALA-025",
        daysAgo: 10,
        memberName: "Baby (2m)",
        weightKg: 4.8,
        muacCm: null,
        immunisation: "OPV-1, Penta-1",
        ancInfo: "Breastfeeding check due",
        summary: "2-month baby 4.8 kg; 6-week vaccines done; breastfeeding check due",
        note: "Mother recovering well",
        flagLabel: "Breastfeeding check",
        flagSeverity: "green"
      },
      {
        id: "seed-025-2",
        hhId: "HH-TALA-025",
        daysAgo: 31,
        memberName: "Baby (2m)",
        weightKg: 4.1,
        muacCm: null,
        immunisation: "",
        ancInfo: "Day-28 HBNC visit",
        summary: "Day-28 visit: good weight gain 4.1 kg",
        note: "Exclusive breastfeeding",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-025-3",
        hhId: "HH-TALA-025",
        daysAgo: 52,
        memberName: "Baby (2m)",
        weightKg: 3.3,
        muacCm: null,
        immunisation: "BCG, OPV-0",
        ancInfo: "Day-7 HBNC visit",
        summary: "Day-7 check normal; baby active",
        note: "Cord healed",
        flagLabel: "",
        flagSeverity: "green"
      },

      // 12. HH-UPAR-004 Dhaneswar Mohanty (2 visits)
      {
        id: "seed-004-1",
        hhId: "HH-UPAR-004",
        daysAgo: 20,
        memberName: "Lipi",
        weightKg: 14.2,
        muacCm: null,
        immunisation: "Pulse Polio campaign day noted",
        ancInfo: "",
        summary: "Lipi 4y (14.2 kg); reminded family for Pulse Polio campaign day",
        note: "Booth at Upar Sahi school",
        flagLabel: "",
        flagSeverity: "green"
      },
      {
        id: "seed-004-2",
        hhId: "HH-UPAR-004",
        daysAgo: 54,
        memberName: "Lipi",
        weightKg: 13.9,
        muacCm: null,
        immunisation: "Albendazole",
        ancInfo: "",
        summary: "Deworming dose given; weight 13.9 kg",
        note: "Anganwadi centre",
        flagLabel: "",
        flagSeverity: "green"
      }
    ];

    return { households, visits };
  }

  // Seeded Ward 2 & Ward 5 comparison data for Khordha Block Supervisor Dashboard
  function buildSeededBlockData() {
    const todayIso = new Date().toISOString().slice(0, 10);
    return {
      workers: [
        {
          id: "w-2",
          nameOdia: "ମିନତୀ ଦାସ",
          nameEn: "Minati Das",
          ward: "Ward 2",
          sourceLabel: "Seeded",
          visitsToday: 8,
          portalEnteredToday: 6
        },
        {
          id: "w-5",
          nameOdia: "ପ୍ରତିମା ସାହୁ",
          nameEn: "Pratima Sahu",
          ward: "Ward 5",
          sourceLabel: "Seeded",
          visitsToday: 6,
          portalEnteredToday: 4
        }
      ],
      alerts: [
        {
          id: "blk-alert-1",
          source: "seeded",
          ward: "Ward 5",
          workerName: "ପ୍ରତିମା ସାହୁ (Ward 5)",
          workerNamePair: { or: "ପ୍ରତିମା ସାହୁ (ୱାର୍ଡ ୫)", en: "Pratima Sahu (Ward 5)" },
          hhId: "HH-W5-014",
          householdName: "Kailash Jena",
          sahi: "Pana Sahi",
          memberName: "Tiki (18m)",
          severity: "red",
          badgeOdia: "ରେଫର୍ କରନ୍ତୁ",
          badgeEn: "Refer (SAM)",
          titleOdia: "ଟିକିର MUAC: ୧୧.୨ cm — ଗୁରୁତର ଅପପୁଷ୍ଟି (NRC/CHC ରେଫର୍)",
          titleEn: "Tiki MUAC: 11.2 cm — Severe acute malnutrition (Refer NRC/CHC)",
          detailEn: "MUAC 11.2 cm (< 11.5 cm severe threshold) · Weight 6.8 kg",
          dateIso: todayIso,
          weightKg: 6.8,
          muacCm: 11.2,
          immAnc: "Referred to Khordha NRC",
          reviewed: false
        },
        {
          id: "blk-alert-2",
          source: "seeded",
          ward: "Ward 2",
          workerName: "ମିନତୀ ଦାସ (Ward 2)",
          workerNamePair: { or: "ମିନତୀ ଦାସ (ୱାର୍ଡ ୨)", en: "Minati Das (Ward 2)" },
          hhId: "HH-W2-027",
          householdName: "Bikash Parida",
          sahi: "Bada Sahi",
          memberName: "Smita Parida (7m pregnant)",
          severity: "amber",
          badgeOdia: "ଯାଞ୍ଚ କରନ୍ତୁ",
          badgeEn: "Check",
          titleOdia: "ସ୍ମିତା ପରିଡ଼ା (୭ ମାସ ଗର୍ଭବତୀ) — ଉଚ୍ଚ BP ଓ କମ୍ Hb ଯାଞ୍ଚ",
          titleEn: "Smita Parida (7m pregnant) — High BP & low Hb review",
          detailEn: "ANC high-risk watch · CHC doctor review scheduled",
          dateIso: todayIso,
          weightKg: "",
          muacCm: "",
          immAnc: "7m pregnant · High-risk ANC",
          reviewed: false
        }
      ]
    };
  }

  // =========================================================================
  // PURE PARSER, THRESHOLD & ODIA-FIRST FORMATTING LOGIC
  // =========================================================================

  function scrubSensitiveIds(rawText) {
    const normalized = fromOdiaDigits(rawText);
    let removed = false;
    const cleaned = normalized.replace(
      /(?<!\d)(?:\d[\s-]?){9,11}\d(?!\d)/g,
      (match) => {
        const digitsOnly = match.replace(/\D/g, "");
        if (digitsOnly.length >= 10 && digitsOnly.length <= 12) {
          removed = true;
          return "[ID removed]";
        }
        return match;
      }
    );
    return {
      text: cleaned.replace(/\s{2,}/g, " ").trim(),
      sensitiveIdRemoved: removed
    };
  }

  function applySelfCorrection(text) {
    const markerRegex =
      /(?:\.{2,}|…|,|\s)*\b(?:na\s+na|sorry)\b[,.\s]*|(?:…|\.{2,}|,|\s)*(?:ନା\s+ନା|ସରି)[,.\s]*/i;
    if (!markerRegex.test(text)) {
      return { correctedText: text, hadCorrection: false };
    }

    const parts = text.split(markerRegex);
    if (parts.length < 2) {
      return { correctedText: text, hadCorrection: false };
    }

    const prefix = parts[0];
    const replacement = parts[parts.length - 1].trim();
    const numUnitTail =
      /(?:\b(?:sadhe|dedha|adhei|shuna|eka|ek|dui|tini|chari|pancha|panch|chha|chhaa|sata|sat|atha|aath|naa|dasa|dash|egara|bara|tera|chauda|pandara|kodiye|pachisa|tirisha|tiris|point|zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+(?:\.\d+)?)\b|(?:ଶୂନ|ଏକ|ଦୁଇ|ତିନି|ଚାରି|ପାଞ୍ଚ|ଛଅ|ସାତ|ଆଠ|ନଅ|ଦଶ|ତିରିଶ|ସାଢ଼େ|ପଏଣ୍ଟ|କିଲୋ|ସେଣ୍ଟିମିଟର))[\s.,]*\b(?:kilo|kg|cm|centimetre|centimeter|masa|months?)?\b[\s.,…]*$/i;

    let trimmedPrefix = prefix;
    for (let i = 0; i < 6; i++) {
      const next = trimmedPrefix.replace(numUnitTail, "").trim();
      if (next === trimmedPrefix) break;
      trimmedPrefix = next;
    }

    return {
      correctedText: `${trimmedPrefix} ${replacement}`
        .replace(/\s{2,}/g, " ")
        .trim(),
      hadCorrection: true
    };
  }

  const NUMBER_WORDS = {
    zero: 0,
    shuna: 0,
    one: 1,
    ek: 1,
    eka: 1,
    two: 2,
    dui: 2,
    three: 3,
    tini: 3,
    tin: 3,
    four: 4,
    chari: 4,
    char: 4,
    five: 5,
    pancha: 5,
    panch: 5,
    six: 6,
    chha: 6,
    chhaa: 6,
    chhao: 6,
    seven: 7,
    sata: 7,
    sat: 7,
    eight: 8,
    atha: 8,
    aath: 8,
    aat: 8,
    nine: 9,
    naa: 9,
    nau: 9,
    ten: 10,
    dasa: 10,
    dash: 10,
    das: 10,
    eleven: 11,
    egara: 11,
    twelve: 12,
    bara: 12,
    thirteen: 13,
    tera: 13,
    fourteen: 14,
    chauda: 14,
    fifteen: 15,
    pandara: 15,
    sixteen: 16,
    shohala: 16,
    seventeen: 17,
    satara: 17,
    eighteen: 18,
    athara: 18,
    nineteen: 19,
    uneisha: 19,
    twenty: 20,
    kodiye: 20,
    twentyfive: 25,
    pachisa: 25,
    thirty: 30,
    tirisha: 30,
    tiris: 30,
    dedha: 1.5,
    adhei: 2.5,
    "ଶୂନ": 0,
    "ଏକ": 1,
    "ଦୁଇ": 2,
    "ତିନି": 3,
    "ଚାରି": 4,
    "ପାଞ୍ଚ": 5,
    "ଛଅ": 6,
    "ସାତ": 7,
    "ଆଠ": 8,
    "ନଅ": 9,
    "ଦଶ": 10,
    "ଏଗାର": 11,
    "ବାର": 12,
    "ତେର": 13,
    "ଚଉଦ": 14,
    "ପନ୍ଦର": 15,
    "ଷୋହଳ": 16,
    "ସତର": 17,
    "ଅଠର": 18,
    "ଉଣେଇଶ": 19,
    "କୋଡ଼ିଏ": 20,
    "ପଚିଶ": 25,
    "ତିରିଶ": 30,
    "ଦେଢ଼": 1.5,
    "ଅଢ଼େଇ": 2.5
  };

  function parseNumberExpression(phrase) {
    const normalized = fromOdiaDigits(phrase)
      .toLowerCase()
      .replace(/[।,;:!?()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!normalized) return null;
    const tokens = normalized.split(" ");

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];

      if (t === "sadhe" || t === "ସାଢ଼େ" || t === "ସାଢେ") {
        const nextTok = tokens[i + 1];
        if (nextTok !== undefined) {
          const base =
            NUMBER_WORDS[nextTok] !== undefined
              ? NUMBER_WORDS[nextTok]
              : /^\d+$/.test(nextTok)
              ? parseInt(nextTok, 10)
              : null;
          if (base !== null) return Math.round((base + 0.5) * 10) / 10;
        }
      }

      if (/^\d+(?:\.\d+)?$/.test(t)) {
        const val = parseFloat(t);
        if (
          tokens[i + 1] &&
          (tokens[i + 1] === "point" ||
            tokens[i + 1] === "ପଏଣ୍ଟ" ||
            tokens[i + 1] === "ଦଶମିକ") &&
          tokens[i + 2]
        ) {
          const frac =
            NUMBER_WORDS[tokens[i + 2]] !== undefined
              ? NUMBER_WORDS[tokens[i + 2]]
              : /^\d+$/.test(tokens[i + 2])
              ? parseInt(tokens[i + 2], 10)
              : null;
          if (frac !== null) return parseFloat(`${Math.floor(val)}.${frac}`);
        }
        return val;
      }

      if (NUMBER_WORDS[t] !== undefined) {
        const base = NUMBER_WORDS[t];
        if (
          tokens[i + 1] &&
          (tokens[i + 1] === "point" ||
            tokens[i + 1] === "ପଏଣ୍ଟ" ||
            tokens[i + 1] === "ଦଶମିକ") &&
          tokens[i + 2]
        ) {
          const frac =
            NUMBER_WORDS[tokens[i + 2]] !== undefined
              ? NUMBER_WORDS[tokens[i + 2]]
              : /^\d+$/.test(tokens[i + 2])
              ? parseInt(tokens[i + 2], 10)
              : null;
          if (frac !== null) return parseFloat(`${base}.${frac}`);
        }
        return base;
      }
    }
    return null;
  }

  /**
   * Looks up the beneficiary's most recent prior reading from IndexedDB visit
   * history before falling back to the stored household member snapshot.
   */
  function getPriorMetricFromHistory(hhId, member, fieldType, visitsList) {
    const visits = Array.isArray(visitsList)
      ? visitsList
      : typeof state !== "undefined" && Array.isArray(state.visits)
      ? state.visits
      : [];
    const keyMap = {
      weight: "weightKg",
      muac: "muacCm",
      hb: "hbGdl"
    };
    const prop = keyMap[fieldType];
    if (!prop) return null;

    if (hhId && visits.length > 0) {
      const mNameLow =
        member && member.name ? member.name.toLowerCase() : "";
      const mShortLow =
        member && member.shortName ? member.shortName.toLowerCase() : "";
      const hhVisits = visits
        .filter((v) => v.hhId === hhId && typeof v[prop] === "number")
        .sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a));

      const exact = hhVisits.find((v) => {
        if (member && v.memberId && v.memberId === member.id) return true;
        const vn = (v.memberName || "").toLowerCase();
        if (!vn) return false;
        return (
          (mNameLow && (vn === mNameLow || vn.includes(mNameLow))) ||
          (mShortLow && (vn === mShortLow || vn.includes(mShortLow)))
        );
      });
      if (exact && typeof exact[prop] === "number") {
        return exact[prop];
      }
    }

    if (member && typeof member[prop] === "number") {
      return member[prop];
    }
    return null;
  }

  /**
   * Evaluates weight, MUAC, maternal Hb, and maternal BP against centralized
   * CLINICAL_RULES with longitudinal delta comparison and implausible-value gating.
   */
  function evaluateMetricFlags(fieldType, newValue, member, options) {
    const opts = options || {};
    const mOdia = tName(
      (member && (member.namePair || member.odia || member.name)) || "ଶିଶୁ",
      "or"
    );
    const mEn = tName(
      (member && (member.namePair || member.shortName || member.name)) || "Child",
      "en"
    );

    if (fieldType === "muac") {
      const rules = CLINICAL_RULES.muac;
      const prevM =
        typeof opts.priorValue === "number"
          ? opts.priorValue
          : member && typeof member.muacCm === "number"
          ? member.muacCm
          : null;
      const fixedFlag = !Number.isInteger(newValue);

      if (newValue < rules.minPlausible || newValue > rules.maxPlausible) {
        const valOr = formatOdiaNumber(newValue, fixedFlag);
        const valEn = fixedFlag ? newValue.toFixed(1) : String(newValue);
        const reasonOdia = "ପିଲାଙ୍କ MUAC ୭–୨୨ cm ଭିତରେ ହୁଏ";
        const reasonEn = "Child MUAC is normally between 7–22 cm";
        return {
          severity: "amber",
          implausible: true,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "Check reading",
          reasonOdia,
          reasonEn,
          odiaLine: `${mOdia}ର MUAC: ${valOr} cm — ${reasonOdia}`,
          enLine: `${mEn} MUAC: ${valEn} cm — ${reasonEn}`,
          flagSummary: `Implausible MUAC ${valEn} cm (expected 7–22 cm)`
        };
      }

      if (newValue < rules.redBelow) {
        return {
          severity: "red",
          implausible: false,
          statusWord: "ରେଫର୍ କରନ୍ତୁ",
          statusWordEn: "Refer (SAM)",
          odiaLine: `${mOdia}ର MUAC: ${formatOdiaNumber(newValue, true)} cm — SAM (<୧୧.୫ cm), NRC/CHC ରେଫର୍ କରନ୍ତୁ`,
          enLine: `${mEn} MUAC: ${newValue.toFixed(1)} cm — SAM (<11.5 cm), refer to NRC/CHC`,
          flagSummary: `Severe MUAC ${newValue.toFixed(1)} cm — Refer (SAM)`
        };
      }

      if (newValue <= rules.amberMax) {
        return {
          severity: "amber",
          implausible: false,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "MAM · Check",
          odiaLine: `${mOdia}ର MUAC: ${formatOdiaNumber(newValue, true)} cm — MAM (୧୧.୫–୧୨.୪ cm), ANM ଙ୍କୁ ଜଣାନ୍ତୁ`,
          enLine: `${mEn} MUAC: ${newValue.toFixed(1)} cm — MAM (11.5–12.4 cm), inform ANM`,
          flagSummary: `Moderate MUAC ${newValue.toFixed(1)} cm — MAM`
        };
      }

      const rangeOr =
        prevM !== null
          ? `${formatOdiaNumber(prevM, true)} → ${formatOdiaNumber(newValue, true)} cm`
          : `${formatOdiaNumber(newValue, true)} cm`;
      const rangeEn =
        prevM !== null
          ? `${prevM.toFixed(1)} → ${newValue.toFixed(1)} cm`
          : `${newValue.toFixed(1)} cm`;
      const isSameMuac = prevM !== null && newValue === prevM;
      return {
        severity: "green",
        implausible: false,
        statusWord: isSameMuac ? "ନିଶ୍ଚିତ" : "ପରିବର୍ତ୍ତିତ",
        statusWordEn: isSameMuac ? "Confirmed" : "Updated",
        odiaLine: `${mOdia}ର MUAC: ${rangeOr}`,
        enLine: `${mEn} MUAC: ${rangeEn}`,
        flagSummary: ""
      };
    }

    if (fieldType === "weight") {
      const rules = CLINICAL_RULES.weight;
      const prev =
        typeof opts.priorValue === "number"
          ? opts.priorValue
          : member && typeof member.weightKg === "number"
          ? member.weightKg
          : null;
      const ageMonths =
        member && typeof member.ageMonths === "number" ? member.ageMonths : 24;
      const isUnderweight = Boolean(member && member.underweightWatch);

      if (newValue < rules.minPlausible || newValue > rules.maxPlausible) {
        const valOr = formatOdiaNumber(newValue, !Number.isInteger(newValue));
        const valEn = Number.isInteger(newValue) ? String(newValue) : newValue.toFixed(1);
        const reasonOdia = "ପିଲାଙ୍କ ଓଜନ ୦.୮–୨୫ kg ଭିତରେ ହୁଏ";
        const reasonEn = "Child weight is normally between 0.8–25 kg";
        return {
          severity: "amber",
          implausible: true,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "Check reading",
          reasonOdia,
          reasonEn,
          odiaLine: `${mOdia}ର ଓଜନ: ${valOr} kg — ${reasonOdia}`,
          enLine: `${mEn} weight: ${valEn} kg — ${reasonEn}`,
          flagSummary: `Implausible weight ${valEn} kg (expected 0.8–25 kg)`
        };
      }

      const delta =
        prev !== null ? Math.round((newValue - prev) * 10) / 10 : null;
      const valOr =
        Number.isInteger(newValue) && !isUnderweight && prev === null
          ? formatOdiaNumber(newValue, false)
          : formatOdiaNumber(newValue, true);
      const valEn =
        Number.isInteger(newValue) && !isUnderweight && prev === null
          ? String(newValue)
          : newValue.toFixed(1);
      const rangeOr =
        prev !== null
          ? `${formatOdiaNumber(prev, true)} → ${valOr} kg`
          : `${valOr} kg`;
      const rangeEn =
        prev !== null ? `${prev.toFixed(1)} → ${valEn} kg` : `${valEn} kg`;

      // Longitudinal Weight Drop (any negative delta from prior recorded weight)
      if (delta !== null && delta < 0) {
        const dropAbs = Math.abs(delta);
        return {
          severity: "amber",
          implausible: false,
          delta,
          statusWord: "ଓଜନ କମିଛି",
          statusWordEn: "Weight drop",
          odiaLine: `${mOdia}ର ଓଜନ: ${formatOdiaNumber(prev, true)} → ${formatOdiaNumber(newValue, true)} kg (−${formatOdiaNumber(dropAbs, true)} · ଓଜନ କମିଛି)`,
          enLine: `${mEn} weight: ${prev.toFixed(1)} → ${newValue.toFixed(1)} kg (−${dropAbs.toFixed(1)} · Weight drop)`,
          flagSummary: `Weight drop ${prev.toFixed(1)} → ${newValue.toFixed(1)} kg (−${dropAbs.toFixed(1)})`,
          underweightAlert: true
        };
      }

      // Newborn low weight (< 2.5 kg)
      if (ageMonths === 0 && newValue < rules.newbornLowBelow) {
        return {
          severity: "amber",
          implausible: false,
          delta,
          statusWord: "କମ୍ ଓଜନ",
          statusWordEn: "Low birth weight",
          odiaLine: `${mOdia}ର ଓଜନ: ${rangeOr} — ନବଜାତ କମ୍ ଓଜନ (<୨.୫ kg), ANM ଙ୍କୁ ଜଣାନ୍ତୁ`,
          enLine: `${mEn} weight: ${rangeEn} — Newborn low weight (<2.5 kg), inform ANM`,
          flagSummary: `Low newborn weight ${newValue.toFixed(1)} kg`,
          underweightAlert: true
        };
      }

      // Large single-visit jump warning
      if (delta !== null && ageMonths < 12 && delta > 1.0) {
        return {
          severity: "amber",
          implausible: false,
          delta,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "Check reading",
          odiaLine: `${mOdia}ର ଓଜନ: ${rangeOr} (+${formatOdiaNumber(delta, true)} · ୧.୦ kg ରୁ ଅଧିକ ବଢ଼ିଛି)`,
          enLine: `${mEn} weight: ${rangeEn} (+${delta.toFixed(1)} · >1.0 kg jump, re-check)`,
          flagSummary: `Infant weight jump +${delta.toFixed(1)} kg`
        };
      }
      if (delta !== null && ageMonths >= 12 && delta > 2.0) {
        return {
          severity: "amber",
          implausible: false,
          delta,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "Check reading",
          odiaLine: `${mOdia}ର ଓଜନ: ${rangeOr} (+${formatOdiaNumber(delta, true)} · ୨.୦ kg ରୁ ଅଧିକ ବଢ଼ିଛି)`,
          enLine: `${mEn} weight: ${rangeEn} (+${delta.toFixed(1)} · >2.0 kg jump, re-check)`,
          flagSummary: `Child weight jump +${delta.toFixed(1)} kg`
        };
      }

      const gainSuffixOr =
        delta !== null && delta > 0
          ? ` (+${formatOdiaNumber(delta, true)})`
          : "";
      const gainSuffixEn =
        delta !== null && delta > 0 ? ` (+${delta.toFixed(1)})` : "";

      const isSameWeight = prev !== null && newValue === prev;
      if (isUnderweight) {
        return {
          severity: "green",
          implausible: false,
          delta,
          statusWord: isSameWeight ? "ନିଶ୍ଚିତ" : "ପରିବର୍ତ୍ତିତ",
          statusWordEn: isSameWeight ? "Confirmed" : "Updated",
          odiaLine: `${mOdia}ର ଓଜନ: ${rangeOr}${gainSuffixOr} (ଏବେ ବି କମ୍ ଅଛି — ANM ଙ୍କୁ ଜଣାନ୍ତୁ)`,
          enLine: `${mEn} weight: ${rangeEn}${gainSuffixEn} (still underweight — inform ANM)`,
          flagSummary: "Underweight — still low (tell ANM)",
          underweightAlert: true
        };
      }

      return {
        severity: "green",
        implausible: false,
        delta,
        statusWord: isSameWeight ? "ନିଶ୍ଚିତ" : "ପରିବର୍ତ୍ତିତ",
        statusWordEn: isSameWeight ? "Confirmed" : "Updated",
        odiaLine: `${mOdia}ର ଓଜନ: ${rangeOr}${gainSuffixOr}`,
        enLine: `${mEn} weight: ${rangeEn}${gainSuffixEn}`,
        flagSummary: ""
      };
    }

    if (fieldType === "hb") {
      const rules = CLINICAL_RULES.hb;
      if (newValue < rules.minPlausible || newValue > rules.maxPlausible) {
        const reasonOdia = "Hb ମାପ ୨.୦–୧୮.୦ g/dL ଭିତରେ ହୁଏ";
        const reasonEn = "Maternal Hb is normally between 2.0–18.0 g/dL";
        return {
          severity: "amber",
          implausible: true,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "Check reading",
          reasonOdia,
          reasonEn,
          odiaLine: `${mOdia}ଙ୍କ Hb: ${formatOdiaNumber(newValue, true)} g/dL — ${reasonOdia}`,
          enLine: `${mEn} Hb: ${newValue.toFixed(1)} g/dL — ${reasonEn}`,
          flagSummary: `Implausible Hb ${newValue.toFixed(1)} g/dL`
        };
      }
      if (newValue < rules.redBelow) {
        return {
          severity: "red",
          implausible: false,
          statusWord: "ରେଫର୍ କରନ୍ତୁ",
          statusWordEn: "Refer (Severe Hb)",
          odiaLine: `${mOdia}ଙ୍କ Hb: ${formatOdiaNumber(newValue, true)} g/dL — ଗୁରୁତର କମ୍ (<୭.୦), CHC ରେଫର୍ କରନ୍ତୁ`,
          enLine: `${mEn} Hb: ${newValue.toFixed(1)} g/dL — Severe anaemia (<7.0), refer to CHC`,
          flagSummary: `Severe low Hb ${newValue.toFixed(1)} g/dL — Refer`
        };
      }
      if (newValue <= rules.amberMax) {
        return {
          severity: "amber",
          implausible: false,
          statusWord: "କମ୍ Hb",
          statusWordEn: "Low Hb",
          odiaLine: `${mOdia}ଙ୍କ Hb: ${formatOdiaNumber(newValue, true)} g/dL — କମ୍ Hb (୭.୦–୧୦.୯), IFA ଓ ANM ଯାଞ୍ଚ`,
          enLine: `${mEn} Hb: ${newValue.toFixed(1)} g/dL — Low Hb (7.0–10.9), check IFA & ANM`,
          flagSummary: `Low Hb ${newValue.toFixed(1)} g/dL`
        };
      }
      return {
        severity: "green",
        implausible: false,
        statusWord: "ପରିବର୍ତ୍ତିତ",
        statusWordEn: "Updated",
        odiaLine: `${mOdia}ଙ୍କ Hb: ${formatOdiaNumber(newValue, true)} g/dL`,
        enLine: `${mEn} Hb: ${newValue.toFixed(1)} g/dL`,
        flagSummary: ""
      };
    }

    if (fieldType === "bp") {
      const rules = CLINICAL_RULES.bp;
      let sys = null;
      let dia = null;
      if (typeof newValue === "object" && newValue !== null) {
        sys = Number(newValue.sys);
        dia = Number(newValue.dia);
      } else if (typeof newValue === "string" && newValue.includes("/")) {
        const parts = fromOdiaDigits(newValue).split("/");
        sys = parseInt(parts[0], 10);
        dia = parseInt(parts[1], 10);
      } else {
        sys = Number(newValue);
        dia = 80;
      }
      const bpStrEn = `${sys}/${dia} mmHg`;
      const bpStrOr = `${toOdiaDigits(sys)}/${toOdiaDigits(dia)} mmHg`;

      if (
        !Number.isFinite(sys) ||
        sys < rules.minPlausibleSys ||
        sys > rules.maxPlausibleSys
      ) {
        const reasonOdia = "BP ସିଷ୍ଟୋଲିକ୍ ୬୦–୨୫୦ mmHg ଭିତରେ ହୁଏ";
        const reasonEn = "Systolic BP is normally between 60–250 mmHg";
        return {
          severity: "amber",
          implausible: true,
          statusWord: "ଯାଞ୍ଚ କରନ୍ତୁ",
          statusWordEn: "Check reading",
          reasonOdia,
          reasonEn,
          odiaLine: `${mOdia}ଙ୍କ BP: ${bpStrOr} — ${reasonOdia}`,
          enLine: `${mEn} BP: ${bpStrEn} — ${reasonEn}`,
          flagSummary: `Implausible BP ${bpStrEn}`
        };
      }
      if (sys >= rules.redSys || dia >= rules.redDia) {
        return {
          severity: "red",
          implausible: false,
          statusWord: "ରେଫର୍ କରନ୍ତୁ",
          statusWordEn: "Refer (High BP)",
          odiaLine: `${mOdia}ଙ୍କ BP: ${bpStrOr} — ଅତ୍ୟଧିକ ଉଚ୍ଚ BP (≥୧୬୦/୧୧୦), CHC ରେଫର୍ କରନ୍ତୁ`,
          enLine: `${mEn} BP: ${bpStrEn} — Severe high BP (≥160/110), refer to CHC`,
          flagSummary: `Severe high BP ${bpStrEn} — Refer`
        };
      }
      if (sys >= rules.amberSys || dia >= rules.amberDia) {
        return {
          severity: "amber",
          implausible: false,
          statusWord: "ଉଚ୍ଚ BP",
          statusWordEn: "High BP",
          odiaLine: `${mOdia}ଙ୍କ BP: ${bpStrOr} — ଉଚ୍ଚ BP (≥୧୪୦/୯୦), ANM ଙ୍କୁ ଜଣାନ୍ତୁ`,
          enLine: `${mEn} BP: ${bpStrEn} — Elevated BP (≥140/90), inform ANM`,
          flagSummary: `Elevated BP ${bpStrEn}`
        };
      }
      return {
        severity: "green",
        implausible: false,
        statusWord: "ପରିବର୍ତ୍ତିତ",
        statusWordEn: "Updated",
        odiaLine: `${mOdia}ଙ୍କ BP: ${bpStrOr}`,
        enLine: `${mEn} BP: ${bpStrEn}`,
        flagSummary: ""
      };
    }

    return {
      severity: "green",
      implausible: false,
      statusWord: "ପରିବର୍ତ୍ତିତ",
      statusWordEn: "Updated",
      odiaLine: "",
      enLine: "",
      flagSummary: ""
    };
  }

  function detectSpokenSahi(text) {
    const lower = String(text || "").toLowerCase();
    if (lower.includes("upar sahi") || text.includes("ଉପର ସାହି")) {
      return "Upar Sahi";
    }
    if (lower.includes("tala sahi") || text.includes("ତଳ ସାହି")) {
      return "Tala Sahi";
    }
    return null;
  }

  function matchHousehold(text, households, locationHint) {
    const lower = text.toLowerCase();
    const spokenSahi = detectSpokenSahi(text);

    const headMatches = households.filter((hh) => {
      const headEn = hh.headName.toLowerCase();
      return lower.includes(headEn) || text.includes(hh.headOdia);
    });

    const isRameshBalia =
      headMatches.length >= 2 &&
      headMatches.every((h) => h.headName === "Ramesh Balia");

    if (isRameshBalia) {
      if (spokenSahi) {
        const exact = headMatches.find((h) => h.sahi === spokenSahi);
        if (exact) {
          return {
            status: "matched",
            household: exact,
            matchReason: `ରମେଶ ବାଲିଆ · ${exact.sahiOdia} (${exact.hhId})`
          };
        }
      }
      return {
        status: "ambiguous",
        candidates: headMatches,
        promptOdia: "କେଉଁ ରମେଶ ବାଲିଆ? ଉପର ସାହି ନା ତଳ ସାହି?",
        promptEn: "Which Ramesh Balia? Upar Sahi or Tala Sahi?",
        locationNote:
          locationHint && locationHint.statusText
            ? locationHint.statusText
            : "ସାହିର ନାମ କୁହାଯାଇନାହିଁ · Sahi not spoken."
      };
    }

    if (headMatches.length === 1) {
      const hh = headMatches[0];
      return {
        status: "matched",
        household: hh,
        matchReason: `${hh.headOdia} · ${hh.sahiOdia} (${hh.hhId})`
      };
    }

    const scored = households
      .map((hh) => {
        let score = 0;
        if (spokenSahi && hh.sahi === spokenSahi) score += 3;
        else if (
          !spokenSahi &&
          locationHint &&
          locationHint.nearestHamlet &&
          locationHint.strength === "strong" &&
          hh.sahi === locationHint.nearestHamlet
        ) {
          score += 1;
        }
        for (const alias of hh.aliases || []) {
          if (alias && (lower.includes(alias.toLowerCase()) || text.includes(alias))) {
            score += alias.includes(" ") ? 8 : 5;
          }
        }
        for (const m of hh.members || []) {
          const shortLow = (m.shortName || "").toLowerCase();
          if (shortLow && lower.includes(shortLow)) score += 4;
          else if (m.odia && text.includes(m.odia)) score += 5;
        }
        return { hh, score };
      })
      .filter((item) => item.score >= 4)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) {
      return {
        status: "unmatched",
        candidates: households.slice(0, 4),
        matchReason: "ୱାର୍ଡ ୪ ର ଘର ଚିହ୍ନଟ ହୋଇପାରିଲା ନାହିଁ।"
      };
    }

    if (scored.length >= 2 && scored[0].score === scored[1].score) {
      return {
        status: "ambiguous",
        candidates: [scored[0].hh, scored[1].hh],
        promptOdia: "କେଉଁ ଘର? ଦୟାକରି ଠିକ୍ ଘର ବାଛନ୍ତୁ।",
        promptEn: "Which household? Please select below.",
        locationNote: "ସମାନ ନାମ ମିଳିଛି।"
      };
    }

    const top = scored[0].hh;
    return {
      status: "matched",
      household: top,
      matchReason: `${top.headOdia} · ${top.sahiOdia} (${top.hhId})`
    };
  }

  function splitClauses(text) {
    return text
      .split(
        /[।!?\n]+|(?<![0-9୦-୯])\.(?![0-9୦-୯])|,\s+(?=(?:polio|aau|ବାହୁ|ଓଜନ|weight|muac|stri|mamata|pinky|puja|mili|rabi|ravi))/i
      )
      .map((c) => c.trim())
      .filter(Boolean);
  }

  function resolveTargetChild(household, text, preferredClause) {
    const members = household.members || [];
    const findInText = (src, onlyChildren) => {
      if (!src) return null;
      const lower = src.toLowerCase();
      for (const m of members) {
        if (onlyChildren && !(typeof m.ageMonths === "number" && m.ageMonths <= 72)) {
          continue;
        }
        if (
          (m.shortName && lower.includes(m.shortName.toLowerCase())) ||
          (m.odia && src.includes(m.odia))
        ) {
          return m;
        }
      }
      return null;
    };

    return (
      findInText(preferredClause, true) ||
      findInText(preferredClause, false) ||
      findInText(text, true) ||
      members.find((m) => typeof m.ageMonths === "number" && m.ageMonths <= 72) ||
      findInText(text, false) ||
      members[0] ||
      null
    );
  }

  function resolvePregnantMember(household, text) {
    const lower = text.toLowerCase();
    const members = household.members || [];
    const byName = members.find(
      (m) =>
        m.pregnantMonths !== undefined &&
        ((m.shortName && lower.includes(m.shortName.toLowerCase())) ||
          (m.odia && text.includes(m.odia)))
    );
    if (byName) return byName;
    return members.find((m) => m.pregnantMonths !== undefined) || null;
  }

  function parseVisitForHousehold(
    rawTranscript,
    household,
    visitsList,
    anchoredMemberId
  ) {
    const scrubbed = scrubSensitiveIds(rawTranscript);
    const corrected = applySelfCorrection(scrubbed.text);
    const parseSource = corrected.correctedText;
    const rawClauses = splitClauses(scrubbed.text);
    const cleanClauses = splitClauses(parseSource);

    const changes = [];
    const anchoredMember = anchoredMemberId
      ? (household.members || []).find((m) => m.id === anchoredMemberId) || null
      : null;

    // 1. Weight
    const weightRegex = /(?:weight|ojana|ଓଜନ|kilo|କିଲୋ|\bkg\b)/i;
    const weightClauseClean = cleanClauses.find((c) => weightRegex.test(c)) || "";
    const weightClauseOriginal =
      rawClauses.find((c) => weightRegex.test(c)) || scrubbed.text;
    const explicitWeightMember = resolveTargetChild(
      household,
      parseSource,
      weightClauseClean
    );
    const targetChild =
      anchoredMember &&
      !(
        explicitWeightMember &&
        explicitWeightMember.id !== anchoredMember.id &&
        ((explicitWeightMember.shortName &&
          parseSource
            .toLowerCase()
            .includes(explicitWeightMember.shortName.toLowerCase())) ||
          (explicitWeightMember.odia &&
            parseSource.includes(explicitWeightMember.odia)))
      )
        ? anchoredMember
        : explicitWeightMember;

    if (weightClauseClean) {
      const weightMatch = weightClauseClean.match(
        /(?:weight|ojana|ଓଜନ)(?:[^,।.]|\.(?=[0-9୦-୯]))*|(?:\S+\s+){0,4}(?:kilo|କିଲୋ|kg)/i
      );
      const weightSegment = weightMatch ? weightMatch[0] : weightClauseClean;
      const weightVal = parseNumberExpression(weightSegment);

      if (weightVal !== null && weightVal > 0 && weightVal < 150 && targetChild) {
        const priorW = getPriorMetricFromHistory(
          household.hhId,
          targetChild,
          "weight",
          visitsList
        );
        const evalRes = evaluateMetricFlags("weight", weightVal, targetChild, {
          priorValue: priorW
        });

        changes.push({
          id: "weight",
          fieldType: "weight",
          memberId: targetChild.id,
          memberName: targetChild.name,
          memberOdia: targetChild.odia || targetChild.name,
          labelOdia: `${targetChild.odia || targetChild.name}ର ଓଜନ`,
          labelEn: `${targetChild.shortName || targetChild.name} weight`,
          unit: "kg",
          beforeValue: priorW,
          value: weightVal,
          editable: true,
          severity: evalRes.severity,
          implausible: Boolean(evalRes.implausible),
          reasonOdia: evalRes.reasonOdia || "",
          reasonEn: evalRes.reasonEn || "",
          delta: evalRes.delta !== undefined ? evalRes.delta : null,
          statusWord: evalRes.statusWord,
          statusWordEn: evalRes.statusWordEn || "Updated",
          odiaLine: evalRes.odiaLine,
          enLine: evalRes.enLine,
          flagSummary: evalRes.flagSummary,
          underweightAlert: Boolean(evalRes.underweightAlert),
          spokenPhrase: weightClauseOriginal.trim()
        });
      }
    }

    // 2. MUAC
    const muacRegex = /(?:muac|bahu|ବାହୁ|arm|cm\b|ସେଣ୍ଟିମିଟର|centimet)/i;
    const muacClauseClean = cleanClauses.find((c) => muacRegex.test(c)) || "";
    const muacClauseOriginal =
      rawClauses.find((c) => muacRegex.test(c)) || scrubbed.text;
    const muacChild =
      resolveTargetChild(household, parseSource, muacClauseClean) || targetChild;

    if (muacClauseClean) {
      const muacMatch = muacClauseClean.match(
        /(?:muac|bahu(?:\s+map)?|ବାହୁର\s+ମାପ|ବାହୁ|arm)(?:[^,।.]|\.(?=[0-9୦-୯]))*/i
      );
      const muacSegment = muacMatch ? muacMatch[0] : muacClauseClean;
      const muacVal = parseNumberExpression(muacSegment);

      if (muacVal !== null && muacVal > 0 && muacChild) {
        const priorM = getPriorMetricFromHistory(
          household.hhId,
          muacChild,
          "muac",
          visitsList
        );
        const evalRes = evaluateMetricFlags("muac", muacVal, muacChild, {
          priorValue: priorM
        });

        changes.push({
          id: "muac",
          fieldType: "muac",
          memberId: muacChild.id,
          memberName: muacChild.name,
          memberOdia: muacChild.odia || muacChild.name,
          labelOdia: `${muacChild.odia || muacChild.name}ର MUAC`,
          labelEn: `${muacChild.shortName || muacChild.name} MUAC`,
          unit: "cm",
          beforeValue: priorM,
          value: muacVal,
          editable: true,
          severity: evalRes.severity,
          implausible: Boolean(evalRes.implausible),
          reasonOdia: evalRes.reasonOdia || "",
          reasonEn: evalRes.reasonEn || "",
          statusWord: evalRes.statusWord,
          statusWordEn: evalRes.statusWordEn || "Updated",
          odiaLine: evalRes.odiaLine,
          enLine: evalRes.enLine,
          flagSummary: evalRes.flagSummary,
          spokenPhrase: muacClauseOriginal.trim()
        });
      }
    }

    // 2b. Maternal Haemoglobin (Hb)
    const hbRegex = /(?:\bhb\b|haemoglobin|hemoglobin|ହିମୋଗ୍ଲୋବିନ୍)/i;
    const hbClauseClean = cleanClauses.find((c) => hbRegex.test(c)) || "";
    if (hbClauseClean) {
      const hbSegMatch = hbClauseClean.match(
        /(?:\bhb\b|haemoglobin|hemoglobin|ହିମୋଗ୍ଲୋବିନ୍)(?:[^,।.]|\.(?=[0-9୦-୯]))*/i
      );
      const hbVal = parseNumberExpression(hbSegMatch ? hbSegMatch[0] : hbClauseClean);
      const pregMember =
        (anchoredMember && anchoredMember.pregnantMonths !== undefined
          ? anchoredMember
          : null) ||
        resolvePregnantMember(household, parseSource) ||
        anchoredMember ||
        (household.members && household.members[0]) ||
        null;
      if (hbVal !== null && hbVal > 0 && pregMember) {
        const priorHb = getPriorMetricFromHistory(
          household.hhId,
          pregMember,
          "hb",
          visitsList
        );
        const evalRes = evaluateMetricFlags("hb", hbVal, pregMember, {
          priorValue: priorHb
        });
        changes.push({
          id: "hb",
          fieldType: "hb",
          memberId: pregMember.id,
          memberName: pregMember.name,
          memberOdia: pregMember.odia || pregMember.name,
          labelOdia: `${pregMember.odia || pregMember.name}ଙ୍କ Hb`,
          labelEn: `${pregMember.shortName || pregMember.name} Hb`,
          unit: "g/dL",
          beforeValue: priorHb,
          value: hbVal,
          editable: true,
          severity: evalRes.severity,
          implausible: Boolean(evalRes.implausible),
          reasonOdia: evalRes.reasonOdia || "",
          reasonEn: evalRes.reasonEn || "",
          statusWord: evalRes.statusWord,
          statusWordEn: evalRes.statusWordEn || "Updated",
          odiaLine: evalRes.odiaLine,
          enLine: evalRes.enLine,
          flagSummary: evalRes.flagSummary,
          spokenPhrase: hbClauseClean.trim()
        });
      }
    }

    // 2c. Maternal Blood Pressure (BP)
    const bpMatch = fromOdiaDigits(parseSource).match(
      /(?:\bbp\b|blood\s*pressure|ରକ୍ତଚାପ)[^0-9]{0,12}(\d{2,3})\s*(?:\/|by)\s*(\d{2,3})/i
    );
    if (bpMatch) {
      const sys = parseInt(bpMatch[1], 10);
      const dia = parseInt(bpMatch[2], 10);
      const pregMember =
        (anchoredMember && anchoredMember.pregnantMonths !== undefined
          ? anchoredMember
          : null) ||
        resolvePregnantMember(household, parseSource) ||
        anchoredMember ||
        (household.members && household.members[0]) ||
        null;
      if (pregMember && Number.isFinite(sys) && Number.isFinite(dia)) {
        const evalRes = evaluateMetricFlags("bp", { sys, dia }, pregMember);
        changes.push({
          id: "bp",
          fieldType: "bp",
          memberId: pregMember.id,
          memberName: pregMember.name,
          memberOdia: pregMember.odia || pregMember.name,
          labelOdia: `${pregMember.odia || pregMember.name}ଙ୍କ BP`,
          labelEn: `${pregMember.shortName || pregMember.name} BP`,
          unit: "mmHg",
          beforeValue: "",
          value: `${sys}/${dia}`,
          editable: false,
          severity: evalRes.severity,
          implausible: Boolean(evalRes.implausible),
          reasonOdia: evalRes.reasonOdia || "",
          reasonEn: evalRes.reasonEn || "",
          statusWord: evalRes.statusWord,
          statusWordEn: evalRes.statusWordEn || "Updated",
          odiaLine: evalRes.odiaLine,
          enLine: evalRes.enLine,
          flagSummary: evalRes.flagSummary,
          spokenPhrase: bpMatch[0].trim()
        });
      }
    }

    // 3. Polio / Measles-Rubella Immunisation
    if (/polio|ପୋଲିଓ/i.test(parseSource)) {
      const phrase =
        rawClauses.find((c) => /polio|ପୋଲିଓ/i.test(c)) || "polio drop neichi";
      const mOdia = targetChild ? targetChild.odia || targetChild.name : household.headOdia;
      const mEn = targetChild ? targetChild.shortName || targetChild.name : household.headName;
      changes.push({
        id: "immunisation-polio",
        fieldType: "immunisation",
        memberId: targetChild ? targetChild.id : "",
        memberName: targetChild ? targetChild.name : household.headName,
        memberOdia: mOdia,
        labelOdia: `${mOdia}ର ପୋଲିଓ ବୁନ୍ଦା`,
        labelEn: `${mEn} polio drop`,
        unit: "",
        beforeValue: "",
        value: "Polio drop given",
        editable: false,
        severity: "green",
        implausible: false,
        statusWord: "ପରିବର୍ତ୍ତିତ",
        statusWordEn: "Updated",
        odiaLine: `${mOdia}ର ପୋଲିଓ ବୁନ୍ଦା: ଦିଆଯାଇଛି`,
        enLine: `${mEn} polio drop: Given`,
        flagSummary: "",
        spokenPhrase: phrase.trim()
      });
    }

    if (/measles|rubella|\bmr[\s-]?1\b|ମିଳିମିଳା/i.test(parseSource)) {
      const phrase =
        rawClauses.find((c) => /measles|rubella|\bmr|ମିଳିମିଳା/i.test(c)) ||
        parseSource;
      const mOdia = targetChild ? targetChild.odia || targetChild.name : household.headOdia;
      const mEn = targetChild ? targetChild.shortName || targetChild.name : household.headName;
      changes.push({
        id: "immunisation-mr",
        fieldType: "immunisation",
        memberId: targetChild ? targetChild.id : "",
        memberName: targetChild ? targetChild.name : household.headName,
        memberOdia: mOdia,
        labelOdia: `${mOdia}ର MR-1 ଟିକା`,
        labelEn: `${mEn} MR-1 vaccine`,
        unit: "",
        beforeValue: "",
        value: "MR-1 given",
        editable: false,
        severity: "green",
        implausible: false,
        statusWord: "ପରିବର୍ତ୍ତିତ",
        statusWordEn: "Updated",
        odiaLine: `${mOdia}ର MR-1 ଟିକା: ଦିଆଯାଇଛି`,
        enLine: `${mEn} MR-1 vaccine: Given`,
        flagSummary: "",
        spokenPhrase: phrase.trim()
      });
    }

    // 4. Maternal ANC / Pregnancy months
    if (/pregnant|ଗର୍ଭବତୀ|masa|ମାସ|anc/i.test(parseSource)) {
      const pregMatch = parseSource.match(
        /(?:\S+\s+)?(?:pregnant|ଗର୍ଭବତୀ)|(?:\S+\s+){1,2}(?:masa|months?|ମାସ)(?:\s+pregnant|\s+ଗର୍ଭବତୀ)?/i
      );
      const pregMember = resolvePregnantMember(household, parseSource);
      const monthsVal = pregMatch ? parseNumberExpression(pregMatch[0]) : null;
      if (pregMember && monthsVal !== null && monthsVal >= 1 && monthsVal <= 9) {
        const phrase =
          rawClauses.find((c) => /pregnant|ଗର୍ଭବତୀ|masa|ମାସ/i.test(c)) ||
          pregMatch[0];
        const mOdia = pregMember.odia || pregMember.shortName || pregMember.name;
        const mEn = pregMember.shortName || pregMember.name;
        const isSameAnc =
          typeof pregMember.pregnantMonths === "number" &&
          monthsVal === pregMember.pregnantMonths;
        changes.push({
          id: "anc-months",
          fieldType: "anc",
          memberId: pregMember.id,
          memberName: pregMember.name,
          memberOdia: mOdia,
          labelOdia: `${mOdia}ଙ୍କ ଗର୍ଭାବସ୍ଥା`,
          labelEn: `${mEn} pregnancy`,
          unit: "months",
          beforeValue: pregMember.pregnantMonths,
          value: monthsVal,
          editable: true,
          severity: "green",
          implausible: false,
          statusWord: isSameAnc ? "ନିଶ୍ଚିତ" : "ପରିବର୍ତ୍ତିତ",
          statusWordEn: isSameAnc ? "Confirmed" : "Updated",
          odiaLine: `${mOdia}ଙ୍କ ଗର୍ଭାବସ୍ଥା: ${formatOdiaNumber(monthsVal, false)} ମାସ`,
          enLine: `${mEn} pregnancy: ${monthsVal} months`,
          flagSummary: "",
          spokenPhrase: phrase.trim()
        });
      }
    }

    // 5. Breastfeeding check
    if (/breastfeed|ସ୍ତନ୍ୟପାନ/i.test(parseSource)) {
      changes.push({
        id: "breastfeeding",
        fieldType: "note",
        memberId: targetChild ? targetChild.id : "",
        memberName: targetChild ? targetChild.name : household.headName,
        memberOdia: targetChild ? targetChild.odia : household.headOdia,
        labelOdia: "ସ୍ତନ୍ୟପାନ ଯାଞ୍ଚ",
        labelEn: "Breastfeeding check",
        unit: "",
        beforeValue: "",
        value: "Breastfeeding checked",
        editable: false,
        severity: "green",
        implausible: false,
        statusWord: "ପରିବର୍ତ୍ତିତ",
        statusWordEn: "Updated",
        odiaLine: "ସ୍ତନ୍ୟପାନ ଯାଞ୍ଚ: ସମ୍ପୂର୍ଣ୍ଣ ହୋଇଛି",
        enLine: "Breastfeeding check: Completed",
        flagSummary: "",
        spokenPhrase: scrubbed.text
      });
    }

    // Script-aware provenance for scripted Demo samples only (real mic/typed stays 100% verbatim)
    const matchedDemo = findMatchingDemoSample(rawTranscript);
    if (matchedDemo) {
      const orClauses = splitClauses(matchedDemo.transcriptOr || "");
      const enClauses = splitClauses(matchedDemo.transcriptEn || "");
      const matchClause = (clauses, rx, fallback) =>
        clauses.find((cl) => rx.test(cl)) || fallback;
      for (const ch of changes) {
        if (ch.fieldType === "weight") {
          ch.spokenPhraseOr = matchClause(
            orClauses,
            /ଓଜନ|କିଲୋ/i,
            matchedDemo.transcriptOr
          );
          ch.spokenPhraseEn = matchClause(
            enClauses,
            /weight|ojana|kilo/i,
            matchedDemo.transcriptEn
          );
        } else if (ch.fieldType === "muac") {
          ch.spokenPhraseOr = matchClause(
            orClauses,
            /ବାହୁ|ସେଣ୍ଟିମିଟର|muac/i,
            matchedDemo.transcriptOr
          );
          ch.spokenPhraseEn = matchClause(
            enClauses,
            /bahu|centimet|cm|muac/i,
            matchedDemo.transcriptEn
          );
        } else if (ch.fieldType === "immunisation") {
          ch.spokenPhraseOr = matchClause(
            orClauses,
            /ପୋଲିଓ|ମିଳିମିଳା|ଟିକା/i,
            matchedDemo.transcriptOr
          );
          ch.spokenPhraseEn = matchClause(
            enClauses,
            /polio|measles|mr/i,
            matchedDemo.transcriptEn
          );
        } else if (ch.fieldType === "anc") {
          ch.spokenPhraseOr = matchClause(
            orClauses,
            /ଗର୍ଭବତୀ|ମାସ|ମମତା/i,
            matchedDemo.transcriptOr
          );
          ch.spokenPhraseEn = matchClause(
            enClauses,
            /pregnant|masa|mamata/i,
            matchedDemo.transcriptEn
          );
        }
      }
    }

    const odiaCaption = buildCaption(household, changes, "or");
    const enCaption = buildCaption(household, changes, "en");

    return {
      cleanedTranscript: scrubbed.text,
      demoTranscriptOr: matchedDemo ? matchedDemo.transcriptOr : "",
      demoTranscriptEn: matchedDemo ? matchedDemo.transcriptEn : "",
      sensitiveIdRemoved: scrubbed.sensitiveIdRemoved,
      hadSelfCorrection: corrected.hadCorrection,
      changes,
      odiaCaption,
      enCaption
    };
  }

  function buildCaption(household, changes, lang) {
    const useLang = lang || "or";
    const head = tName(household.namePair || (useLang === "en" ? household.headName : household.headOdia), useLang);
    const sahi = tName(household.sahiPair || (useLang === "en" ? household.sahi : household.sahiOdia), useLang);
    if (!changes || changes.length === 0) {
      return useLang === "en"
        ? `${head} (${sahi}): No new changes found.`
        : `${head} ଘର (${sahi}): କୌଣସି ନୂଆ ପରିବର୍ତ୍ତନ ମିଳିଲା ନାହିଁ।`;
    }
    const items = changes.map((c) => (useLang === "en" ? c.enLine || c.odiaLine : c.odiaLine));
    return useLang === "en"
      ? `${head} (${sahi}): ${items.join(" · ")}.`
      : `${head} ଘର (${sahi}): ${items.join(" · ")}।`;
  }

  function buildOdiaCaption(household, changes) {
    return buildCaption(household, changes, "or");
  }

  function buildSpokenVerificationSummary(household, changes, lang) {
    const useLang = lang || "or";
    if (!changes || changes.length === 0) {
      return buildCaption(household, changes, useLang);
    }
    const parts = changes.map((c) => {
      const mName = useLang === "en" ? c.memberName : c.memberOdia || c.memberName;
      if (c.fieldType === "weight") {
        if (c.implausible) {
          return useLang === "en"
            ? `${mName} weight ${c.value} kg looks out of range.`
            : `${mName}ର ଓଜନ ${formatOdiaNumber(c.value, false)} kg ଠିକ୍ ଲାଗୁନାହିଁ।`;
        }
        if (typeof c.delta === "number" && c.delta < 0) {
          return useLang === "en"
            ? `${mName} weight is ${c.value} kg, lower than the previous visit.`
            : `${mName}ର ଓଜନ ${formatOdiaNumber(c.value, true)} kg, ଗତ ଭେଟଠାରୁ କମ୍ ଅଛି।`;
        }
        return useLang === "en"
          ? `${mName} weight is ${c.value} kg.`
          : `${mName}ର ଓଜନ ${formatOdiaNumber(c.value, true)} kg।`;
      }
      if (c.fieldType === "muac") {
        if (c.implausible) {
          return useLang === "en"
            ? `${mName} MUAC ${c.value} cm is outside the 7 to 22 cm range. Please check.`
            : `${mName}ର MUAC ${formatOdiaNumber(c.value, false)} cm ୭ ରୁ ୨୨ cm ଭିତରେ ନାହିଁ, ଦୟାକରି ଯାଞ୍ଚ କରନ୍ତୁ।`;
        }
        return useLang === "en"
          ? `${mName} MUAC is ${c.value} cm.`
          : `${mName}ର MUAC ${formatOdiaNumber(c.value, true)} cm।`;
      }
      return useLang === "en" ? c.enLine || c.odiaLine : c.odiaLine;
    });
    const ask =
      useLang === "en" ? "Does that look right?" : "ଠିକ୍ ଅଛି କି?";
    return `${parts.join(" ")} ${ask}`;
  }

  // =========================================================================
  // INDEXEDDB LAYER (households, visits, unified pendingQueue for audio/photo)
  // =========================================================================

  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("households")) {
          db.createObjectStore("households", { keyPath: "hhId" });
        }
        if (!db.objectStoreNames.contains("visits")) {
          const visitStore = db.createObjectStore("visits", { keyPath: "id" });
          visitStore.createIndex("hhId", "hhId", { unique: false });
        }
        if (!db.objectStoreNames.contains("pendingQueue")) {
          const pqStore = db.createObjectStore("pendingQueue", {
            keyPath: "id"
          });
          pqStore.createIndex("by_status", "status", { unique: false });
          pqStore.createIndex("by_createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = (event) => {
        dbInstance = event.target.result;
        resolve(dbInstance);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGetAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(storeName, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbDelete(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbClear(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function seedDatabaseIfEmpty(forceReset) {
    const existing = forceReset ? [] : await dbGetAll("households");
    if (!forceReset && existing.length >= 12) {
      // Upgrade seamlessly if upgrading from v2.0 DB (missing dual-script namePair or old Pinky 6.0 kg seed)
      const pinkyHh = existing.find((h) => h.hhId === "HH-TALA-031");
      const oldPinky =
        pinkyHh &&
        pinkyHh.members &&
        pinkyHh.members[0] &&
        pinkyHh.members[0].weightKg === 6.0;
      const needsFullReset =
        !existing.some((h) => h.namePair) || Boolean(oldPinky);
      if (!needsFullReset) {
        // Non-destructive v2.6/v3.0 -> v3.1 data upgrade (Sabita mother, Pratima Hb 6.4, full surnames & ବାଲିଆ spelling)
        const needsV3Patch =
          (pinkyHh && !(pinkyHh.members || []).some((m) => m.id === "m-031-2")) ||
          existing.some(
            (h) =>
              h.hhId === "HH-UPAR-011" &&
              !(h.members || []).some((m) => m.id === "m-011-2")
          ) ||
          existing.some(
            (h) =>
              (h.headOdia && h.headOdia.includes("ବଳିଆ")) ||
              (h.members || []).some((m) => !m.fullOdia)
          );
        if (needsV3Patch) {
          const fresh = buildSeedData();
          const freshMap = new Map(fresh.households.map((fh) => [fh.hhId, fh]));
          const freshRedVisit = fresh.visits.find((v) => v.id === "seed-011-1");
          for (const curHh of existing) {
            const fh = freshMap.get(curHh.hhId);
            if (!fh) continue;
            let dirty = false;
            if (curHh.headOdia && curHh.headOdia.includes("ବଳିଆ")) {
              curHh.headOdia = fh.headOdia;
              curHh.namePair = fh.namePair;
              curHh.priorityOdia = fh.priorityOdia;
              curHh.priorityPair = fh.priorityPair;
              curHh.aliases = fh.aliases;
              dirty = true;
            }
            const curMembers = curHh.members || [];
            for (const fm of fh.members || []) {
              const existingM = curMembers.find((m) => m.id === fm.id);
              if (!existingM) {
                curMembers.push(fm);
                dirty = true;
              } else if (!existingM.fullOdia || !existingM.fullName) {
                existingM.fullName = fm.fullName;
                existingM.fullOdia = fm.fullOdia;
                existingM.name = fm.name;
                existingM.namePair = fm.namePair;
                dirty = true;
              }
            }
            if (curHh.hhId === "HH-UPAR-011" && dirty && freshRedVisit) {
              await dbPut("visits", freshRedVisit);
            }
            if (dirty) {
              curHh.members = curMembers;
              await dbPut("households", curHh);
            }
          }
        }
        return;
      }
      forceReset = true;
    }
    const { households, visits } = buildSeedData();
    if (forceReset) {
      const dbForReset = await openDB();
      await dbClear("households");
      await dbClear("visits");
      await dbClear("pendingQueue");
      if (dbForReset.objectStoreNames.contains("audioQueue")) {
        await dbClear("audioQueue");
      }
    }
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["households", "visits"], "readwrite");
      const hhStore = tx.objectStore("households");
      const vStore = tx.objectStore("visits");
      for (const hh of households) hhStore.put(hh);
      for (const v of visits) vStore.put(v);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // =========================================================================
  // AUDIO BLOB FACTORY, CANVAS PHOTO COMPRESSION & GEOLOCATION HINT
  // =========================================================================

  function createDemoAudioBlob(scriptText) {
    const sampleRate = 8000;
    const numSamples = 1600;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);

    const blob = new Blob([buffer], { type: "audio/wav" });
    demoBlobTexts.set(blob, scriptText);
    return blob;
  }

  /**
   * Compresses a paper-note photo on an HTML5 <canvas> (max 1024px, JPEG 0.75)
   * without loading any heavy client OCR model.
   */
  function compressPaperNotePhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image"));
        img.onload = () => {
          const maxDim = 1024;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(new Error("Compression failed"));
                return;
              }
              resolve({ blob, width: w, height: h, dataUrl: canvas.toDataURL("image/jpeg", 0.75) });
            },
            "image/jpeg",
            0.75
          );
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function getLocationHint() {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        resolve({
          nearestHamlet: null,
          accuracyBand: null,
          strength: "none",
          statusText: "Location unclear — please say the Sahi"
        });
        return;
      }

      let bestFix = null;
      let settled = false;
      let watchId = null;

      function finish() {
        if (settled) return;
        settled = true;
        if (watchId !== null) {
          try {
            navigator.geolocation.clearWatch(watchId);
          } catch (_e) {}
        }
        if (!bestFix) {
          resolve({
            nearestHamlet: null,
            accuracyBand: null,
            strength: "none",
            statusText: "Location unclear — please say the Sahi"
          });
          return;
        }

        const { latitude, longitude, accuracy } = bestFix;
        const distFromWard = haversineMeters(
          latitude,
          longitude,
          WARD4_CENTRE.lat,
          WARD4_CENTRE.lng
        );
        if (distFromWard > 5000) {
          resolve({
            nearestHamlet: null,
            accuracyBand: null,
            strength: "ignored",
            statusText: "Outside Ward 4 · location ignored"
          });
          return;
        }

        const nearest = SAHI_POINTS.reduce((closest, point) => {
          const d = haversineMeters(latitude, longitude, point.lat, point.lng);
          if (!closest || d < closest.dist) return { name: point.name, dist: d };
          return closest;
        }, null);

        const roundedAcc = Math.round(accuracy);
        if (accuracy <= 50) {
          resolve({
            nearestHamlet: nearest ? nearest.name : null,
            accuracyBand: `±${roundedAcc} m`,
            strength: "strong",
            statusText: `Location · ${nearest.name} · ±${roundedAcc} m`
          });
        } else if (accuracy <= 150) {
          resolve({
            nearestHamlet: nearest ? nearest.name : null,
            accuracyBand: `±${roundedAcc} m`,
            strength: "weak",
            statusText: `Location approximate · ±${roundedAcc} m`
          });
        } else {
          resolve({
            nearestHamlet: null,
            accuracyBand: `±${roundedAcc} m`,
            strength: "none",
            statusText: "Location unclear — please say the Sahi"
          });
        }
      }

      const timer = setTimeout(finish, 8000);
      try {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            if (!pos || !pos.coords) return;
            if (!bestFix || pos.coords.accuracy < bestFix.accuracy) {
              bestFix = {
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy
              };
            }
          },
          () => {
            clearTimeout(timer);
            finish();
          },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
        );
      } catch (_err) {
        clearTimeout(timer);
        finish();
      }
    });
  }

  function getSimulatedLocationHint(simMidway) {
    if (simMidway) {
      return {
        nearestHamlet: null,
        accuracyBand: "±15 m",
        strength: "midway",
        statusText: "ମଝି ରାସ୍ତା GPS · Upar Sahi ଓ Tala Sahi ସୀମା"
      };
    }
    return {
      nearestHamlet: "Upar Sahi",
      accuracyBand: "±15 m",
      strength: "strong",
      statusText: "Location · ±15 m"
    };
  }

  // =========================================================================
  // FEEDBACK: HAPTICS, SUBTLE TONE, WAKE LOCK, SPEECH SYNTHESIS
  // =========================================================================

  let wakeLockSentinel = null;

  function playCue(type) {
    try {
      if (navigator.vibrate) {
        navigator.vibrate(type === "start" ? 45 : [35, 40, 35]);
      }
    } catch (_e) {}

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = type === "start" ? 660 : 520;
      gain.gain.setValueAtTime(0.07, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
      setTimeout(() => {
        try {
          ctx.close();
        } catch (_e) {}
      }, 250);
    } catch (_e) {}
  }

  async function acquireWakeLock() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        wakeLockSentinel = await navigator.wakeLock.request("screen");
      }
    } catch (_e) {
      wakeLockSentinel = null;
    }
  }

  async function releaseWakeLock() {
    try {
      if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
      }
    } catch (_e) {
      wakeLockSentinel = null;
    }
  }

  /**
   * Unified async readback seam (ready for future worker.js /speak TTS).
   * Falls back cleanly to browser SpeechSynthesis, and shows a calm note if
   * the device lacks an Odia (or-IN) voice pack.
   */
  async function speakText(text, lang, noteElId) {
    const noteEl = noteElId ? el(noteElId) : null;
    if (noteEl) {
      noteEl.classList.add("hidden");
      noteEl.textContent = "";
    }
    if (!text) return;

    const targetLang = lang || (state.lang === "en" ? "en-IN" : "or-IN");

    if (CONFIG.WORKER_URL) {
      try {
        const endpoint = `${CONFIG.WORKER_URL.replace(/\/$/, "")}/speak`;
        const resp = await fetchWithTimeout(
          endpoint,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, lang: targetLang })
          },
          WORKER_TIMEOUT_MS
        );
        if (resp.ok) {
          const blob = await resp.blob();
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audio.onended = () => URL.revokeObjectURL(url);
          await audio.play();
          return;
        }
      } catch (_e) {
        // Fall back quietly to browser SpeechSynthesis
      }
    }

    try {
      if (
        !window.speechSynthesis ||
        typeof SpeechSynthesisUtterance === "undefined"
      ) {
        if (noteEl) {
          noteEl.textContent =
            state.lang === "en"
              ? "Voice readback is unavailable on this browser."
              : "ଏହି ବ୍ରାଉଜରରେ ଶୁଣିବା ସୁବିଧା ଉପଲବ୍ଧ ନାହିଁ।";
          noteEl.classList.remove("hidden");
        }
        return;
      }

      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 0.94;

      const voices =
        typeof window.speechSynthesis.getVoices === "function"
          ? window.speechSynthesis.getVoices() || []
          : [];
      const wantsOdia = targetLang.toLowerCase().startsWith("or");

      if (wantsOdia) {
        const odiaVoice = voices.find((v) =>
          (v.lang || "").toLowerCase().startsWith("or")
        );
        if (odiaVoice) {
          utter.voice = odiaVoice;
          utter.lang = odiaVoice.lang;
        } else {
          const fallbackVoice =
            voices.find((v) =>
              (v.lang || "").toLowerCase().startsWith("hi")
            ) ||
            voices.find((v) =>
              (v.lang || "").toLowerCase().startsWith("en-in")
            ) ||
            voices.find((v) => (v.lang || "").toLowerCase().startsWith("en"));
          if (fallbackVoice) {
            utter.voice = fallbackVoice;
            utter.lang = fallbackVoice.lang;
          } else {
            utter.lang = "en-IN";
          }
          if (noteEl) {
            noteEl.textContent =
              state.lang === "en"
                ? "Odia voice pack not installed on this device — using fallback voice."
                : "ଏହି ଫୋନ୍ରେ ଓଡ଼ିଆ ଭଏସ୍ ପ୍ୟାକ୍ ନାହିଁ — ସହାୟକ ଭଏସ୍ରେ ପଢ଼ାଯାଉଛି।";
            noteEl.classList.remove("hidden");
          }
        }
      } else {
        const enVoice =
          voices.find((v) =>
            (v.lang || "").toLowerCase().startsWith("en-in")
          ) ||
          voices.find((v) => (v.lang || "").toLowerCase().startsWith("en"));
        if (enVoice) {
          utter.voice = enVoice;
          utter.lang = enVoice.lang;
        } else {
          utter.lang = "en-IN";
        }
      }

      window.speechSynthesis.speak(utter);
    } catch (_e) {}
  }

  // =========================================================================
  // DATE HELPERS
  // =========================================================================

  function resolveVisitTimestamp(visit) {
    if (typeof visit.createdAt === "number") return visit.createdAt;
    const daysAgo = typeof visit.daysAgo === "number" ? visit.daysAgo : 0;
    const d = new Date();
    d.setHours(10, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return d.getTime();
  }

  function isSameLocalDay(tsA, tsB) {
    const a = new Date(tsA);
    const b = new Date(tsB);
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  function formatDateDisplay(visit, lang) {
    const useLang = lang || (typeof state !== "undefined" ? state.lang : "en");
    const ts = resolveVisitTimestamp(visit);
    const d = new Date(ts);
    const monthsEn = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec"
    ];
    const monthsOr = [
      "ଜାନୁ",
      "ଫେବୃ",
      "ମାର୍ଚ୍ଚ",
      "ଏପ୍ରିଲ୍",
      "ମେ",
      "ଜୁନ୍",
      "ଜୁଲାଇ",
      "ଅଗଷ୍ଟ",
      "ସେପ୍ଟ",
      "ଅକ୍ଟୋ",
      "ନଭେ",
      "ଡିସେ"
    ];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);

    if (useLang !== "en") {
      const dayStrOr = `${toOdiaDigits(d.getDate())} ${monthsOr[d.getMonth()]} ${toOdiaDigits(d.getFullYear())}`;
      if (diffDays === 0) return `ଆଜି (${dayStrOr})`;
      if (diffDays === 1) return `ଗତକାଲି (${dayStrOr})`;
      if (diffDays > 1 && diffDays <= 90) {
        return `${dayStrOr} (${toOdiaDigits(diffDays)} ଦିନ ପୂର୍ବେ)`;
      }
      return dayStrOr;
    }

    const dayStr = `${d.getDate()} ${monthsEn[d.getMonth()]} ${d.getFullYear()}`;
    if (diffDays === 0) return `Today (${dayStr})`;
    if (diffDays === 1) return `Yesterday (${dayStr})`;
    if (diffDays > 1 && diffDays <= 90) return `${dayStr} (${diffDays}d ago)`;
    return dayStr;
  }

  function formatIsoDate(visit) {
    const d = new Date(resolveVisitTimestamp(visit));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // =========================================================================
  // APPLICATION STATE
  // =========================================================================

  const state = {
    lang: "or", // "or" | "en"
    role: "asha", // "asha" | "supervisor"
    activeTab: "record",
    activeSubtab: "confirm",
    simOffline: false,
    simMidway: false,
    maskNames: false,
    blockMaskNames: false,
    households: [],
    visits: [],
    pendingQueue: [],
    seededBlock: buildSeededBlockData(),
    searchQuery: "",
    sahiFilter: "all",
    selectedHhId: null,
    activeHouseContext: null,
    isRecording: false,
    recordSecondsLeft: MAX_RECORD_SECONDS,
    recordTimerId: null,
    activeAudioMimeType: "",
    activeMediaRecorder: null,
    activeMediaStream: null,
    activeMediaChunks: [],
    activeRecognition: null,
    liveRecognizedText: "",
    recordingBlob: null,
    recordingSampleKey: null,
    pendingPhotoCapture: null, // { blob, dataUrl, width, height, sizeKb }
    activeDraft: null, // { hhId, queueId, photoQueueId, photoDataUrl, matchReason, parsed, rawTranscript, anchoredMemberId }
    activeOfflineAnchorId: null,
    offlineAnchorSearch: "",
    lastSavedVisit: null, // { visitId, hhId, updatedMemberIds, flagSeverity }
    activeAnmTarget: null, // { visitId, hhId, slipText }
    anmCloseTimerId: null,
    isSharingAnm: false,
    pendingDisambig: null,
    lastUndoRecord: null,
    keypadTarget: null,
    portalQueueIndex: 0,
    deferredInstallPrompt: null,
    toastTimerId: null,
    demoCloseTimerId: null,
    fallbackReasonKey: "manual",
    // v3.1 additions: Module N1, Module N3, Option 3A & Option 4A
    heardBox: { mode: "idle", textOr: "", textEn: "", raw: "" },
    idleCueIndex: 0,
    idleCueTimerId: null,
    idleCueFadeTimerId: null,
    mamataFilter: "all",
    mamataRemindedMap: {},
    mamataCloseTimerId: null,
    discardConfirming: false,
    discardConfirmTimerId: null,
    offlineTriageSession: null,
    // v3.2 additions: Co-branded Demo Session & Option G2 Time-Aware Greeting
    demoSessionActive: false,
    cobrandRetractTimerId: null,
    cobrandEnterTimerId: null,
    lastTimeBucket: "morning",
    greetingKey: "morning"
  };

  // Single module-level audio & photo ObjectURL tracker (strict memory hygiene)
  const activeDraftAudio = {
    url: null,
    audioEl: null,
    photoUrl: null,
    simTimerId: null,
    isPlaying: false,
    durationSec: 1,
    elapsedSec: 0,
    queueId: null
  };

  function makePendingQueueId() {
    return (
      "pq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6)
    );
  }

  function createPendingQueueRecord(fields) {
    const f = fields || {};
    const captureType = f.captureType === "photo" ? "photo" : "audio";
    const status =
      f.status === "pending_review" ? "pending_review" : "queued_offline";
    const defaultMime =
      captureType === "photo" ? "image/jpeg" : "audio/webm;codecs=opus";
    const ctxHhId =
      state.activeHouseContext &&
      (state.activeHouseContext.householdId || state.activeHouseContext.hhId);
    const ctxMemberId =
      state.activeHouseContext && state.activeHouseContext.memberId;
    return {
      id: f.id || makePendingQueueId(),
      createdAt: typeof f.createdAt === "number" ? f.createdAt : Date.now(),
      status,
      captureType,
      mimeType: f.mimeType || defaultMime,
      durationSec: Math.max(1, Math.round(Number(f.durationSec) || 1)),
      audioBlob: f.audioBlob || null,
      photoBlob: f.photoBlob || null,
      isSimulatedAudio: Boolean(f.isSimulatedAudio),
      rawTranscript: typeof f.rawTranscript === "string" ? f.rawTranscript : "",
      anchoredHouseholdId: f.anchoredHouseholdId || ctxHhId || null,
      anchoredMemberId: f.anchoredMemberId || ctxMemberId || null,
      extractedDraft: f.extractedDraft || null
    };
  }

  function formatClockSec(totalSeconds) {
    const clamped = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  }

  function syncDraftAudioUI() {
    const isEn = state.lang === "en";
    const playIcon = el("draft-audio-icon-play");
    const pauseIcon = el("draft-audio-icon-pause");
    const btnLabel = el("draft-audio-btn-label");
    const timeEl = el("draft-audio-time");
    const barFill = el("draft-audio-bar-fill");

    if (playIcon) playIcon.classList.toggle("hidden", activeDraftAudio.isPlaying);
    if (pauseIcon) pauseIcon.classList.toggle("hidden", !activeDraftAudio.isPlaying);
    if (btnLabel) {
      btnLabel.textContent = activeDraftAudio.isPlaying
        ? isEn
          ? "Pause"
          : "ବନ୍ଦ କରନ୍ତୁ"
        : isEn
        ? "Play My Voice"
        : "ନିଜ ସ୍ୱର ଶୁଣନ୍ତୁ";
      btnLabel.setAttribute("lang", isEn ? "en" : "or");
    }
    if (timeEl) {
      timeEl.textContent = `${formatClockSec(activeDraftAudio.elapsedSec)} / ${formatClockSec(activeDraftAudio.durationSec)}`;
    }
    if (barFill) {
      const pct =
        activeDraftAudio.durationSec > 0
          ? Math.min(
              100,
              Math.max(
                0,
                (activeDraftAudio.elapsedSec / activeDraftAudio.durationSec) * 100
              )
            )
          : 0;
      barFill.style.width = `${pct.toFixed(1)}%`;
    }
  }

  function cleanupDraftAudio() {
    if (activeDraftAudio.simTimerId) {
      clearInterval(activeDraftAudio.simTimerId);
      activeDraftAudio.simTimerId = null;
    }
    if (activeDraftAudio.audioEl) {
      try {
        activeDraftAudio.audioEl.pause();
        activeDraftAudio.audioEl.onended = null;
        activeDraftAudio.audioEl.ontimeupdate = null;
        activeDraftAudio.audioEl.onerror = null;
        activeDraftAudio.audioEl.src = "";
      } catch (_e) {}
      activeDraftAudio.audioEl = null;
    }
    if (activeDraftAudio.url) {
      try {
        URL.revokeObjectURL(activeDraftAudio.url);
      } catch (_e) {}
      activeDraftAudio.url = null;
    }
    if (activeDraftAudio.photoUrl) {
      try {
        URL.revokeObjectURL(activeDraftAudio.photoUrl);
      } catch (_e) {}
      activeDraftAudio.photoUrl = null;
    }
    if (activeDraftAudio.isPlaying && typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_e) {}
    }
    activeDraftAudio.isPlaying = false;
    activeDraftAudio.elapsedSec = 0;
    activeDraftAudio.queueId = null;
    syncDraftAudioUI();
  }

  function loadFlags() {
    try {
      const savedLang = localStorage.getItem(LS_KEYS.lang);
      state.lang = savedLang === "en" ? "en" : "or";
      const role = localStorage.getItem(LS_KEYS.role);
      state.role = role === "supervisor" ? "supervisor" : "asha";
      state.simOffline = localStorage.getItem(LS_KEYS.simOffline) === "true";
      state.simMidway = localStorage.getItem(LS_KEYS.simMidway) === "true";
      state.maskNames = localStorage.getItem(LS_KEYS.maskNames) === "true";
      state.blockMaskNames =
        localStorage.getItem(LS_KEYS.blockMaskNames) === "true";
      const rawReminded = localStorage.getItem(LS_KEYS.mamataReminded);
      if (rawReminded) {
        const parsed = JSON.parse(rawReminded);
        if (parsed && typeof parsed === "object") {
          state.mamataRemindedMap = parsed;
        }
      }
    } catch (_e) {}
  }

  function saveFlag(key, val) {
    try {
      localStorage.setItem(key, String(val));
    } catch (_e) {}
  }

  function el(id) {
    return document.getElementById(id);
  }

  function setText(id, text) {
    const node = el(id);
    if (node) node.textContent = text;
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showAppToast(message, durationMs) {
    const toast = el("app-toast");
    const txt = el("app-toast-text");
    if (!toast || !txt) return;
    if (state.toastTimerId) {
      clearTimeout(state.toastTimerId);
      state.toastTimerId = null;
    }
    txt.textContent = message;
    toast.classList.remove("hidden");
    state.toastTimerId = setTimeout(() => {
      toast.classList.add("hidden");
      state.toastTimerId = null;
    }, durationMs || 3800);
  }

  function openPrivacySheet() {
    renderPrivacySheet();
    const sheet = el("privacy-sheet");
    const btn = el("privacy-btn");
    if (sheet) sheet.classList.remove("hidden");
    if (btn) {
      btn.classList.add("is-active");
      btn.setAttribute("aria-expanded", "true");
    }
  }

  function closePrivacySheet() {
    const sheet = el("privacy-sheet");
    const btn = el("privacy-btn");
    if (sheet) sheet.classList.add("hidden");
    if (btn) {
      btn.classList.remove("is-active");
      btn.setAttribute("aria-expanded", "false");
    }
  }

  // =========================================================================
  // v3.2: CO-BRANDED DEMO SESSION (KathaBarta x Wispr) & LIFECYCLE
  // =========================================================================

  function setDemoSessionStorage(active) {
    try {
      if (active) {
        sessionStorage.setItem(SS_KEYS.demoSessionActive, "true");
      } else {
        sessionStorage.removeItem(SS_KEYS.demoSessionActive);
      }
    } catch (_e) {}
  }

  function loadDemoSessionFlag() {
    try {
      return sessionStorage.getItem(SS_KEYS.demoSessionActive) === "true";
    } catch (_e) {
      return false;
    }
  }

  function syncDemoPillState(forceDrawerOpen) {
    const btn = el("demo-drawer-btn");
    const dot = el("demo-active-dot");
    const sheet = el("demo-sheet");
    const isDrawerOpen =
      typeof forceDrawerOpen === "boolean"
        ? forceDrawerOpen
        : Boolean(
            sheet &&
              !sheet.classList.contains("hidden") &&
              sheet.classList.contains("is-open")
          );
    if (btn) {
      btn.classList.toggle("is-active", isDrawerOpen);
      btn.classList.toggle(
        "is-session-active",
        state.demoSessionActive && !isDrawerOpen
      );
      btn.setAttribute("aria-expanded", String(isDrawerOpen));
    }
    if (dot) {
      dot.classList.toggle("hidden", !(state.demoSessionActive && !isDrawerOpen));
    }
  }

  function activateDemoCobrand(animate) {
    const shell = el("app-header-shell");
    const cobrand = el("brand-cobrand");
    if (!cobrand) return;

    if (state.cobrandRetractTimerId) {
      clearTimeout(state.cobrandRetractTimerId);
      state.cobrandRetractTimerId = null;
    }
    if (state.cobrandEnterTimerId) {
      clearTimeout(state.cobrandEnterTimerId);
      state.cobrandEnterTimerId = null;
    }

    cobrand.classList.remove("is-retracting");
    cobrand.classList.add("is-visible");
    cobrand.setAttribute("aria-hidden", "false");
    if (shell) shell.classList.add("is-demo-cobrand");

    if (animate) {
      cobrand.classList.remove("is-entering");
      if (shell) shell.classList.remove("is-wave-running");
      void cobrand.offsetWidth;
      if (shell && !prefersReducedMotion()) {
        shell.classList.add("is-wave-running");
      }
      cobrand.classList.add("is-entering");
      state.cobrandEnterTimerId = setTimeout(() => {
        if (shell) shell.classList.remove("is-wave-running");
        cobrand.classList.remove("is-entering");
        state.cobrandEnterTimerId = null;
      }, 920);
    } else {
      cobrand.classList.remove("is-entering");
      if (shell) shell.classList.remove("is-wave-running");
    }
  }

  function retractDemoCobrand() {
    const shell = el("app-header-shell");
    const cobrand = el("brand-cobrand");
    if (state.cobrandEnterTimerId) {
      clearTimeout(state.cobrandEnterTimerId);
      state.cobrandEnterTimerId = null;
    }
    if (state.cobrandRetractTimerId) {
      clearTimeout(state.cobrandRetractTimerId);
      state.cobrandRetractTimerId = null;
    }
    if (shell) shell.classList.remove("is-wave-running");
    if (!cobrand || !cobrand.classList.contains("is-visible")) {
      if (shell) shell.classList.remove("is-demo-cobrand");
      return;
    }
    cobrand.classList.remove("is-entering");
    cobrand.classList.add("is-retracting");
    state.cobrandRetractTimerId = setTimeout(() => {
      cobrand.classList.remove("is-visible", "is-retracting");
      cobrand.setAttribute("aria-hidden", "true");
      if (shell) shell.classList.remove("is-demo-cobrand");
      state.cobrandRetractTimerId = null;
    }, 185);
  }

  function openDemoDrawer() {
    const sheet = el("demo-sheet");
    if (!sheet) return;
    if (state.demoCloseTimerId) {
      clearTimeout(state.demoCloseTimerId);
      state.demoCloseTimerId = null;
    }
    const enteringFromIdle = !state.demoSessionActive;
    state.demoSessionActive = true;
    setDemoSessionStorage(true);
    if (enteringFromIdle) {
      activateDemoCobrand(true);
    } else {
      activateDemoCobrand(false);
    }

    renderDemoDrawerCopy();
    renderHeaderAndDrawer();
    sheet.classList.remove("hidden");
    syncDemoPillState(true);
    requestAnimationFrame(() => {
      sheet.classList.add("is-open");
    });
  }

  function closeDemoDrawer() {
    const sheet = el("demo-sheet");
    if (sheet && !sheet.classList.contains("hidden")) {
      sheet.classList.remove("is-open");
      if (state.demoCloseTimerId) {
        clearTimeout(state.demoCloseTimerId);
      }
      state.demoCloseTimerId = setTimeout(() => {
        sheet.classList.add("hidden");
        state.demoCloseTimerId = null;
      }, 320);
    }
    const resetConfirmBar = el("reset-confirm-bar");
    if (resetConfirmBar) resetConfirmBar.classList.add("hidden");
    syncDemoPillState(false);
  }

  async function exitDemoMode() {
    const wasSimOffline = state.simOffline;
    state.simOffline = false;
    state.simMidway = false;
    saveFlag(LS_KEYS.simOffline, false);
    saveFlag(LS_KEYS.simMidway, false);

    if (wasSimOffline && navigator.onLine) {
      await processQueuedOfflineToPendingReview();
    }

    state.demoSessionActive = false;
    setDemoSessionStorage(false);
    closeDemoDrawer();
    retractDemoCobrand();
    syncDemoPillState();
    renderHeaderAndDrawer();
    if (state.role === "asha" && state.activeTab === "record") {
      renderRecordTab();
    } else if (state.role === "supervisor") {
      renderSupervisorDashboard();
    }
    showAppToast(
      state.lang === "en" ? "Demo mode exited" : "ଡେମୋ ମୋଡ୍ ବନ୍ଦ ହେଲା"
    );
  }

  // =========================================================================
  // v3.2: OPTION G2 TIME-AWARE DYNAMIC GREETING ENGINE
  // =========================================================================

  const WORKER_GREETING_COPY = {
    morning: { en: "Good morning,", or: "ସୁପ୍ରଭାତ," },
    afternoon: { en: "Good afternoon,", or: "ଶୁଭ ଅପରାହ୍ନ," },
    evening: { en: "Good evening,", or: "ଶୁଭ ସନ୍ଧ୍ୟା," },
    welcome: { en: "Welcome,", or: "ସ୍ୱାଗତ," },
    namaskar: { en: "Welcome back,", or: "ନମସ୍କାର," }
  };

  function getCurrentTimeBucket(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    const hour = d.getHours();
    if (hour >= 5 && hour <= 11) return "morning";
    if (hour >= 12 && hour <= 16) return "afternoon";
    return "evening";
  }

  function pickInitialGreeting(dateObj, randomFn) {
    const bucket = getCurrentTimeBucket(dateObj);
    const r = typeof randomFn === "function" ? randomFn() : Math.random();
    if (r < 0.25) {
      return {
        bucket,
        greetingKey: r < 0.125 ? "welcome" : "namaskar"
      };
    }
    return { bucket, greetingKey: bucket };
  }

  function renderWorkerGreeting() {
    const isEn = state.lang === "en";
    const eyebrowEl = el("worker-greeting-eyebrow");
    const nameEl = el("worker-greeting-title");
    const subEl = el("worker-greeting-sub");
    const entry =
      WORKER_GREETING_COPY[state.greetingKey] || WORKER_GREETING_COPY.morning;
    if (eyebrowEl) {
      eyebrowEl.textContent = isEn ? entry.en : entry.or;
      eyebrowEl.setAttribute("lang", isEn ? "en" : "or");
    }
    if (nameEl) {
      nameEl.textContent = isEn ? "Sunita Mohanty" : "ସୁନୀତା ମହାନ୍ତି";
      nameEl.setAttribute("lang", isEn ? "en" : "or");
    }
    if (subEl) {
      subEl.textContent = isEn
        ? "ASHA-KHD-042 · Ward 4, Khordha"
        : "ASHA-KHD-042 · ୱାର୍ଡ ୪, ଖୋର୍ଦ୍ଧା";
    }
  }

  // =========================================================================
  // MODULE N1: TWO-STATE SPEAKING CUE & SEMANTIC STATUS ENGINE
  // =========================================================================

  const IDLE_SPEAKING_CUES = [
    {
      or: "ଉଦାହରଣ: “ଉପର ସାହି ରମେଶ ବାଲିଆ ଘର, ମିଲିର ଓଜନ ୮.୫ କିଲୋ, ପୋଲିଓ ବୁନ୍ଦା”",
      en: "Try saying: “Upar Sahi Ramesh Balia house, Mili weight 8.5 kg, polio drop”"
    },
    {
      or: "ଉଦାହରଣ: “ତଳ ସାହି ସବିତା ନାୟକ ଘର, ପିଙ୍କିର ଓଜନ ୬.୨ କିଲୋ”",
      en: "Try saying: “Tala Sahi Sabita Nayak house, Pinky weight 6.2 kg”"
    },
    {
      or: "ଉଦାହରଣ: “ଉପର ସାହି ବିଜୟ ପ୍ରଧାନ ଘର, ପୂଜାର ବାହୁର ମାପ ୧୩.୨ ସେମି”",
      en: "Try saying: “Upar Sahi Bijay Pradhan house, Puja MUAC 13.2 cm”"
    }
  ];

  function prefersReducedMotion() {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function setHeardBoxState(mode, payload) {
    const p = payload || {};
    state.heardBox = {
      mode: mode || "idle",
      textOr: p.textOr || "",
      textEn: p.textEn || "",
      raw: p.raw || ""
    };
    renderHeardBox();
    if (state.heardBox.mode === "idle") {
      startIdleCueRotation();
    } else {
      stopIdleCueRotation();
    }
  }

  function renderHeardBox() {
    const box = el("live-transcript");
    if (!box) return;
    const isEn = state.lang === "en";
    const hb = state.heardBox || { mode: "idle", textOr: "", textEn: "", raw: "" };

    if (hb.mode === "idle") {
      const cue =
        IDLE_SPEAKING_CUES[state.idleCueIndex % IDLE_SPEAKING_CUES.length];
      box.setAttribute("data-empty", "true");
      box.setAttribute("lang", isEn ? "en" : "or");
      box.textContent = isEn ? cue.en : cue.or;
      return;
    }

    box.setAttribute("data-empty", "false");
    if (hb.mode === "listening") {
      box.setAttribute("lang", isEn ? "en" : "or");
      if (hb.textOr || hb.textEn) {
        box.textContent = isEn
          ? hb.textEn || hb.textOr
          : hb.textOr || hb.textEn;
        return;
      }
      if (state.activeHouseContext && state.activeHouseContext.member) {
        const m = state.activeHouseContext.member;
        const mOr = m.odia || m.shortName || m.name;
        const mEn = m.shortName || m.name;
        box.textContent = isEn
          ? `Listening… speak ${mEn}'s update`
          : `ଶୁଣୁଛି… ${mOr}ଙ୍କ ମାପ କୁହନ୍ତୁ`;
        return;
      }
      box.textContent = isEn
        ? "Listening… speak household, Sahi & update"
        : "ଶୁଣୁଛି… ଘର, ସାହି ଓ ମାପ କୁହନ୍ତୁ";
      return;
    }

    if (hb.mode === "offline_saved") {
      box.setAttribute("lang", isEn ? "en" : "or");
      box.textContent = isEn
        ? hb.textEn || "Saved offline · Tag household below"
        : hb.textOr || "ଅଫ୍‌ଲାଇନ୍ ସେଭ୍ ହେଲା · ତଳେ ଘର ବାଛନ୍ତୁ";
      return;
    }

    // transcript mode
    if (hb.textOr && hb.textEn) {
      box.setAttribute("lang", isEn ? "en" : "or");
      box.textContent = isEn ? hb.textEn : hb.textOr;
    } else {
      box.removeAttribute("lang");
      box.textContent = hb.raw || hb.textOr || hb.textEn || "";
    }
  }

  function stopIdleCueRotation() {
    if (state.idleCueTimerId) {
      clearInterval(state.idleCueTimerId);
      state.idleCueTimerId = null;
    }
    if (state.idleCueFadeTimerId) {
      clearTimeout(state.idleCueFadeTimerId);
      state.idleCueFadeTimerId = null;
    }
    const box = el("live-transcript");
    if (box) box.classList.remove("is-cue-fading");
  }

  function startIdleCueRotation() {
    stopIdleCueRotation();
    if (
      prefersReducedMotion() ||
      state.role !== "asha" ||
      state.activeTab !== "record" ||
      state.isRecording ||
      state.activeDraft ||
      !state.heardBox ||
      state.heardBox.mode !== "idle"
    ) {
      return;
    }
    state.idleCueTimerId = setInterval(() => {
      if (
        state.role !== "asha" ||
        state.activeTab !== "record" ||
        state.isRecording ||
        state.activeDraft ||
        !state.heardBox ||
        state.heardBox.mode !== "idle"
      ) {
        stopIdleCueRotation();
        return;
      }
      const box = el("live-transcript");
      if (box) box.classList.add("is-cue-fading");
      state.idleCueFadeTimerId = setTimeout(() => {
        state.idleCueIndex = (state.idleCueIndex + 1) % IDLE_SPEAKING_CUES.length;
        renderHeardBox();
        const b = el("live-transcript");
        if (b) b.classList.remove("is-cue-fading");
        state.idleCueFadeTimerId = null;
      }, 220);
    }, 5500);
  }

  function iconSvg(kind) {
    if (kind === "tick") {
      return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';
    }
    if (kind === "warn") {
      return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4L3 19h18L12 4z"/><path d="M12 10v4"/><path d="M12 17h.01"/></svg>';
    }
    if (kind === "flag") {
      return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v17"/><path d="M5 5h12l-2.5 4.5L17 14H5"/></svg>';
    }
    if (kind === "edit") {
      return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19h16"/><path d="M7 14l7-7 3 3-7 7H7v-3z"/></svg>';
    }
    if (kind === "arrow") {
      return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    }
    return "";
  }

  async function refreshDataFromDB() {
    const [households, visits, pendingQueue] = await Promise.all([
      dbGetAll("households"),
      dbGetAll("visits"),
      dbGetAll("pendingQueue")
    ]);
    const seedOrder = buildSeedData().households.map((h) => h.hhId);
    households.sort(
      (a, b) => seedOrder.indexOf(a.hhId) - seedOrder.indexOf(b.hhId)
    );
    visits.sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a));
    pendingQueue.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    state.households = households;
    state.visits = visits;
    state.pendingQueue = pendingQueue;
  }

  // =========================================================================
  // ASYMMETRIC LANGUAGE ENGINE (ଓଡ଼ିଆ | EN — PERSISTED IN localStorage)
  // =========================================================================

  function setLanguage(newLang) {
    const normalized = newLang === "en" ? "en" : "or";
    if (state.lang === normalized) return;
    state.lang = normalized;
    saveFlag(LS_KEYS.lang, normalized);
    for (const noteId of ["confirm-voice-note", "priority-voice-note"]) {
      const n = el(noteId);
      if (n) {
        n.classList.add("hidden");
        n.textContent = "";
      }
    }
    applyStaticTranslations();
    // Re-render current active view immediately without clearing activeDraft or draft edits
    renderRoleViews();
  }

  function applyStaticTranslations() {
    const isEn = state.lang === "en";
    document.documentElement.lang = isEn ? "en" : "or";

    // Language segmented pill + sliding thumb data-lang sync
    const langGroup = el("lang-toggle-group");
    if (langGroup) langGroup.setAttribute("data-lang", isEn ? "en" : "or");
    const navTrack = el("bottom-nav-track");
    if (navTrack) navTrack.setAttribute("data-lang", isEn ? "en" : "or");

    const btnOr = el("lang-btn-or");
    const btnEn = el("lang-btn-en");
    if (btnOr && btnEn) {
      btnOr.classList.toggle("active", !isEn);
      btnOr.setAttribute("aria-checked", String(!isEn));
      btnEn.classList.toggle("active", isEn);
      btnEn.setAttribute("aria-checked", String(isEn));
    }

    // Header (30/30/40 symmetry — concise capsule labels)
    setText("privacy-btn-label", isEn ? "Privacy" : "ଗୋପନୀୟତା");
    setText("demo-btn-label-full", isEn ? "Demo" : "ଡେମୋ");
    setText("demo-btn-label-short", "Demo");
    setText("install-btn-label", isEn ? "Install" : "ଇନଷ୍ଟଲ୍");

    // Record Tab Option G2 stacked greeting (deterministic translation without re-rolling)
    renderWorkerGreeting();

    const queueReviewSpan = document.querySelector("#queue-review-btn span");
    if (queueReviewSpan) {
      queueReviewSpan.textContent = isEn ? "Review" : "ଯାଞ୍ଚ କରନ୍ତୁ";
    }

    if (!state.isRecording) {
      setText("record-btn-odia", isEn ? "Tap to speak" : "କଥା କୁହନ୍ତୁ");
      setText("record-btn-en", isEn ? "Max 24 seconds" : "Tap to speak");
    } else {
      setText("record-btn-odia", isEn ? "Listening…" : "ଶୁଣୁଛି…");
      setText("record-btn-en", isEn ? "Tap again to stop" : "Tap again to stop");
    }
    updateKonarkChakra(state.recordSecondsLeft, state.isRecording);

    setText(
      "recording-box-kicker",
      isEn ? "What I heard" : "ମୁଁ ଯାହା ଶୁଣିଲି · What I heard"
    );
    renderHeardBox();
    setText(
      "open-fallback-label",
      isEn ? "Type or Paper Note Photo" : "ଟାଇପ୍ / ଖାତା ଫଟୋ · Type or Note Photo"
    );

    // Fallback Card (asymmetric Odia | EN — live re-render from fallbackReasonKey)
    renderFallbackCardCopy();

    // Priority Visits header + Module N3 Mamata Diwas trigger
    const stateProfile = getActiveStateProfile();
    setText("priority-heading", isEn ? "Today's Priority Visits" : "ଆଜିର ଜରୁରୀ ଭେଟ");
    const priSub = el("priority-sub");
    if (priSub) {
      priSub.textContent = isEn ? "Ward 4 households needing follow-up" : "Today's priority visits";
    }
    setText(
      "mamata-sheet-open-label",
      isEn ? stateProfile.sheetBtnEn : stateProfile.sheetBtnOr
    );
    setText("listen-priority-label", isEn ? "Listen" : "ଶୁଣନ୍ତୁ · Listen");

    // Ward List View
    setText("ward-list-title", isEn ? "Ward 4 Households" : "ୱାର୍ଡ ୪ ଘର ତାଲିକା");
    setText(
      "ward-list-sub",
      isEn
        ? "Ward 4, Khordha · 12 households stored on this phone"
        : "ୱାର୍ଡ ୪, ଖୋର୍ଦ୍ଧା · ୧୨ଟି ଘର ଏହି ଫୋନ୍ରେ ଅଛି"
    );
    const wardSearch = el("ward-search");
    if (wardSearch) {
      wardSearch.placeholder = isEn
        ? "Search name, HH-ID, Sahi, or child..."
        : "ନାମ, HH-ID, ସାହି କିମ୍ବା ଶିଶୁ ଖୋଜନ୍ତୁ...";
    }
    document.querySelectorAll(".filter-btn").forEach((btn) => {
      const sahi = btn.getAttribute("data-sahi");
      if (sahi === "all") btn.textContent = isEn ? "All (12)" : "ସବୁ (12)";
      else if (sahi === "Upar Sahi") btn.textContent = isEn ? "Upar Sahi" : "ଉପର ସାହି";
      else if (sahi === "Tala Sahi") btn.textContent = isEn ? "Tala Sahi" : "ତଳ ସାହି";
    });

    // Household Card & Verification Card
    const backSpan = document.querySelector("#back-to-ward-btn span");
    if (backSpan) backSpan.textContent = isEn ? "Ward 4 List" : "ୱାର୍ଡ ୪ ତାଲିକା";

    const subConfirmSpans = document.querySelectorAll("#subtab-confirm span");
    if (subConfirmSpans.length >= 2) {
      subConfirmSpans[0].textContent = isEn ? "Confirm Update" : "ଏଗୁଡ଼ିକୁ ଯାଞ୍ଚ କରନ୍ତୁ";
      subConfirmSpans[1].textContent = isEn ? "Review changes" : "Confirm Update";
    }
    const subHistorySpans = document.querySelectorAll("#subtab-history span");
    if (subHistorySpans.length >= 2) {
      subHistorySpans[0].textContent = isEn ? "History" : "ଇତିହାସ";
      subHistorySpans[1].textContent = isEn ? "Members & past visits" : "Household History";
    }

    setText(
      "save-undo-text",
      isEn ? "Saved · Audio clip deleted" : "ସେଭ୍ ହୋଇଗଲା · ଅଡିଓ ଡିଲିଟ୍ ହୋଇଛି"
    );
    setText(
      "sensitive-id-text",
      isEn
        ? "Sensitive ID numbers are never stored"
        : "ଆଧାର ବା ଫୋନ୍ ନମ୍ବର ରଖାଯାଏ ନାହିଁ · Sensitive ID numbers removed"
    );
    setText(
      "confirm-empty-title",
      isEn
        ? "No pending update for this household yet."
        : "ଏହି ଘର ପାଇଁ କୌଣସି ନୂଆ ଭେଟ ରେକର୍ଡ ହୋଇନାହିଁ।"
    );
    setText(
      "confirm-empty-sub",
      isEn
        ? "Record a doorstep update or review Household History."
        : "Record a visit or view Household History."
    );
    setText("empty-record-label", isEn ? "Record Visit" : "କଥା କୁହନ୍ତୁ · Record visit");
    setText("draft-photo-title", isEn ? "Paper Note Photo Attached" : "ଖାତା ଫଟୋ ଯୋଡ଼ାଯାଇଛି");
    setText(
      "draft-photo-sub",
      isEn
        ? "Tap numbers to confirm · Photo deletes on Save"
        : "ସଂଖ୍ୟା ଟ୍ୟାପ୍ କରି ଯାଞ୍ଚ କରନ୍ତୁ · ସେଭ୍ କଲେ ଫଟୋ ଡିଲିଟ୍ ହେବ"
    );
    setText("confirm-card-heading", isEn ? "Confirm Changes" : "ଏଗୁଡ଼ିକୁ ଯାଞ୍ଚ କରନ୍ତୁ");
    setText(
      "confirm-card-sub",
      isEn ? "Tap any number to edit on keypad" : "ସଂଖ୍ୟା ବଦଳାଇବା ପାଇଁ ଟ୍ୟାପ୍ କରନ୍ତୁ"
    );
    setText("replay-confirm-label", isEn ? "Listen" : "ଶୁଣନ୍ତୁ");
    setText("confirm-verbatim-label", isEn ? "What I heard (verbatim)" : "ମୁଁ ଯାହା ଶୁଣିଲି");
    setText("care-reminder-heading", isEn ? "Care Reminder" : "ମନେରଖନ୍ତୁ");
    setText("confirm-reply-label", isEn ? "Yes, Save Update" : "ହଁ, ଠିକ୍ ଅଛି");
    setText("record-again-label", isEn ? "Speak Again" : "ଆଉଥରେ କୁହନ୍ତୁ");
    setText(
      "recheck-next-visit-label",
      isEn ? "Next Visit" : "ପରବର୍ତ୍ତୀ ଭେଟ"
    );
    setText(
      "discard-draft-label",
      state.discardConfirming
        ? isEn
          ? "Tap to Confirm"
          : "ନିଶ୍ଚିତ ବାତିଲ୍?"
        : isEn
        ? "Discard"
        : "ବାତିଲ୍"
    );
    setText("save-anyway-label", isEn ? "Save anyway" : "ତଥାପି ସେଭ୍ କରନ୍ତୁ");
    setText(
      "save-anyway-confirm-prompt",
      isEn
        ? "Are you sure? Save with this out-of-range reading?"
        : "ନିଶ୍ଚିତ କି? ଏହି ଅସମ୍ଭବ ମାପ ସହିତ ସେଭ୍ କରିବେ?"
    );
    setText("save-anyway-yes-label", isEn ? "Yes, save" : "ହଁ, ସେଭ୍ କରନ୍ତୁ");
    setText("save-anyway-no-label", isEn ? "Cancel" : "ବାତିଲ୍");
    setText(
      "offline-anchor-title",
      isEn ? "Saved Offline · Tag Household" : "ଅଫ୍ଲାଇନ୍ ସେଭ୍ ହେଲା · ଘର ବାଛନ୍ତୁ"
    );
    setText(
      "offline-anchor-sub",
      isEn
        ? "Pick the household to view its local doorstep snapshot right now"
        : "ଏହି ରେକର୍ଡିଂ କେଉଁ ଘର ପାଇଁ? ତୁରନ୍ତ ପୂର୍ବ ସୂଚନା ଦେଖନ୍ତୁ"
    );
    setText("offline-anchor-skip-label", isEn ? "Tag later" : "ପରେ ବାଛନ୍ତୁ");
    const anchorSearch = el("offline-anchor-search");
    if (anchorSearch) {
      anchorSearch.placeholder = isEn
        ? "Filter household or Sahi..."
        : "ଘର ବା ସାହି ଖୋଜନ୍ତୁ...";
    }
    setText("offline-snapshot-title", isEn ? "Household Snapshot" : "ଏହି ଘରର ସୂଚନା");
    setText("offline-anchor-done-label", isEn ? "Done" : "ଠିକ୍ ଅଛି · Done");
    setText(
      "pending-review-sub",
      isEn
        ? "Listen to your recording and verify before saving"
        : "ସେଭ୍ କରିବା ପୂର୍ବରୁ ନିଜ ସ୍ୱର ଶୁଣି ଯାଞ୍ଚ କରନ୍ତୁ"
    );
    setText(
      "next-member-label",
      isEn ? "Another member in this house?" : "ଏହି ଘରର ଅନ୍ୟ ସଦସ୍ୟ?"
    );
    setText("anm-sheet-title", isEn ? "Notify ANM · Urgent Referral" : "ANMଙ୍କୁ ଜରୁରୀ ଖବର ପଠାନ୍ତୁ");
    setText("anm-sheet-subtitle", isEn ? "NHM / E-PMSMA handover slip" : "NHM / E-PMSMA ଶୈଳୀ ରେଫରାଲ୍ ସନ୍ଦେଶ");
    setText("anm-close-label", isEn ? "× Close" : "× ବନ୍ଦ");
    setText(
      "anm-dpdp-label",
      isEn
        ? "Zero phone or ID numbers included (DPDP-safe)"
        : "କୌଣସି ଫୋନ୍ ବା ଆଧାର ନମ୍ବର ନାହିଁ (DPDP ସୁରକ୍ଷିତ)"
    );
    setText("anm-share-label", isEn ? "Share via WhatsApp / Apps" : "ସେୟାର୍ କରନ୍ତୁ");
    setText("anm-sms-label", isEn ? "Send via Offline SMS" : "SMS ପଠାନ୍ତୁ");
    setText("anm-copy-label", isEn ? "Copy Slip" : "କପି କରନ୍ତୁ");
    syncDraftAudioUI();

    // History Subpanel headings
    const histMembersTitle = document.querySelector(".history-members-card .heading-odia");
    const histMembersSub = document.querySelector(".history-members-card .subtitle-en");
    if (histMembersTitle) histMembersTitle.textContent = isEn ? "Household Members" : "ପରିବାର ସଦସ୍ୟ";
    if (histMembersSub) histMembersSub.textContent = isEn ? "Ward 4 registered members" : "Household members";
    const histLogTitle = document.querySelector(".history-log-card .heading-odia");
    const histLogSub = document.querySelector(".history-log-card .subtitle-en");
    if (histLogTitle) histLogTitle.textContent = isEn ? "Past Visits" : "ପୂର୍ବ ଭେଟ ବିବରଣୀ";
    if (histLogSub) histLogSub.textContent = isEn ? "Newest first" : "Past visits (newest first)";

    // Helper Tab headings
    const ffTitle = document.querySelector("#form-filler-section .heading-odia");
    const ffSub = document.querySelector("#form-filler-section .subtitle-en");
    if (ffTitle) ffTitle.textContent = isEn ? "Portal Form Helper" : "ପୋର୍ଟାଲ୍ ଫର୍ମ ସହାୟକ";
    if (ffSub) {
      ffSub.textContent = isEn
        ? "Guided manual copy bridge for POSHAN Tracker / ANMOL (no direct portal push)"
        : "POSHAN Tracker / ANMOL ପାଇଁ ସହଜ କପି ସହାୟକ";
    }
    const regTitle = document.querySelector("#supervisor-register-section .heading-odia");
    const regSub = document.querySelector("#supervisor-register-section .subtitle-en");
    if (regTitle) regTitle.textContent = isEn ? "Ward Register Export" : "ୱାର୍ଡ ରେଜିଷ୍ଟର ଏକ୍ସପୋର୍ଟ";
    if (regSub) regSub.textContent = isEn ? "Ward 4 Excel register (.xlsx)" : "Ward 4 Excel register (.xlsx)";

    // Supervisor Dashboard headings
    const supReturnSpan = document.querySelector("#return-to-asha-btn span");
    if (supReturnSpan) {
      supReturnSpan.textContent = isEn ? "Back to ASHA View" : "ASHA କର୍ମୀ ଭ୍ୟୁକୁ ଫେରନ୍ତୁ";
    }
    const supMainTitle = document.querySelector("#supervisor-workspace .greeting-odia");
    const supMainSub = document.querySelector("#supervisor-workspace .section-block .subtitle-en");
    if (supMainTitle) {
      supMainTitle.textContent = isEn
        ? "Khordha Block · Supervisor Dashboard"
        : "ଖୋର୍ଦ୍ଧା ବ୍ଲକ୍ · ସୁପରଭାଇଜର ଡ୍ୟାଶବୋର୍ଡ";
    }
    if (supMainSub) {
      supMainSub.textContent = isEn
        ? "ANM / ICDS Sector Summary · Live Ward Data"
        : "ANM / ICDS ସେକ୍ଟର ସାରାଂଶ · ଲାଇଭ୍ ୱାର୍ଡ ଡାଟା";
    }
    setText("sup-alerts-title", isEn ? "Needs Follow-up" : "ଜରୁରୀ ଧ୍ୟାନ ଦିଅନ୍ତୁ");
    setText("sup-workers-title", isEn ? "Worker Activity Register" : "କର୍ମୀ ରିପୋର୍ଟ");
    setText("sup-export-title", isEn ? "Block Register Export" : "ବ୍ଲକ୍ ରେଜିଷ୍ଟର ଏକ୍ସପୋର୍ଟ");

    // Bottom Navigation (100% English in EN mode; Odia primary in OR mode)
    const navMap = [
      { id: "nav-record", or: "ରେକର୍ଡ", en: "Record" },
      { id: "nav-ward", or: "ୱାର୍ଡ", en: "Ward" },
      { id: "nav-export", or: "ସହାୟକ", en: "Helper" }
    ];
    for (const item of navMap) {
      const btn = el(item.id);
      if (!btn) continue;
      const primary = btn.querySelector(".nav-odia");
      const secondary = btn.querySelector(".nav-en");
      if (primary) {
        primary.textContent = isEn ? item.en : item.or;
        primary.setAttribute("lang", isEn ? "en" : "or");
      }
      if (secondary) {
        secondary.textContent = item.en;
        secondary.classList.toggle("hidden", isEn);
      }
    }

    // Demo Drawer (full localized copy; zero Odia leaks in EN mode)
    renderDemoDrawerCopy();

    // Privacy Sheet (full asymmetric Odia | EN dynamic render)
    renderPrivacySheet();

    // Refresh Mamata Diwas Sheet if open
    const mamataSheet = el("mamata-sheet");
    if (mamataSheet && !mamataSheet.classList.contains("hidden")) {
      renderMamataSheet();
    }
  }

  function renderDemoDrawerCopy() {
    const isEn = state.lang === "en";
    const langAttr = isEn ? "en" : "or";

    setText("demo-sheet-title", isEn ? "Demo & Role Switcher" : "ଡେମୋ ଓ ଭୂମିକା");
    setText(
      "demo-sheet-subtitle",
      "Judge & ASHA Training Sandbox · Hidden in field builds (DEMO_MODE = false)"
    );
    setText("demo-close-label", isEn ? "Close" : "ବନ୍ଦ");

    const secRole = el("demo-sec-role-label");
    if (secRole) {
      secRole.textContent = isEn ? "Role Switcher" : "ଭୂମିକା";
      secRole.setAttribute("lang", langAttr);
    }
    const secSamples = el("demo-sec-samples-label");
    if (secSamples) {
      secSamples.textContent = isEn ? "Sample Recordings" : "ନମୁନା କଥାବାର୍ତ୍ତା";
      secSamples.setAttribute("lang", langAttr);
    }
    const secToggles = el("demo-sec-toggles-label");
    if (secToggles) {
      secToggles.textContent = isEn ? "Field Condition Toggles" : "ପରୀକ୍ଷା ବିକଳ୍ପ";
      secToggles.setAttribute("lang", langAttr);
    }

    const roleAshaTitle = document.querySelector("#role-btn-asha strong");
    if (roleAshaTitle) {
      roleAshaTitle.textContent = isEn ? "ASHA Worker" : "ASHA କର୍ମୀ";
      roleAshaTitle.setAttribute("lang", langAttr);
    }
    setText("role-btn-asha-sub", isEn ? "Sunita · Ward 4" : "ସୁନୀତା · ୱାର୍ଡ ୪");

    const roleSupTitle = document.querySelector("#role-btn-supervisor strong");
    if (roleSupTitle) {
      roleSupTitle.textContent = isEn ? "Supervisor" : "ସୁପରଭାଇଜର";
      roleSupTitle.setAttribute("lang", langAttr);
    }
    setText(
      "role-btn-supervisor-sub",
      isEn ? "ANM · Khordha Block" : "ANM · ଖୋର୍ଦ୍ଧା ବ୍ଲକ୍"
    );

    const v1Title = document.querySelector("#sample-chip-v1 strong");
    if (v1Title) {
      v1Title.textContent = isEn
        ? "V1: Ramesh Balia (Code-Mixed)"
        : "V1: ରମେଶ ବାଲିଆ (ଓଡ଼ିଆ-English)";
      v1Title.setAttribute("lang", langAttr);
    }
    setText(
      "sample-chip-v1-sub",
      isEn
        ? "Mili 8.5 kg, polio drop, Mamata 5m (omits Sahi if Midway GPS is on)"
        : "ମିଲି ୮.୫ କେଜି, ପୋଲିଓ ବୁନ୍ଦା, ମମତା ୫ ମାସ (ମଝି ରାସ୍ତା GPS ଅନ୍ ଥିଲେ ସାହି ବାଦ୍ ପଡ଼େ)"
    );

    const v2Title = document.querySelector("#sample-chip-v2 strong");
    if (v2Title) {
      v2Title.textContent = isEn
        ? "V2: Self-Correction & Weight Drop (6.2 kg)"
        : "V2: ଓଜନ ସଂଶୋଧନ (6.2 kg)";
      v2Title.setAttribute("lang", langAttr);
    }
    setText(
      "sample-chip-v2-sub",
      isEn
        ? "Sabita Nayak · Pinky 6… na na, 6.2 kg (still low)"
        : "ସବିତା ନାୟକ · ପିଙ୍କି ୬… ନା ନା, ୬.୨ କେଜି (କମ୍ ଓଜନ)"
    );

    const v3Title = document.querySelector("#sample-chip-v3 strong");
    if (v3Title) {
      v3Title.textContent = isEn
        ? "V3: Odia + MUAC Outlier Check (30 cm)"
        : "V3: ଓଡ଼ିଆ + MUAC ଯାଞ୍ଚ (30 cm)";
      v3Title.setAttribute("lang", langAttr);
    }
    setText(
      "sample-chip-v3-sub",
      isEn
        ? "Bijay Pradhan · Puja 10 kg, MUAC 30 cm outlier check"
        : "ବିଜୟ ପ୍ରଧାନ · ପୂଜା ୧୦ କେଜି, MUAC ୩୦ ସେମି ଯାଞ୍ଚ"
    );

    const offlineToggleLbl = document.querySelector(
      'label[for="toggle-offline"] .toggle-label'
    );
    if (offlineToggleLbl) {
      offlineToggleLbl.textContent = isEn
        ? "Simulate Offline Mode"
        : "ଅଫଲାଇନ୍ ସିମୁଲେଟ୍ କରନ୍ତୁ";
      offlineToggleLbl.setAttribute("lang", langAttr);
    }
    const midwayToggleLbl = document.querySelector(
      'label[for="toggle-midway"] .toggle-label'
    );
    if (midwayToggleLbl) {
      midwayToggleLbl.textContent = isEn
        ? "Midway GPS (between both Sahis)"
        : "ମଝି ରାସ୍ତା GPS (ଦୁଇ ସାହି ମଝି)";
      midwayToggleLbl.setAttribute("lang", langAttr);
    }
    setText(
      "toggle-midway-help",
      isEn
        ? "Simulates standing on the border between Upar Sahi & Tala Sahi so GPS cannot tell which family you are visiting—triggering voice disambiguation."
        : "ଉପର ସାହି ଓ ତଳ ସାହି ମଝିରେ ଠିଆ ହେବା ପରି ଦେଖାଏ, ଯେପରି GPS ପରିବାର ଚିହ୍ନି ନ ପାରି ଭଏସ୍ ଯାଞ୍ଚ ଦେଖାଏ।"
    );

    const resetLbl = el("reset-demo-label");
    if (resetLbl) {
      resetLbl.textContent = isEn ? "Reset Demo Data" : "ଡେମୋ ଡାଟା ରିସେଟ୍";
      resetLbl.setAttribute("lang", langAttr);
    }
    const exitLbl = el("exit-demo-label");
    if (exitLbl) {
      exitLbl.textContent = isEn ? "Exit Demo Mode" : "ଡେମୋ ବନ୍ଦ କରନ୍ତୁ";
      exitLbl.setAttribute("lang", langAttr);
    }
    const confirmText = el("reset-confirm-text");
    if (confirmText) {
      confirmText.textContent = isEn
        ? "Restore the original 12 households and clear all saved demo visits?"
        : "ମୂଳ ୧୨ଟି ଘରର ଡାଟା ଫେରାଇ ଆଣିବେ ଏବଂ ସେଭ୍ ହୋଇଥିବା ଡେମୋ ଭେଟ ଲିଭାଇବେ?";
      confirmText.setAttribute("lang", langAttr);
    }
    const yesLbl = el("reset-confirm-yes-label");
    if (yesLbl) {
      yesLbl.textContent = isEn ? "✓ Yes, reset" : "✓ ହଁ, ରିସେଟ୍ କରନ୍ତୁ";
      yesLbl.setAttribute("lang", langAttr);
    }
    const noLbl = el("reset-confirm-no-label");
    if (noLbl) {
      noLbl.textContent = isEn ? "× Cancel" : "× ବାତିଲ୍";
      noLbl.setAttribute("lang", langAttr);
    }
  }

  const FALLBACK_REASON_COPY = {
    no_speech: {
      or: "ସ୍ପଷ୍ଟ କଥା ଶୁଣାଗଲା ନାହିଁ। ଦୟାକରି ଟାଇପ୍ କରନ୍ତୁ କିମ୍ବା ଖାତାର ଫଟୋ ଉଠାନ୍ତୁ।",
      en: "No clear speech was heard. Please type or photograph a paper note."
    },
    mic_denied: {
      or: "ମାଇକ୍ ଅନୁମତି ମିଳିଲା ନାହିଁ। ଦୟାକରି ଟାଇପ୍ କରନ୍ତୁ କିମ୍ବା ଖାତାର ଫଟୋ ଉଠାନ୍ତୁ।",
      en: "Microphone permission was denied. Please type or photograph a paper note."
    },
    unsupported: {
      or: "ଏହି ବ୍ରାଉଜରରେ ସିଧା ଭଏସ୍ ଟାଇପିଂ ଉପଲବ୍ଧ ନାହିଁ। ଦୟାକରି ଟାଇପ୍ କରନ୍ତୁ କିମ୍ବା ଖାତାର ଫଟୋ ଉଠାନ୍ତୁ।",
      en: "Voice recognition is not supported on this browser. Please type or photograph a paper note."
    },
    audio_error: {
      or: "ଭଏସ୍ ରେକର୍ଡ ହୋଇପାରିଲା ନାହିଁ। ଦୟାକରି ଟାଇପ୍ କରନ୍ତୁ କିମ୍ବା ଖାତାର ଫଟୋ ଉଠାନ୍ତୁ।",
      en: "Voice recording could not complete. Please type or photograph a paper note."
    },
    manual: {
      or: "ଭେଟ ତଥ୍ୟ ଟାଇପ୍ କରନ୍ତୁ କିମ୍ବା ଖାତାର ଫଟୋ ଉଠାନ୍ତୁ।",
      en: "Type the visit update or photograph a paper note."
    }
  };

  function renderFallbackCardCopy() {
    const isEn = state.lang === "en";
    const langAttr = isEn ? "en" : "or";
    const reasonKey = FALLBACK_REASON_COPY[state.fallbackReasonKey]
      ? state.fallbackReasonKey
      : "manual";
    const reasonEl = el("fallback-reason-odia");
    if (reasonEl) {
      reasonEl.textContent = FALLBACK_REASON_COPY[reasonKey][langAttr];
      reasonEl.setAttribute("lang", langAttr);
    }

    const subEl = el("fallback-sub-text");
    if (subEl) {
      subEl.textContent = isEn
        ? "Choose text entry (100% offline) or snap a paper register note"
        : "ଟାଇପ୍ କରନ୍ତୁ (ସମ୍ପୂର୍ଣ୍ଣ ଅଫ୍ଲାଇନ୍) କିମ୍ବା ଖାତା ଲେଖାର ଫଟୋ ଉଠାନ୍ତୁ";
      subEl.setAttribute("lang", langAttr);
    }

    const closeLbl = el("fallback-close-label");
    if (closeLbl) {
      closeLbl.textContent = isEn ? "× Close" : "× ବନ୍ଦ";
      closeLbl.setAttribute("lang", langAttr);
    }
    const closeBtn = el("fallback-close-btn");
    if (closeBtn) {
      closeBtn.setAttribute("aria-label", isEn ? "Close" : "ବନ୍ଦ");
    }

    const tabTextSpan = document.querySelector("#fallback-tab-text span");
    if (tabTextSpan) {
      tabTextSpan.textContent = isEn ? "Type Note" : "ଟାଇପ୍ କରନ୍ତୁ";
      tabTextSpan.setAttribute("lang", langAttr);
    }
    const tabPhotoSpan = document.querySelector("#fallback-tab-photo span");
    if (tabPhotoSpan) {
      tabPhotoSpan.textContent = isEn ? "Paper Note Photo" : "ଖାତା ଫଟୋ ଉଠାନ୍ତୁ";
      tabPhotoSpan.setAttribute("lang", langAttr);
    }

    const typeLbl = el("type-label-text");
    if (typeLbl) {
      typeLbl.textContent = isEn ? "Type visit update" : "ଭେଟ ତଥ୍ୟ ଲେଖନ୍ତୁ";
      typeLbl.setAttribute("lang", langAttr);
    }
    const typeHelper = el("type-helper-text");
    if (typeHelper) {
      typeHelper.textContent = isEn
        ? "Odia, Romanised Odia or English (100% offline)"
        : "ଓଡ଼ିଆ, ଇଂରାଜୀ ଅକ୍ଷରରେ ଓଡ଼ିଆ କିମ୍ବା English ରେ ଲେଖନ୍ତୁ (ସମ୍ପୂର୍ଣ୍ଣ ଅଫ୍ଲାଇନ୍)";
      typeHelper.setAttribute("lang", langAttr);
    }
    const typeInput = el("type-input");
    if (typeInput) {
      typeInput.placeholder = isEn
        ? "Example: Upar Sahi, Ramesh Balia house. Mili weight 8.5 kg, polio drop."
        : "ଉଦାହରଣ: ଉପର ସାହି, ରମେଶ ବାଲିଆ ଘର। ମିଲିର ଓଜନ ୮.୫ କିଲୋ, ପୋଲିଓ ବୁନ୍ଦା।";
    }
    const typeSubmit = el("type-submit-label");
    if (typeSubmit) {
      typeSubmit.textContent = isEn ? "Check Update" : "ଯାଞ୍ଚ କରନ୍ତୁ";
      typeSubmit.setAttribute("lang", langAttr);
    }

    const photoWarnTitle = el("photo-warn-title");
    if (photoWarnTitle) {
      photoWarnTitle.textContent = isEn
        ? "Do not photograph national ID cards or phone numbers."
        : "ଆଧାର କାର୍ଡ କିମ୍ବା ଫୋନ୍ ନମ୍ବରର ଫଟୋ ଉଠାନ୍ତୁ ନାହିଁ।";
      photoWarnTitle.setAttribute("lang", langAttr);
    }
    const photoWarnSub = el("photo-warn-sub");
    if (photoWarnSub) {
      photoWarnSub.textContent = isEn
        ? "Photo is compressed locally and deleted after you Save."
        : "ଫଟୋ ଫୋନ୍ରେ ସଂକୁଚିତ ହୁଏ ଏବଂ ସେଭ୍ କରିବା ମାତ୍ରେ ଡିଲିଟ୍ ହୋଇଯାଏ।";
      photoWarnSub.setAttribute("lang", langAttr);
    }
    const photoHhLbl = el("photo-hh-label-text");
    if (photoHhLbl) {
      photoHhLbl.textContent = isEn ? "Select household" : "ଘର ବାଛନ୍ତୁ";
      photoHhLbl.setAttribute("lang", langAttr);
    }
    const photoHhHelper = el("photo-hh-helper-text");
    if (photoHhHelper) {
      photoHhHelper.textContent = isEn
        ? "Select household for this paper note"
        : "ଏହି ଖାତା ଲେଖା ପାଇଁ ଘର ବାଛନ୍ତୁ";
      photoHhHelper.setAttribute("lang", langAttr);
    }
    const photoCapture = el("photo-capture-label-text");
    if (photoCapture) {
      photoCapture.textContent = isEn ? "Snap Paper Note" : "ଖାତା ଫଟୋ ଉଠାନ୍ତୁ";
      photoCapture.setAttribute("lang", langAttr);
    }
    const photoContinue = el("photo-continue-label");
    if (photoContinue) {
      photoContinue.textContent = isEn ? "Confirm Numbers" : "ସଂଖ୍ୟା ଯାଞ୍ଚ କରନ୍ତୁ";
      photoContinue.setAttribute("lang", langAttr);
    }
  }

  function renderPrivacySheet() {
    const isEn = state.lang === "en";
    const langAttr = isEn ? "en" : "or";

    const titleEl = el("privacy-sheet-title");
    if (titleEl) {
      titleEl.textContent = isEn ? "Privacy First" : "ଗୋପନୀୟତା ପ୍ରଥମ";
      titleEl.setAttribute("lang", langAttr);
    }

    const subEl = el("privacy-sheet-subtitle");
    if (subEl) {
      subEl.textContent = isEn
        ? "Privacy-first field design"
        : "କ୍ଷେତ୍ର କର୍ମୀଙ୍କ ପାଇଁ ସୁରକ୍ଷିତ ବ୍ୟବସ୍ଥା";
      subEl.setAttribute("lang", langAttr);
    }

    const closeLbl = el("privacy-close-label");
    if (closeLbl) {
      closeLbl.textContent = isEn ? "× Close" : "× ବନ୍ଦ";
      closeLbl.setAttribute("lang", langAttr);
    }
    const closeBtn = el("privacy-close-btn");
    if (closeBtn) {
      closeBtn.setAttribute("aria-label", isEn ? "Close" : "ବନ୍ଦ");
    }

    const listEl = el("privacy-list");
    if (listEl) {
      listEl.setAttribute("lang", langAttr);
      const bullets = isEn
        ? [
            "<strong>Online &amp; offline audio/photos:</strong> Online recordings and paper-note photos are permanently deleted immediately upon Save. Offline recordings and photos stay strictly on-device in IndexedDB only until review, and are permanently deleted immediately upon Save, Discard, or Next-Visit Recheck.",
            "<strong>Zero national ID or phone storage:</strong> Aadhaar numbers and 10–12 digit phone numbers are stripped automatically and never stored.",
            "<strong>Ward-scoped DPDP minimization:</strong> Only your assigned ward's households stay on this phone (~200–250 families in full field deployment; 12 seeded Ward 4 families here).",
            "<strong>Built for Odisha frontline teams:</strong> Designed for Odisha's 49,500+ ASHA workers and 74,000+ Anganwadi workers. In live relay mode, audio is sent to speech services solely for text extraction."
          ]
        : [
            "<strong>ଅନ୍ଲାଇନ୍ ଓ ଅଫ୍ଲାଇନ୍ ଅଡିଓ/ଫଟୋ:</strong> ଅନ୍ଲାଇନ୍ ରେକର୍ଡିଂ ଓ ଖାତା ଫଟୋ ସେଭ୍ କରିବା ମାତ୍ରେ ସ୍ଥାୟୀ ଭାବେ ଡିଲିଟ୍ ହୋଇଯାଏ। ଅଫ୍ଲାଇନ୍ ରେକର୍ଡିଂ/ଫଟୋ କେବଳ ଯାଞ୍ଚ ପର୍ଯ୍ୟନ୍ତ ଏହି ଫୋନ୍ର IndexedDB ରେ ସୁରକ୍ଷିତ ରହେ ଏବଂ ସେଭ୍, ବାତିଲ୍ କିମ୍ବା ପରବର୍ତ୍ତୀ ଭେଟରେ ଯାଞ୍ଚ କଲେ ତୁରନ୍ତ ଡିଲିଟ୍ ହୋଇଯାଏ।",
            "<strong>କୌଣସି ID କିମ୍ବା ଫୋନ୍ ନମ୍ବର ସେଭ୍ ହୁଏ ନାହିଁ:</strong> ଆଧାର ନମ୍ବର ଏବଂ ୧୦–୧୨ ଅଙ୍କ ବିଶିଷ୍ଟ ଫୋନ୍ ନମ୍ବର ଆପେ ଆପେ ହଟିଯାଏ ଏବଂ କେବେ ବି ସେଭ୍ ହୁଏ ନାହିଁ।",
            "<strong>କେବଳ ନିଜ ୱାର୍ଡର ତଥ୍ୟ (DPDP ସୁରକ୍ଷିତ):</strong> ଏହି ଫୋନ୍ରେ କେବଳ ଆପଣଙ୍କ ଦାୟିତ୍ୱରେ ଥିବା ୱାର୍ଡର ପରିବାର ତଥ୍ୟ ରହେ (କ୍ଷେତ୍ରରେ ~୨୦୦–୨୫୦ ପରିବାର; ଏଠାରେ ୱାର୍ଡ ୪ର ୧୨ଟି ପରିବାର)।",
            "<strong>ଓଡ଼ିଶାର ASHA ଓ ଅଙ୍ଗନୱାଡ଼ି କର୍ମୀଙ୍କ ପାଇଁ:</strong> ଓଡ଼ିଶାର ୪୯,୫୦୦+ ASHA ଏବଂ ୭୪,୦୦୦+ ଅଙ୍ଗନୱାଡ଼ି କର୍ମୀଙ୍କ ପାଇଁ ନିର୍ମିତ। ଲାଇଭ୍ ମୋଡ୍ରେ ଅଡିଓ କେବଳ ଲେଖା ପ୍ରସ୍ତୁତ କରିବା ପାଇଁ ବ୍ୟବହୃତ ହୁଏ।"
          ];
      listEl.innerHTML = bullets.map((item) => `<li>${item}</li>`).join("");
    }

    const footerEl = el("privacy-mohfw-note");
    if (footerEl) {
      footerEl.textContent = isEn
        ? "Screening guidance follows MoHFW guidelines — not a substitute for ANM or clinical advice."
        : "ସ୍କ୍ରିନିଂ ସୂଚନା MoHFW ନିର୍ଦ୍ଦେଶିକା ଅନୁସାରେ — ଏହା ANM କିମ୍ବା ଡାକ୍ତରଙ୍କ ପରାମର୍ଶର ବିକଳ୍ପ ନୁହେଁ।";
      footerEl.setAttribute("lang", langAttr);
    }
  }

  // =========================================================================
  // ROLE & NAVIGATION RENDERING
  // =========================================================================

  function switchRole(newRole) {
    cleanupDraftAudio();
    state.role = newRole === "supervisor" ? "supervisor" : "asha";
    saveFlag(LS_KEYS.role, state.role);
    renderRoleViews();
  }

  function renderRoleViews() {
    const isSup = state.role === "supervisor";
    el("asha-workspace").classList.toggle("hidden", isSup);
    el("bottom-nav").classList.toggle("hidden", isSup);
    el("supervisor-workspace").classList.toggle("hidden", !isSup);

    // Sync drawer role switcher
    el("role-btn-asha").classList.toggle("active", !isSup);
    el("role-btn-asha").setAttribute("aria-checked", String(!isSup));
    el("role-btn-supervisor").classList.toggle("active", isSup);
    el("role-btn-supervisor").setAttribute("aria-checked", String(isSup));

    renderHeaderAndDrawer();
    if (isSup) {
      renderSupervisorDashboard();
    } else {
      switchTab(state.activeTab);
    }
  }

  function switchTab(tabName) {
    if (state.activeTab !== tabName) {
      cleanupDraftAudio();
      resetDiscardConfirm();
    }
    state.activeTab = tabName;
    const panels = {
      record: el("panel-record"),
      ward: el("panel-ward"),
      export: el("panel-export")
    };
    const navs = {
      record: el("nav-record"),
      ward: el("nav-ward"),
      export: el("nav-export")
    };
    const tabIndexMap = { record: 0, ward: 1, export: 2 };
    const navTrack = el("bottom-nav-track");
    if (navTrack) {
      navTrack.style.setProperty(
        "--active-tab",
        String(tabIndexMap[tabName] !== undefined ? tabIndexMap[tabName] : 0)
      );
      navTrack.setAttribute("data-lang", state.lang === "en" ? "en" : "or");
    }

    for (const key of Object.keys(panels)) {
      const active = key === tabName;
      panels[key].classList.toggle("hidden", !active);
      navs[key].classList.toggle("active", active);
      if (active) navs[key].setAttribute("aria-current", "page");
      else navs[key].removeAttribute("aria-current");
    }

    if (tabName === "ward") {
      stopIdleCueRotation();
      renderWardTab();
    } else if (tabName === "export") {
      stopIdleCueRotation();
      renderExportTab();
    } else {
      renderRecordTab();
      if (!state.isRecording && state.heardBox && state.heardBox.mode === "idle") {
        startIdleCueRotation();
      }
    }
  }

  function renderHeaderAndDrawer() {
    el("toggle-offline").checked = state.simOffline;
    el("toggle-midway").checked = state.simMidway;

    // Option B: Conditional Slim Amber Offline Status Dock directly beneath header
    const dock = el("offline-status-dock");
    const dockText = el("offline-dock-text");
    const dockReviewBtn = el("offline-dock-review-btn");
    const dockReviewLabel = el("offline-dock-review-label");
    const dockSavedNote = el("offline-dock-saved-note");
    if (!dock) return;

    const isEn = state.lang === "en";
    const isOfflineNow = state.simOffline || !navigator.onLine;
    const queuedItems = state.pendingQueue.filter(
      (q) => q.status === "queued_offline"
    );
    const pendingItems = state.pendingQueue.filter(
      (q) => q.status === "pending_review"
    );

    if (isOfflineNow) {
      dock.classList.remove("hidden");
      dock.classList.remove("is-review-ready");
      if (dockText) {
        dockText.setAttribute("lang", isEn ? "en" : "or");
        dockText.textContent =
          queuedItems.length > 0
            ? isEn
              ? `Offline · ${queuedItems.length} saved on phone`
              : `ଅଫ୍ଲାଇନ୍ · ${toOdiaDigits(queuedItems.length)}ଟି ଫୋନ୍ରେ ସେଭ୍ ଅଛି`
            : isEn
            ? "Offline · Voice clips save on phone"
            : "ଅଫ୍ଲାଇନ୍ · କଥା ଫୋନ୍ରେ ସେଭ୍ ହେବ";
      }
      if (dockReviewBtn) dockReviewBtn.classList.add("hidden");
      if (dockSavedNote) {
        dockSavedNote.classList.remove("hidden");
        dockSavedNote.setAttribute("lang", isEn ? "en" : "or");
        dockSavedNote.textContent = isEn ? "Saved on phone" : "ଫୋନ୍ରେ ସେଭ୍ ହେଲା";
      }
    } else if (pendingItems.length > 0 || queuedItems.length > 0) {
      const readyCount = pendingItems.length + queuedItems.length;
      dock.classList.remove("hidden");
      dock.classList.add("is-review-ready");
      if (dockText) {
        dockText.setAttribute("lang", isEn ? "en" : "or");
        dockText.textContent = isEn
          ? `Online · ${readyCount} offline ${readyCount === 1 ? "visit" : "visits"} ready`
          : `ଅନ୍ଲାଇନ୍ · ${toOdiaDigits(readyCount)}ଟି ଅଫ୍ଲାଇନ୍ ଭେଟ ବାକି ଅଛି`;
      }
      if (dockReviewBtn) dockReviewBtn.classList.remove("hidden");
      if (dockReviewLabel) {
        dockReviewLabel.setAttribute("lang", isEn ? "en" : "or");
        dockReviewLabel.textContent = isEn ? "Review →" : "ଯାଞ୍ଚ କରନ୍ତୁ →";
      }
      if (dockSavedNote) dockSavedNote.classList.add("hidden");
    } else {
      dock.classList.add("hidden");
      dock.classList.remove("is-review-ready");
    }
  }

  // =========================================================================
  // TAB 1: RECORD SCREEN, PRIORITY VISITS & DUAL FALLBACK
  // =========================================================================

  // =========================================================================
  // MODULE B1: ACTIVE HOUSEHOLD CONTEXT PILL ("SAME HOUSE, NEXT MEMBER")
  // =========================================================================

  function setActiveHouseContext(hh, member) {
    if (!hh || !member) return;
    state.activeHouseContext = {
      householdId: hh.hhId,
      memberId: member.id,
      hh,
      member
    };
    state.selectedHhId = null;
    switchTab("record");
    const wheel = el("konark-wheel-wrap");
    if (wheel && wheel.scrollIntoView) {
      wheel.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function clearActiveHouseContext() {
    state.activeHouseContext = null;
    renderActiveHouseContextPill();
  }

  function renderActiveHouseContextPill() {
    const pill = el("active-context-pill");
    const textEl = el("active-context-text");
    if (!pill || !textEl) return;

    const ctx = state.activeHouseContext;
    if (!ctx) {
      pill.classList.add("hidden");
      return;
    }

    const isEn = state.lang === "en";
    const hh =
      state.households.find((h) => h.hhId === ctx.householdId) || ctx.hh;
    const member =
      (hh && (hh.members || []).find((m) => m.id === ctx.memberId)) ||
      ctx.member;
    if (!hh || !member) {
      state.activeHouseContext = null;
      pill.classList.add("hidden");
      return;
    }

    const hhLabel = tName(
      hh.namePair || (isEn ? hh.headName : hh.headOdia),
      state.lang
    );
    const memberLabel = tName(
      member.namePair || (isEn ? member.shortName || member.name : member.odia || member.name),
      state.lang
    );

    textEl.setAttribute("lang", isEn ? "en" : "or");
    textEl.textContent = isEn
      ? `House: ${hhLabel} · Member: ${memberLabel}`
      : `ଘର: ${hhLabel} · ସଦସ୍ୟ: ${memberLabel}`;
    pill.classList.remove("hidden");
  }

  function getLocalizedRelationLabel(member, lang) {
    const rel = String((member && member.relation) || "").toLowerCase();
    const isEn = lang === "en";
    if (rel.includes("twin")) return isEn ? "Twin" : "ଯମଜ";
    if (rel.includes("wife") || rel.includes("mother") || rel.includes("pregnant")) {
      return isEn ? "Mother" : "ମାଆ";
    }
    if (rel.includes("daughter")) return isEn ? "Daughter" : "ଝିଅ";
    if (rel.includes("son")) return isEn ? "Son" : "ପୁଅ";
    if (rel.includes("husband") || rel.includes("head") || rel.includes("father")) {
      return isEn ? "Head" : "ମୁଖ୍ୟ";
    }
    return member && member.relation ? member.relation : isEn ? "Member" : "ସଦସ୍ୟ";
  }

  // =========================================================================
  // MODULE B2: OFFLINE HOUSEHOLD ANCHOR & INSTANT DOORSTEP SNAPSHOT
  // =========================================================================

  function formatDaysAgoLabel(ts, lang) {
    if (!ts) return "";
    const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
    if (lang === "en") {
      if (days === 0) return "today";
      if (days === 1) return "1d ago";
      return `${days}d ago`;
    }
    if (days === 0) return "ଆଜି";
    if (days === 1) return "୧ ଦିନ ପୂର୍ବେ";
    return `${toOdiaDigits(days)} ଦିନ ପୂର୍ବେ`;
  }

  function buildHouseholdSnapshot(hh, lang) {
    const isEn = lang === "en";
    const hhVisits = state.visits
      .filter((v) => v.hhId === hh.hhId)
      .sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a));
    const latestVisitTs = hhVisits[0] ? resolveVisitTimestamp(hhVisits[0]) : null;

    const memberLines = (hh.members || []).map((m) => {
      const mName = tName(
        m.namePair || (isEn ? m.shortName || m.name : m.odia || m.name),
        lang
      );
      // Find latest visit for this specific member if available
      const mVisit = hhVisits.find((v) => {
        const vn = String(v.memberName || "").toLowerCase();
        const mn = String(m.name || "").toLowerCase();
        const ms = String(m.shortName || "").toLowerCase();
        return (vn && (vn.includes(ms) || mn.includes(vn))) || false;
      });
      const refTs = mVisit ? resolveVisitTimestamp(mVisit) : latestVisitTs;
      const agoStr = refTs ? formatDaysAgoLabel(refTs, lang) : "";

      const metrics = [];
      if (typeof m.weightKg === "number") {
        metrics.push(
          isEn
            ? `Last wt: ${m.weightKg} kg`
            : `ଶେଷ ଓଜନ: ${formatCardNumber(m.weightKg, !Number.isInteger(m.weightKg), "or")} kg`
        );
      }
      if (typeof m.muacCm === "number") {
        metrics.push(
          isEn
            ? `MUAC: ${m.muacCm} cm`
            : `MUAC: ${formatCardNumber(m.muacCm, !Number.isInteger(m.muacCm), "or")} cm`
        );
      }
      if (typeof m.hbGdl === "number") {
        metrics.push(
          isEn
            ? `Hb: ${m.hbGdl} g/dL`
            : `Hb: ${formatCardNumber(m.hbGdl, true, "or")} g/dL`
        );
      }
      if (m.bpReading) {
        metrics.push(`BP: ${m.bpReading}`);
      }
      if (m.pregnantMonths) {
        metrics.push(
          isEn
            ? `${m.pregnantMonths}m pregnant`
            : `${toOdiaDigits(m.pregnantMonths)} ମାସ ଗର୍ଭବତୀ`
        );
      }
      if (metrics.length === 0) {
        metrics.push(
          isEn
            ? m.ageLabel || m.relation || "Registered member"
            : `${getLocalizedRelationLabel(m, "or")} · ${m.ageLabel || ""}`.replace(/\s*·\s*$/, "")
        );
      }

      const suffix = agoStr ? ` (${agoStr})` : "";
      return `${mName} · ${metrics.slice(0, 2).join(", ")}${suffix}`;
    });

    // Compute Due Now / Overdue Care chips locally from IndexedDB state
    const dueChips = [];
    if (hh.recheckPinnedAt) {
      dueChips.push({
        tone: "amber",
        text: isEn
          ? `Needs Re-measure (${hh.recheckMetric || "Check"})`
          : `ପୁଣି ମାପିବାକୁ ଅଛି (${hh.recheckMetric || "ଯାଞ୍ଚ"})`
      });
    }
    for (const m of hh.members || []) {
      if (typeof m.hbGdl === "number" && m.hbGdl < 7) {
        dueChips.push({
          tone: "amber",
          text: isEn
            ? `Urgent ANM referral · Hb ${m.hbGdl} g/dL`
            : `ଜରୁରୀ ANM ରେଫର୍ · Hb ${formatCardNumber(m.hbGdl, true, "or")} g/dL`
        });
      }
      if (m.underweightWatch) {
        dueChips.push({
          tone: "amber",
          text: isEn
            ? `${m.shortName || m.name}: Weight drop watch`
            : `${m.odia || m.shortName || m.name}: ଓଜନ କମିବା ଉପରେ ନଜର`
        });
      }
      if (m.ancStatus && /due|ifa|tt|check/i.test(m.ancStatus)) {
        dueChips.push({
          tone: "teal",
          text: isEn ? m.ancStatus : `${m.odia || m.shortName || m.name}: ${m.ancStatus}`
        });
      }
      if (m.immunisation && /due|mr|dpt|penta|polio|vitamin/i.test(m.immunisation)) {
        dueChips.push({
          tone: "teal",
          text: isEn
            ? `${m.shortName || m.name}: ${m.immunisation}`
            : `${m.odia || m.shortName || m.name}: ${m.immunisation}`
        });
      }
    }
    if (dueChips.length === 0) {
      const reminder = isEn ? hh.careReminderEn : hh.careReminderOdia;
      if (reminder) {
        dueChips.push({ tone: "teal", text: reminder });
      }
    }

    return {
      memberLines,
      dueChips: dueChips.slice(0, 3)
    };
  }

  function renderOfflineAnchorCard() {
    const card = el("offline-anchor-card");
    if (!card) return;

    const item = state.activeOfflineAnchorId
      ? state.pendingQueue.find(
          (q) => q.id === state.activeOfflineAnchorId && q.status === "queued_offline"
        )
      : null;

    if (!item) {
      state.activeOfflineAnchorId = null;
      card.classList.add("hidden");
      return;
    }

    card.classList.remove("hidden");
    const isEn = state.lang === "en";
    const q = fromOdiaDigits(state.offlineAnchorSearch || "").trim().toLowerCase();

    const searchInput = el("offline-anchor-search");
    if (searchInput && searchInput.value !== (state.offlineAnchorSearch || "")) {
      searchInput.value = state.offlineAnchorSearch || "";
    }

    const filtered = state.households.filter((hh) => {
      if (!q) return true;
      const hay = [
        hh.hhId,
        hh.headName,
        hh.headOdia,
        hh.sahi,
        hh.sahiOdia,
        ...(hh.members || []).map((m) => `${m.name} ${m.odia || ""}`)
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    const pillsEl = el("offline-anchor-pills");
    if (pillsEl) {
      pillsEl.innerHTML = filtered
        .map((hh) => {
          const isSelected = item.anchoredHouseholdId === hh.hhId;
          const headLbl = tName(
            hh.namePair || (isEn ? hh.headName : hh.headOdia),
            state.lang
          );
          const sahiLbl = tName(
            hh.sahiPair || (isEn ? hh.sahi : hh.sahiOdia),
            state.lang
          );
          return `
            <button
              type="button"
              class="anchor-hh-pill${isSelected ? " active" : ""}"
              data-anchor-hh="${escapeHtml(hh.hhId)}"
              aria-pressed="${String(isSelected)}"
            >
              <span lang="${isEn ? "en" : "or"}">${escapeHtml(headLbl)} · ${escapeHtml(sahiLbl)}</span>
            </button>
          `;
        })
        .join("");

      pillsEl.querySelectorAll("[data-anchor-hh]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectOfflineAnchorHousehold(btn.getAttribute("data-anchor-hh"));
        });
      });
    }

    // Instant Local Doorstep Snapshot if household is anchored
    const snapBox = el("offline-snapshot-box");
    const anchoredHh = item.anchoredHouseholdId
      ? state.households.find((h) => h.hhId === item.anchoredHouseholdId)
      : null;

    if (snapBox && anchoredHh) {
      const snap = buildHouseholdSnapshot(anchoredHh, state.lang);
      el("offline-snapshot-hh").textContent = anchoredHh.hhId;
      el("offline-snapshot-members").innerHTML = snap.memberLines
        .map(
          (line) =>
            `<div class="snapshot-member-row" lang="${isEn ? "en" : "or"}">${escapeHtml(line)}</div>`
        )
        .join("");

      const dueEl = el("offline-snapshot-due");
      if (snap.dueChips.length > 0) {
        dueEl.classList.remove("hidden");
        dueEl.innerHTML = snap.dueChips
          .map(
            (chip) =>
              `<span class="snapshot-due-chip ${chip.tone === "amber" ? "due-amber" : "due-teal"}" lang="${isEn ? "en" : "or"}">${escapeHtml(chip.text)}</span>`
          )
          .join("");
      } else {
        dueEl.classList.add("hidden");
        dueEl.innerHTML = "";
      }
      snapBox.classList.remove("hidden");
    } else if (snapBox) {
      snapBox.classList.add("hidden");
    }
  }

  async function selectOfflineAnchorHousehold(hhId) {
    if (!state.activeOfflineAnchorId) return;
    const item = state.pendingQueue.find(
      (q) => q.id === state.activeOfflineAnchorId
    );
    if (!item) return;

    item.anchoredHouseholdId = hhId;
    await dbPut("pendingQueue", item);
    await refreshDataFromDB();
    renderHeaderAndDrawer();
    renderOfflineAnchorCard();
  }

  // =========================================================================
  // MODULE A1: PENDING REVIEW QUEUE & OWN-VOICE REPLAY
  // =========================================================================

  function buildExtractedDraftForQueueItem(item) {
    if (!item) return null;
    if (item.captureType === "photo") {
      const hh =
        state.households.find((h) => h.hhId === item.anchoredHouseholdId) || null;
      return {
        captureType: "photo",
        hhId: hh ? hh.hhId : null,
        rawTranscript: item.rawTranscript || "",
        preparedAt: Date.now()
      };
    }

    const rawText = String(item.rawTranscript || "").trim();
    let matchedHh = item.anchoredHouseholdId
      ? state.households.find((h) => h.hhId === item.anchoredHouseholdId) || null
      : null;

    if (!matchedHh && rawText) {
      const locHint = getSimulatedLocationHint(state.simMidway);
      const candidates = selectCandidateHouseholds(state.households, {
        text: rawText,
        locationHint: locHint
      });
      const match = matchHousehold(rawText, candidates, locHint);
      if (match.status === "matched" && match.household) {
        matchedHh = match.household;
      }
    }

    const parsed = matchedHh
      ? parseVisitForHousehold(
          rawText,
          matchedHh,
          state.visits,
          item.anchoredMemberId || null
        )
      : null;

    return {
      captureType: "audio",
      hhId: matchedHh ? matchedHh.hhId : null,
      anchoredMemberId: item.anchoredMemberId || null,
      rawTranscript: rawText,
      summaryPreview:
        parsed && parsed.changes && parsed.changes.length > 0
          ? parsed.odiaCaption
          : rawText.slice(0, 60),
      preparedAt: Date.now()
    };
  }

  async function processQueuedOfflineToPendingReview() {
    const queued = state.pendingQueue.filter(
      (q) => q.status === "queued_offline"
    );
    if (queued.length === 0) return 0;

    for (const item of queued) {
      item.extractedDraft = buildExtractedDraftForQueueItem(item);
      item.status = "pending_review";
      await dbPut("pendingQueue", item);
    }

    state.activeOfflineAnchorId = null;
    state.offlineAnchorSearch = "";
    await refreshDataFromDB();
    renderHeaderAndDrawer();
    if (state.role === "asha" && state.activeTab === "record") {
      renderRecordTab();
    }
    return queued.length;
  }

  function formatQueueCaptureTime(ts, lang) {
    if (!ts) return "";
    try {
      const d = new Date(ts);
      const str = d.toLocaleTimeString(lang === "en" ? "en-IN" : "en-IN", {
        hour: "numeric",
        minute: "2-digit"
      });
      return lang === "en" ? str : toOdiaDigits(str);
    } catch (_e) {
      return "";
    }
  }

  function renderPendingReviewTray() {
    const tray = el("pending-review-tray");
    const heading = el("pending-review-heading");
    const listEl = el("pending-review-list");
    if (!tray || !heading || !listEl) return;

    const activeIds = new Set(
      state.activeDraft
        ? [state.activeDraft.queueId, state.activeDraft.photoQueueId].filter(Boolean)
        : []
    );
    const readyItems = state.pendingQueue
      .filter((q) => q.status === "pending_review" && !activeIds.has(q.id))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (readyItems.length === 0) {
      tray.classList.add("hidden");
      listEl.innerHTML = "";
      return;
    }

    const isEn = state.lang === "en";
    heading.setAttribute("lang", isEn ? "en" : "or");
    heading.textContent = isEn
      ? `Pending Review (${readyItems.length})`
      : `ଯାଞ୍ଚ ବାକି ଅଛି (${toOdiaDigits(readyItems.length)})`;

    listEl.innerHTML = readyItems
      .map((item) => {
        const hhId =
          item.anchoredHouseholdId ||
          (item.extractedDraft && item.extractedDraft.hhId) ||
          null;
        const hh = hhId
          ? state.households.find((h) => h.hhId === hhId)
          : null;
        const title = hh
          ? `${tName(hh.namePair || (isEn ? hh.headName : hh.headOdia), state.lang)} · ${tName(hh.sahiPair || (isEn ? hh.sahi : hh.sahiOdia), state.lang)}`
          : isEn
          ? "Untagged · Offline capture"
          : "ଅଜଣା ଘର · ଅଫ୍ଲାଇନ୍ କ୍ଲିପ୍";
        const typeLabel =
          item.captureType === "photo"
            ? isEn
              ? "Paper note photo"
              : "ଖାତା ଫଟୋ"
            : isEn
            ? `Voice clip (${item.durationSec || 1}s)`
            : `ସ୍ୱର କ୍ଲିପ୍ (${toOdiaDigits(item.durationSec || 1)} ସେ.)`;
        const timeStr = formatQueueCaptureTime(item.createdAt, state.lang);
        const meta = timeStr ? `${timeStr} · ${typeLabel}` : typeLabel;
        const btnText = isEn ? "Review" : "ଯାଞ୍ଚ କରନ୍ତୁ";
        return `
          <div class="pending-review-row">
            <div class="pending-review-info">
              <span class="pending-review-title" lang="${isEn ? "en" : "or"}">${escapeHtml(title)}</span>
              <span class="pending-review-meta" lang="${isEn ? "en" : "or"}">${escapeHtml(meta)}</span>
            </div>
            <button
              type="button"
              class="btn-primary btn-compact"
              data-review-pq="${escapeHtml(item.id)}"
            >
              <span lang="${isEn ? "en" : "or"}">${escapeHtml(btnText)}</span>
            </button>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-review-pq]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openPendingReviewItem(btn.getAttribute("data-review-pq"));
      });
    });

    tray.classList.remove("hidden");
  }

  async function openPendingReviewItem(queueId) {
    const item = state.pendingQueue.find((q) => q.id === queueId);
    if (!item) return;

    cleanupDraftAudio();
    resetDiscardConfirm();

    // Option 4A: Track continuous offline triage session progress
    const pendingList = state.pendingQueue.filter(
      (q) => q.status === "pending_review"
    );
    const remainingCount = Math.max(1, pendingList.length);
    if (
      !state.offlineTriageSession ||
      !state.offlineTriageSession.wasFromQueue
    ) {
      state.offlineTriageSession = {
        total: remainingCount,
        currentIndex: 1,
        wasFromQueue: true
      };
    } else {
      const total = Math.max(state.offlineTriageSession.total, remainingCount);
      const completed = Math.max(0, total - remainingCount);
      state.offlineTriageSession = {
        total,
        currentIndex: Math.min(total, completed + 1),
        wasFromQueue: true
      };
    }

    if (item.captureType === "photo") {
      const hh =
        state.households.find((h) => h.hhId === item.anchoredHouseholdId) ||
        state.households[0];
      if (!hh) return;
      let photoUrl = null;
      if (item.photoBlob) {
        try {
          photoUrl = URL.createObjectURL(item.photoBlob);
          activeDraftAudio.photoUrl = photoUrl;
        } catch (_e) {
          photoUrl = null;
        }
      }
      openDraftForHousehold(
        hh,
        item.rawTranscript || "",
        null,
        `${hh.headOdia} · ${hh.sahiOdia} (ଖାତା ଫଟୋ · ${hh.hhId})`,
        { queueId: item.id, dataUrl: photoUrl },
        item.anchoredMemberId || null,
        true
      );
      return;
    }

    const transcript =
      (item.extractedDraft && item.extractedDraft.rawTranscript) ||
      item.rawTranscript ||
      "";
    const resolvedHhId =
      item.anchoredHouseholdId ||
      (item.extractedDraft && item.extractedDraft.hhId) ||
      null;

    if (resolvedHhId) {
      const anchoredHh = state.households.find((h) => h.hhId === resolvedHhId);
      if (anchoredHh) {
        openDraftForHousehold(
          anchoredHh,
          transcript,
          item.id,
          `${anchoredHh.headOdia} · ${anchoredHh.sahiOdia} (${anchoredHh.hhId})`,
          null,
          item.anchoredMemberId || null,
          true
        );
        return;
      }
    }

    if (transcript) {
      await processTranscriptToReview(
        transcript,
        item.id,
        getSimulatedLocationHint(state.simMidway),
        item.anchoredHouseholdId
          ? {
              householdId: item.anchoredHouseholdId,
              memberId: item.anchoredMemberId || null
            }
          : null,
        true
      );
      return;
    }

    // Fallback: let worker pick household via disambiguation
    state.pendingDisambig = {
      rawTranscript: "",
      queueId: item.id,
      fromOfflineQueue: true,
      candidates: state.households.slice(0, 4),
      promptOdia: "ଏହି ଭେଟ କେଉଁ ଘର ପାଇଁ?",
      promptEn: "Which household is this visit for?",
      locationNote: ""
    };
    renderRecordTab();
  }

  function toggleDraftAudioPlayback() {
    const draft = state.activeDraft;
    if (!draft || !draft.queueId) return;
    const item = state.pendingQueue.find(
      (q) => q.id === draft.queueId && q.captureType === "audio"
    );
    if (!item) return;

    // If currently playing this draft, pause cleanly
    if (activeDraftAudio.isPlaying && activeDraftAudio.queueId === item.id) {
      if (activeDraftAudio.audioEl) {
        try {
          activeDraftAudio.audioEl.pause();
        } catch (_e) {}
      }
      if (activeDraftAudio.simTimerId) {
        clearInterval(activeDraftAudio.simTimerId);
        activeDraftAudio.simTimerId = null;
      }
      if ("speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch (_e) {}
      }
      activeDraftAudio.isPlaying = false;
      syncDraftAudioUI();
      return;
    }

    // Resume or start real HTMLAudioElement playback
    const canPlayRealBlob =
      !item.isSimulatedAudio &&
      item.audioBlob &&
      item.audioBlob.size > 0;

    if (canPlayRealBlob) {
      if (activeDraftAudio.queueId !== item.id || !activeDraftAudio.audioEl) {
        if (activeDraftAudio.audioEl) {
          try {
            activeDraftAudio.audioEl.pause();
          } catch (_e) {}
        }
        if (activeDraftAudio.url) {
          try {
            URL.revokeObjectURL(activeDraftAudio.url);
          } catch (_e) {}
        }
        const objUrl = URL.createObjectURL(item.audioBlob);
        const audio = new Audio(objUrl);
        activeDraftAudio.url = objUrl;
        activeDraftAudio.audioEl = audio;
        activeDraftAudio.queueId = item.id;
        activeDraftAudio.durationSec = item.durationSec || 1;
        activeDraftAudio.elapsedSec = 0;

        audio.addEventListener("loadedmetadata", () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            activeDraftAudio.durationSec = audio.duration;
            syncDraftAudioUI();
          }
        });
        audio.addEventListener("timeupdate", () => {
          activeDraftAudio.elapsedSec = audio.currentTime || 0;
          syncDraftAudioUI();
        });
        audio.addEventListener("ended", () => {
          activeDraftAudio.isPlaying = false;
          activeDraftAudio.elapsedSec = 0;
          syncDraftAudioUI();
        });
      }

      activeDraftAudio.isPlaying = true;
      syncDraftAudioUI();
      activeDraftAudio.audioEl.play().catch(() => {
        activeDraftAudio.isPlaying = false;
        syncDraftAudioUI();
      });
      return;
    }

    // Simulated Demo audio clip: animate progress bar & replay spoken transcript via speakText()
    const totalSec = Math.max(2, Number(item.durationSec) || 6);
    if (activeDraftAudio.queueId !== item.id) {
      activeDraftAudio.queueId = item.id;
      activeDraftAudio.elapsedSec = 0;
      activeDraftAudio.durationSec = totalSec;
    } else if (activeDraftAudio.elapsedSec >= totalSec) {
      activeDraftAudio.elapsedSec = 0;
    }
    activeDraftAudio.isPlaying = true;
    syncDraftAudioUI();

    if (item.rawTranscript) {
      speakText(item.rawTranscript, "or-IN");
    }

    if (activeDraftAudio.simTimerId) {
      clearInterval(activeDraftAudio.simTimerId);
    }
    activeDraftAudio.simTimerId = setInterval(() => {
      if (!activeDraftAudio.isPlaying) {
        clearInterval(activeDraftAudio.simTimerId);
        activeDraftAudio.simTimerId = null;
        return;
      }
      activeDraftAudio.elapsedSec = Math.min(
        activeDraftAudio.durationSec,
        activeDraftAudio.elapsedSec + 0.2
      );
      if (activeDraftAudio.elapsedSec >= activeDraftAudio.durationSec) {
        clearInterval(activeDraftAudio.simTimerId);
        activeDraftAudio.simTimerId = null;
        activeDraftAudio.isPlaying = false;
        activeDraftAudio.elapsedSec = 0;
      }
      syncDraftAudioUI();
    }, 200);
  }

  function resetDiscardConfirm() {
    if (state.discardConfirmTimerId) {
      clearTimeout(state.discardConfirmTimerId);
      state.discardConfirmTimerId = null;
    }
    state.discardConfirming = false;
    const btn = el("discard-draft-btn");
    const lbl = el("discard-draft-label");
    if (btn) btn.classList.remove("is-confirming");
    if (lbl) {
      lbl.textContent = state.lang === "en" ? "Discard" : "ବାତିଲ୍";
      lbl.setAttribute("lang", state.lang === "en" ? "en" : "or");
    }
  }

  async function handleDiscardButtonClick() {
    if (!state.activeDraft) return;
    if (!state.discardConfirming) {
      state.discardConfirming = true;
      const btn = el("discard-draft-btn");
      const lbl = el("discard-draft-label");
      if (btn) btn.classList.add("is-confirming");
      if (lbl) {
        lbl.textContent =
          state.lang === "en" ? "Tap to Confirm" : "ନିଶ୍ଚିତ ବାତିଲ୍?";
        lbl.setAttribute("lang", state.lang === "en" ? "en" : "or");
      }
      if (state.discardConfirmTimerId) {
        clearTimeout(state.discardConfirmTimerId);
      }
      state.discardConfirmTimerId = setTimeout(() => {
        resetDiscardConfirm();
      }, 4000);
      return;
    }
    resetDiscardConfirm();
    await discardActiveDraft();
  }

  async function discardActiveDraft() {
    const draft = state.activeDraft;
    if (!draft) return;
    const wasFromQueue = Boolean(draft.fromOfflineQueue);

    cleanupDraftAudio();
    resetDiscardConfirm();
    for (const qid of [draft.queueId, draft.photoQueueId]) {
      if (qid) {
        await dbDelete("pendingQueue", qid);
      }
    }

    state.activeDraft = null;
    state.selectedHhId = null;
    await refreshDataFromDB();
    renderHeaderAndDrawer();

    showAppToast(
      state.lang === "en"
        ? "Draft discarded · audio deleted"
        : "ଡ୍ରାଫ୍ଟ ବାତିଲ୍ ହେଲା · ଅଡିଓ ଡିଲିଟ୍ ହେଲା",
      4000
    );

    // Option 4A: Direct auto-advance to next unresolved offline visit if any remain
    const remainingPending = state.pendingQueue.filter(
      (q) => q.status === "pending_review"
    );
    if (wasFromQueue && remainingPending.length > 0) {
      await openPendingReviewItem(remainingPending[0].id);
      return;
    }

    state.offlineTriageSession = null;
    switchTab("record");
  }

  // =========================================================================
  // MODULE A2: 1-TAP ZERO-PII ANM REFERRAL HANDOFF
  // =========================================================================

  function buildAnmReferralSlip(visit, household, lang) {
    const useLang = lang === "en" ? "en" : "or";
    const hh = household || {};
    const dateStr = formatIsoDate(visit);
    const sahiStr = tName(
      hh.sahiPair || (useLang === "en" ? hh.sahi : hh.sahiOdia) || "Upar Sahi",
      useLang
    );

    // Resolve first name + age/status ONLY (zero full history, zero Aadhaar/phone)
    const memberObj = (hh.members || []).find(
      (m) =>
        m.name === visit.memberName ||
        m.shortName === visit.memberName ||
        (visit.memberName &&
          m.name &&
          m.name.toLowerCase().includes(String(visit.memberName).toLowerCase()))
    );
    const firstName = memberObj
      ? useLang === "en"
        ? memberObj.shortName || String(memberObj.name).split(" ")[0]
        : memberObj.odia || memberObj.shortName || memberObj.name
      : String(visit.memberName || hh.headName || hh.hhId || "Patient").split(" ")[0];

    let ageStatus = "";
    if (memberObj && memberObj.pregnantMonths) {
      ageStatus =
        useLang === "en"
          ? `${memberObj.pregnantMonths}m pregnant`
          : `${toOdiaDigits(memberObj.pregnantMonths)} ମାସ ଗର୍ଭବତୀ`;
    } else if (memberObj && memberObj.ageLabel) {
      ageStatus =
        useLang === "en"
          ? memberObj.ageLabel
          : toOdiaDigits(memberObj.ageLabel);
    }

    // Single critical metric alert string
    let alertText = "";
    if (typeof visit.hbGdl === "number" && visit.hbGdl < 7) {
      alertText =
        useLang === "en"
          ? `Severe anemia — Hb ${visit.hbGdl} g/dL`
          : `ଗୁରୁତର ରକ୍ତହୀନତା — Hb ${formatCardNumber(visit.hbGdl, true, "or")} g/dL`;
    } else if (typeof visit.muacCm === "number" && visit.muacCm < 11.5) {
      alertText =
        useLang === "en"
          ? `Severe wasting (SAM) — MUAC ${visit.muacCm} cm`
          : `ଅତି କମ୍ ବାହୁର ମାପ (SAM) — MUAC ${formatCardNumber(visit.muacCm, true, "or")} cm`;
    } else if (visit.bpReading) {
      alertText =
        useLang === "en"
          ? `High blood pressure — BP ${visit.bpReading} mmHg`
          : `ଉଚ୍ଚ ରକ୍ତଚାପ — BP ${toOdiaDigits(visit.bpReading)} mmHg`;
    } else if (typeof visit.weightKg === "number" && visit.flagLabel) {
      alertText =
        useLang === "en"
          ? `${visit.flagLabel} — Weight ${visit.weightKg} kg`
          : `${visit.odiaAlertTitle || visit.flagLabel} (${formatCardNumber(visit.weightKg, true, "or")} kg)`;
    } else {
      alertText =
        useLang === "en"
          ? visit.enAlertTitle || visit.flagLabel || "Urgent Red clinical flag"
          : visit.odiaAlertTitle || visit.flagLabel || "ଜରୁରୀ ଲାଲ୍ ସତର୍କତା";
    }

    const hhIdStr = visit.hhId || hh.hhId || "Ward-4";
    const personPart = ageStatus ? `${firstName} (${ageStatus})` : firstName;

    const slipLines =
      useLang === "en"
        ? [
            "KathaBarta Referral Alert",
            `Date: ${dateStr} · Ward 4, ${sahiStr}`,
            `HH-ID: ${hhIdStr} · ${personPart}`,
            `Alert: ${alertText}`,
            "Action: Urgent ANM / PHC referral needed",
            "From: Sunita Mohanty (ASHA)"
          ]
        : [
            "କଥାବାର୍ତ୍ତା ରେଫରାଲ୍ ସୂଚନା",
            `ତାରିଖ: ${toOdiaDigits(dateStr)} · ୱାର୍ଡ ୪, ${sahiStr}`,
            `ଘର ID: ${hhIdStr} · ${personPart}`,
            `ସତର୍କତା: ${alertText}`,
            "ପଦକ୍ଷେପ: ତୁରନ୍ତ ANM / PHC ରେଫର୍ କରନ୍ତୁ",
            "ପ୍ରେରକ: ସୁନୀତା ମହାନ୍ତି (ASHA)"
          ];

    // Mandatory DPDP PII strip line-by-line (preserves newlines & Odia digits while redacting any 10-12 digit phone/Aadhaar)
    return slipLines
      .map((line) => {
        const res = scrubSensitiveIds(line);
        return res.sensitiveIdRemoved ? res.text : line;
      })
      .join("\n");
  }

  function getRedVisitForHousehold(hhId) {
    return (
      state.visits
        .filter((v) => v.hhId === hhId && v.flagSeverity === "red")
        .sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a))[0] ||
      null
    );
  }

  function openAnmHandoverSheet(visitId) {
    const visit = state.visits.find((v) => v.id === visitId);
    if (!visit) return;
    const hh = state.households.find((h) => h.hhId === visit.hhId) || {};
    const slipText = buildAnmReferralSlip(visit, hh, state.lang);

    state.activeAnmTarget = {
      visitId: visit.id,
      hhId: visit.hhId,
      slipText
    };

    const previewEl = el("anm-slip-preview");
    if (previewEl) {
      previewEl.textContent = slipText;
      previewEl.setAttribute("lang", state.lang === "en" ? "en" : "or");
    }

    // Channel 1: Native OS Share Sheet (shown ONLY when navigator.share is available)
    const shareBtn = el("anm-share-btn");
    if (shareBtn) {
      shareBtn.classList.toggle("hidden", typeof navigator.share !== "function");
    }

    // Channel 2: RFC 5724 iOS (&) vs Android (?) SMS deep link
    const smsLink = el("anm-sms-link");
    if (smsLink) {
      const isIOS =
        /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
      const smsHref = `sms:${isIOS ? "&" : "?"}body=${encodeURIComponent(slipText)}`;
      smsLink.setAttribute("href", smsHref);
    }

    // Reset Channel 3 Copy button label
    const copyLbl = el("anm-copy-label");
    if (copyLbl) {
      copyLbl.textContent = state.lang === "en" ? "Copy Slip" : "କପି କରନ୍ତୁ";
    }

    const sheet = el("anm-sheet");
    if (!sheet) return;
    if (state.anmCloseTimerId) {
      clearTimeout(state.anmCloseTimerId);
      state.anmCloseTimerId = null;
    }
    sheet.classList.remove("hidden");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        sheet.classList.add("is-open");
      });
    });
  }

  function closeAnmHandoverSheet() {
    const sheet = el("anm-sheet");
    if (!sheet || sheet.classList.contains("hidden")) return;
    sheet.classList.remove("is-open");
    if (state.anmCloseTimerId) clearTimeout(state.anmCloseTimerId);
    state.anmCloseTimerId = setTimeout(() => {
      sheet.classList.add("hidden");
      state.anmCloseTimerId = null;
      state.activeAnmTarget = null;
    }, 260);
  }

  async function markVisitAnmNotified(visitId) {
    const visit = state.visits.find((v) => v.id === visitId);
    if (!visit) return;
    visit.anmNotifiedAt = Date.now();
    await dbPut("visits", visit);
    await refreshDataFromDB();

    if (state.role === "supervisor") {
      renderSupervisorDashboard();
    } else if (state.activeTab === "record") {
      renderPriorityVisits();
    } else if (state.activeTab === "ward" && state.selectedHhId) {
      renderHouseholdCard();
    } else if (state.activeTab === "export") {
      renderGuidedPortalHelper();
    }
  }

  function renderAnmActionControlHtml(visit, lang) {
    const isEn = lang === "en";
    if (!visit) return "";
    if (visit.anmNotifiedAt) {
      return `
        <span class="anm-notified-pill" lang="${isEn ? "en" : "or"}">
          ${iconSvg("tick")}
          <span>${isEn ? "ANM Notified ✓" : "ANMଙ୍କୁ ଖବର ଦିଆଗଲା ✓"}</span>
        </span>
      `;
    }
    return `
      <button
        type="button"
        class="btn-anm-outline"
        data-notify-anm="${escapeHtml(visit.id)}"
      >
        ${iconSvg("flag")}
        <span lang="${isEn ? "en" : "or"}">${isEn ? "Notify ANM" : "ANMଙ୍କୁ ଖବର ଦିଅନ୍ତୁ"}</span>
      </button>
    `;
  }

  function renderRecordTab() {
    const isEn = state.lang === "en";

    // Module B1: Active Pre-Anchored House Context Pill
    renderActiveHouseContextPill();

    // Module B2: Offline Household Anchor & Doorstep Snapshot Card
    renderOfflineAnchorCard();

    // Module A1: Pending Review Queue Tray
    renderPendingReviewTray();

    // Queue status banner (only shown when offline with queued clips and anchor card is closed)
    const queuedItems = state.pendingQueue.filter(
      (q) => q.status === "queued_offline"
    );
    const banner = el("queue-banner");
    const bannerText = el("queue-banner-text");
    const reviewBtn = el("queue-review-btn");

    if (
      (state.simOffline || !navigator.onLine) &&
      queuedItems.length > 0 &&
      !state.activeOfflineAnchorId
    ) {
      banner.classList.remove("hidden");
      bannerText.textContent = isEn
        ? `Saved offline · Will review when network returns (${queuedItems.length} queued)`
        : `ଅଫଲାଇନ୍ରେ ସେଭ୍ ହେଲା · ନେଟୱାର୍କ ଆସିଲେ ଯାଞ୍ଚ ହେବ (${toOdiaDigits(queuedItems.length)} ବାକି)`;
      reviewBtn.classList.add("hidden");
    } else {
      banner.classList.add("hidden");
    }

    // Populate household selector inside Paper Note Photo fallback
    const selectEl = el("photo-hh-select");
    if (selectEl) {
      const prevVal = selectEl.value;
      selectEl.innerHTML = state.households
        .map(
          (hh) =>
            `<option value="${escapeHtml(hh.hhId)}">${escapeHtml(tName(hh.namePair || hh.headOdia, state.lang))} (${escapeHtml(tName(hh.sahiPair || hh.sahiOdia, state.lang))} · ${escapeHtml(hh.hhId)})</option>`
        )
        .join("");
      if (prevVal) selectEl.value = prevVal;
    }

    // Disambiguation Card
    const disambigCard = el("disambig-card");
    if (state.pendingDisambig) {
      disambigCard.classList.remove("hidden");
      el("disambig-odia").textContent = isEn
        ? state.pendingDisambig.promptEn
        : state.pendingDisambig.promptOdia;
      el("disambig-en").textContent = isEn
        ? state.pendingDisambig.promptOdia
        : state.pendingDisambig.promptEn;
      el("disambig-note").textContent = state.pendingDisambig.locationNote || "";

      const optsWrap = el("disambig-options");
      optsWrap.innerHTML = state.pendingDisambig.candidates
        .map((hh) => {
          const membersLine = (hh.members || [])
            .map((m) => tName(m.namePair || (isEn ? m.name : m.odia || m.shortName), state.lang))
            .join(", ");
          const sahiPrimary = tName(hh.sahiPair || (isEn ? hh.sahi : hh.sahiOdia), state.lang);
          const headPrimary = tName(hh.namePair || (isEn ? hh.headName : hh.headOdia), state.lang);
          return `
            <button type="button" class="disambig-chip-btn" data-hh-id="${escapeHtml(hh.hhId)}">
              <span class="disambig-chip-title" lang="${isEn ? "en" : "or"}">${escapeHtml(sahiPrimary)}${isEn ? "" : ` (${escapeHtml(hh.sahi)})`}</span>
              <span class="disambig-chip-sub">${escapeHtml(hh.hhId)} · ${escapeHtml(headPrimary)} (${escapeHtml(membersLine)})</span>
            </button>
          `;
        })
        .join("");

      optsWrap.querySelectorAll(".disambig-chip-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          resolveDisambiguation(btn.getAttribute("data-hh-id"));
        });
      });
    } else {
      disambigCard.classList.add("hidden");
    }

    renderPriorityVisits();
  }

  function getPriorityHouseholds() {
    const flagged = state.households
      .filter((h) => h.priorityDue || h.recheckPinnedAt)
      .sort((a, b) => {
        const aPin = a.recheckPinnedAt || 0;
        const bPin = b.recheckPinnedAt || 0;
        if (aPin !== bPin) return bPin - aPin; // Recheck-pinned households ALWAYS sort to very top (newest first)
        return (a.priorityOrder || 99) - (b.priorityOrder || 99);
      });
    const pinnedCount = flagged.filter((h) => Boolean(h.recheckPinnedAt)).length;
    return flagged.slice(0, Math.max(3, 3 + pinnedCount));
  }

  function renderPriorityVisits() {
    const isEn = state.lang === "en";
    const listEl = el("priority-visits-list");
    const priorities = getPriorityHouseholds();
    listEl.innerHTML = priorities
      .map((hh) => {
        const isRecheck = Boolean(hh.recheckPinnedAt);
        const redVisit = getRedVisitForHousehold(hh.hhId);
        const title = isRecheck
          ? `${tName(hh.namePair || (isEn ? hh.headName : hh.headOdia), state.lang)} · ${tName(hh.sahiPair || (isEn ? hh.sahi : hh.sahiOdia), state.lang)}`
          : tName(hh.priorityPair || (isEn ? hh.headName : hh.priorityOdia || hh.headOdia), state.lang);
        const desc = isRecheck
          ? isEn
            ? `Re-measure ${hh.recheckMetric || "reading"} on next doorstep visit`
            : `ପରବର୍ତ୍ତୀ ଭେଟରେ ${hh.recheckMetric || "ମାପ"} ପୁଣି ମାପିବାକୁ ଅଛି`
          : tName(hh.prioritySubPair || (isEn ? hh.summaryNote : hh.prioritySub || hh.summaryNote), state.lang);
        const badgeHtml = isRecheck
          ? `<div class="priority-recheck-badge">
               <span class="status-tag status-amber">
                 ${iconSvg("warn")}
                 <span lang="${isEn ? "en" : "or"}">${isEn ? "Needs Re-measure" : "ପୁଣି ମାପିବାକୁ ଅଛି"}</span>
               </span>
               ${hh.recheckMetric ? `<span class="priority-metric-chip">${escapeHtml(hh.recheckMetric)}</span>` : ""}
             </div>`
          : "";
        const anmBarHtml = redVisit
          ? `<div class="priority-anm-bar">${renderAnmActionControlHtml(redVisit, state.lang)}</div>`
          : "";
        return `
          <div class="priority-item-wrap">
            <button type="button" class="priority-row-btn${isRecheck ? " is-recheck-pinned" : ""}" data-priority-hh="${escapeHtml(hh.hhId)}">
              <div class="priority-row-main">
                ${badgeHtml}
                <span class="priority-row-title" lang="${isEn ? "en" : "or"}">${escapeHtml(title)}</span>
                <span class="priority-row-desc" lang="${isEn ? "en" : "or"}">${escapeHtml(desc)}</span>
              </div>
              ${iconSvg("arrow")}
            </button>
            ${anmBarHtml}
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".priority-row-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        openHouseholdCard(btn.getAttribute("data-priority-hh"), "history");
      });
    });

    listEl.querySelectorAll("[data-notify-anm]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openAnmHandoverSheet(btn.getAttribute("data-notify-anm"));
      });
    });
  }

  function speakPriorityMorningBrief() {
    const isEn = state.lang === "en";
    const priorities = getPriorityHouseholds();
    if (isEn) {
      const lines = priorities.map((hh, idx) => {
        const label = hh.recheckPinnedAt
          ? `${tName(hh.namePair || hh.headName, "en")}, needs re-measure for ${hh.recheckMetric || "reading"}`
          : tName(hh.priorityPair || hh.headName, "en");
        return `${idx + 1}. ${label}`;
      });
      speakText(
        `Sunita didi, today's priority visits: ${lines.join(". ")}.`,
        "en-IN",
        "priority-voice-note"
      );
      return;
    }
    const lines = priorities.map((hh, idx) => {
      const label = hh.recheckPinnedAt
        ? `${hh.headOdia}, ${hh.recheckMetric || "ମାପ"} ପୁଣି ମାପିବାକୁ ଅଛି`
        : hh.priorityOdia || hh.headOdia;
      return `${toOdiaDigits(idx + 1)}. ${label}`;
    });
    const brief = `ସୁନୀତା ଦିଦି, ଆଜିର ଜରୁରୀ ଭେଟ: ${lines.join("। ")}।`;
    speakText(brief, "or-IN", "priority-voice-note");
  }

  function openFallbackCard(mode, reasonKey) {
    state.fallbackReasonKey = FALLBACK_REASON_COPY[reasonKey]
      ? reasonKey
      : "manual";
    el("fallback-card").classList.remove("hidden");
    renderFallbackCardCopy();
    switchFallbackMode(mode || "text");
  }

  function switchFallbackMode(mode) {
    const isPhoto = mode === "photo";
    el("fallback-tab-text").classList.toggle("active", !isPhoto);
    el("fallback-tab-text").setAttribute("aria-selected", String(!isPhoto));
    el("fallback-tab-photo").classList.toggle("active", isPhoto);
    el("fallback-tab-photo").setAttribute("aria-selected", String(isPhoto));
    el("type-panel").classList.toggle("hidden", isPhoto);
    el("photo-panel").classList.toggle("hidden", !isPhoto);
    if (!isPhoto) {
      setTimeout(() => el("type-input").focus(), 40);
    }
  }

  // =========================================================================
  // 24-SPOKE KONARK CHAKRA COUNTDOWN + 24 KBPS OPUS LIVE RECORDER
  // =========================================================================

  function updateKonarkChakra(secondsLeft, isRecording) {
    const wrap = el("konark-wheel-wrap");
    const countdown = el("record-countdown");
    const spokes = document.querySelectorAll("#konark-spokes .konark-spoke");
    const clamped = Math.max(0, Math.min(MAX_RECORD_SECONDS, secondsLeft));
    const isWarn = isRecording && clamped <= 5;

    if (wrap) {
      wrap.classList.toggle("is-recording", Boolean(isRecording));
      wrap.classList.toggle("is-warn", Boolean(isWarn));
    }

    const elapsed = MAX_RECORD_SECONDS - clamped;
    spokes.forEach((spoke, idx) => {
      const lit = Boolean(isRecording) && idx >= elapsed;
      spoke.classList.toggle("spoke-active", lit && !isWarn);
      spoke.classList.toggle("spoke-warn", lit && isWarn);
    });

    if (countdown) {
      if (isRecording) {
        countdown.classList.remove("hidden");
        countdown.classList.toggle("is-warn", isWarn);
        countdown.textContent =
          state.lang === "en"
            ? `${clamped}s`
            : `${toOdiaDigits(clamped)} ସେ.`;
      } else {
        countdown.classList.add("hidden");
        countdown.classList.remove("is-warn");
        countdown.textContent = "";
      }
    }
  }

  function startKonarkCountdown(autoStopOnZero) {
    stopKonarkCountdown();
    state.recordSecondsLeft = MAX_RECORD_SECONDS;
    updateKonarkChakra(state.recordSecondsLeft, true);

    state.recordTimerId = setInterval(() => {
      if (!state.isRecording) {
        stopKonarkCountdown();
        return;
      }
      state.recordSecondsLeft = Math.max(0, state.recordSecondsLeft - 1);
      updateKonarkChakra(state.recordSecondsLeft, true);

      if (state.recordSecondsLeft <= 0) {
        stopKonarkCountdown();
        if (autoStopOnZero) {
          stopLiveRecording();
        }
      }
    }, 1000);
  }

  function stopKonarkCountdown() {
    if (state.recordTimerId) {
      clearInterval(state.recordTimerId);
      state.recordTimerId = null;
    }
    state.recordSecondsLeft = MAX_RECORD_SECONDS;
    updateKonarkChakra(MAX_RECORD_SECONDS, false);
  }

  function setRecordingUI(active, textVal) {
    const isEn = state.lang === "en";
    const recBtn = el("record-btn");
    const wave = el("waveform");
    recBtn.classList.toggle("is-recording", active);
    recBtn.setAttribute("aria-pressed", String(active));
    el("record-icon-mic").classList.toggle("hidden", active);
    el("record-icon-stop").classList.toggle("hidden", !active);
    el("record-btn-odia").textContent = active
      ? isEn
        ? "Listening…"
        : "ଶୁଣୁଛି…"
      : isEn
      ? "Tap to speak"
      : "କଥା କୁହନ୍ତୁ";
    el("record-btn-en").textContent = active
      ? "Tap again to stop"
      : isEn
      ? "Max 24 seconds"
      : "Tap to speak";
    wave.setAttribute("data-active", String(active));

    if (active) {
      if (textVal && typeof textVal === "object") {
        setHeardBoxState("listening", textVal);
      } else if (typeof textVal === "string" && textVal.trim()) {
        setHeardBoxState("transcript", { raw: textVal });
      } else {
        setHeardBoxState("listening");
      }
    } else if (textVal !== undefined) {
      if (textVal && typeof textVal === "object") {
        setHeardBoxState(textVal.mode || "idle", textVal);
      } else if (typeof textVal === "string" && textVal.trim()) {
        setHeardBoxState("transcript", { raw: textVal });
      } else {
        setHeardBoxState("idle");
      }
    }
  }

  async function handleMainRecordToggle() {
    if (state.isRecording) {
      await stopLiveRecording();
      return;
    }
    await startLiveRecording();
  }

  async function startLiveRecording() {
    const isEn = state.lang === "en";
    const isOfflineNow = state.simOffline || !navigator.onLine;
    const SpeechRec =
      window.SpeechRecognition || window.webkitSpeechRecognition || null;

    // If online, no WORKER_URL, and browser doesn't support SpeechRecognition,
    // open Dual Fallback card cleanly with structured reason key.
    if (!isOfflineNow && !CONFIG.WORKER_URL && !SpeechRec) {
      openFallbackCard("text", "unsupported");
      return;
    }

    // Request microphone and start 24 kbps Opus MediaRecorder FIRST (works 100% offline)
    let stream = null;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        openFallbackCard("text", "unsupported");
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (deniedErr) {
      const errName = deniedErr && deniedErr.name ? String(deniedErr.name) : "";
      const key =
        errName === "NotAllowedError" ||
        errName === "PermissionDeniedError" ||
        errName === "SecurityError"
          ? "mic_denied"
          : "audio_error";
      openFallbackCard("text", key);
      return;
    }

    state.pendingDisambig = null;
    state.isRecording = true;
    state.activeMediaStream = stream;
    state.activeMediaChunks = [];
    state.liveRecognizedText = "";
    state.activeAudioMimeType = "";
    el("fallback-card").classList.add("hidden");

    playCue("start");
    await acquireWakeLock();
    setRecordingUI(true);
    startKonarkCountdown(true);

    try {
      if (typeof MediaRecorder !== "undefined") {
        const chosenMime = pickSupportedAudioMimeType(MediaRecorder);
        state.activeAudioMimeType = chosenMime;
        const recorderOpts = { audioBitsPerSecond: 24000 };
        if (chosenMime) recorderOpts.mimeType = chosenMime;

        let mr = null;
        try {
          mr = new MediaRecorder(stream, recorderOpts);
        } catch (_optsErr) {
          mr = chosenMime
            ? new MediaRecorder(stream, { mimeType: chosenMime })
            : new MediaRecorder(stream);
        }
        state.activeAudioMimeType = mr.mimeType || chosenMime || "audio/webm";
        mr.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            state.activeMediaChunks.push(ev.data);
          }
        };
        mr.start(1000);
        state.activeMediaRecorder = mr;
      }
    } catch (_mrErr) {
      state.activeMediaRecorder = null;
    }

    // If Offline: skip network-dependent SpeechRecognition, keep MediaRecorder
    if (isOfflineNow) {
      setHeardBoxState("listening", {
        textOr: "ଅଫଲାଇନ୍ ରେକର୍ଡିଂ ଚାଲିଛି… ସରିଲେ ବଟନ୍ ଦବାନ୍ତୁ।",
        textEn: "Recording offline… tap again when finished."
      });
      return;
    }

    // Online + empty WORKER_URL: run browser SpeechRecognition with or-IN -> en-IN fallback
    if (!CONFIG.WORKER_URL && SpeechRec) {
      startIsolatedSpeechRecognition(
        SpeechRec,
        state.lang === "en" ? "en-IN" : "or-IN",
        false
      );
    }
  }

  function startIsolatedSpeechRecognition(SpeechRec, lang, isFallbackAttempt) {
    try {
      const rec = new SpeechRec();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = true;

      rec.onresult = (event) => {
        let combined = "";
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + " ";
        }
        state.liveRecognizedText = combined.trim();
        if (state.liveRecognizedText) {
          setHeardBoxState("transcript", { raw: state.liveRecognizedText });
        }
      };

      rec.onerror = (event) => {
        const errCode = event && event.error;
        if (
          !isFallbackAttempt &&
          (errCode === "language-not-supported" || errCode === "service-not-allowed")
        ) {
          try {
            rec.stop();
          } catch (_e) {}
          if (state.isRecording) {
            startIsolatedSpeechRecognition(SpeechRec, "en-IN", true);
          }
          return;
        }
        // Isolated error handling: never crash MediaRecorder
      };

      rec.start();
      state.activeRecognition = rec;
    } catch (_e) {
      state.activeRecognition = null;
    }
  }

  async function stopLiveRecording() {
    if (!state.isRecording) return;
    const isEn = state.lang === "en";
    state.isRecording = false;
    stopKonarkCountdown();

    if (state.activeRecognition) {
      try {
        state.activeRecognition.stop();
      } catch (_e) {}
      state.activeRecognition = null;
    }

    let recordedBlob = null;
    if (state.activeMediaRecorder && state.activeMediaRecorder.state !== "inactive") {
      recordedBlob = await new Promise((resolve) => {
        const mr = state.activeMediaRecorder;
        const mime = mr.mimeType || state.activeAudioMimeType || "audio/webm";
        mr.onstop = () => {
          const b = new Blob(state.activeMediaChunks, { type: mime });
          resolve(b);
        };
        try {
          mr.stop();
        } catch (_e) {
          resolve(new Blob(state.activeMediaChunks, { type: mime }));
        }
      });
    }
    state.activeMediaRecorder = null;

    if (state.activeMediaStream) {
      state.activeMediaStream.getTracks().forEach((t) => t.stop());
      state.activeMediaStream = null;
    }

    const capturedDurationSec = Math.max(
      1,
      MAX_RECORD_SECONDS - state.recordSecondsLeft
    );
    playCue("stop");
    await releaseWakeLock();
    setRecordingUI(false);

    const hasRealAudio = Boolean(recordedBlob && recordedBlob.size > 0);
    const finalBlob = hasRealAudio
      ? recordedBlob
      : createDemoAudioBlob(state.liveRecognizedText || "");
    const detectedMime =
      finalBlob.type || state.activeAudioMimeType || "audio/webm;codecs=opus";
    const isOfflineNow = state.simOffline || !navigator.onLine;
    const locHint = state.simMidway
      ? getSimulatedLocationHint(true)
      : await getLocationHint();

    const transcript = state.liveRecognizedText.trim();
    const pqRecord = createPendingQueueRecord({
      status: isOfflineNow ? "queued_offline" : "pending_review",
      captureType: "audio",
      mimeType: detectedMime,
      durationSec: capturedDurationSec,
      audioBlob: finalBlob,
      photoBlob: null,
      isSimulatedAudio: !hasRealAudio,
      rawTranscript: transcript
    });
    const queueId = pqRecord.id;

    await dbPut("pendingQueue", pqRecord);
    await refreshDataFromDB();
    renderHeaderAndDrawer();

    if (isOfflineNow) {
      state.activeOfflineAnchorId = queueId;
      state.offlineAnchorSearch = "";
      state.activeHouseContext = null;
      setHeardBoxState("offline_saved", {
        textOr: "ଅଫ୍‌ଲାଇନ୍ ସେଭ୍ ହେଲା · ତଳେ ଘର ବାଛନ୍ତୁ",
        textEn: "Saved offline · Tag household below"
      });
      renderRecordTab();
      const anchorEl = el("offline-anchor-card");
      if (anchorEl && anchorEl.scrollIntoView) {
        anchorEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }

    if (CONFIG.WORKER_URL) {
      setHeardBoxState("listening", {
        textOr: "ଅପେକ୍ଷା କରନ୍ତୁ…",
        textEn: "Please wait…"
      });
      try {
        const res = await extractFromCapture(finalBlob, "audio", {
          lang: state.lang === "en" ? "en-IN" : "or-IN",
          locationHint: locHint
        });
        if (res && res.transcript) {
          await processTranscriptToReview(res.transcript, queueId, locHint);
          return;
        }
      } catch (_e) {}
    }

    if (!transcript) {
      openFallbackCard("text", "no_speech");
      return;
    }

    await processTranscriptToReview(transcript, queueId, locHint);
  }

  // =========================================================================
  // SCRIPTED DEMO SAMPLES (LAUNCHED FROM SLIDE-UP DEMO DRAWER)
  // =========================================================================

  async function runDemoSample(sampleKey) {
    if (state.isRecording) return;

    // Close demo drawer cleanly and ensure ASHA Record tab is visible
    closeDemoDrawer();
    if (state.role !== "asha") {
      switchRole("asha");
    }
    if (state.activeTab !== "record") {
      switchTab("record");
    }
    el("fallback-card").classList.add("hidden");

    // Omit Sahi on V1 when Midway GPS toggle is ON
    const resolvedKey =
      sampleKey === "v1" && state.simMidway ? "v1Midway" : sampleKey;
    const sample = DEMO_SAMPLES[resolvedKey] || DEMO_SAMPLES.v1;

    state.pendingDisambig = null;
    state.isRecording = true;
    state.recordingSampleKey = resolvedKey;
    const audioBlob = createDemoAudioBlob(sample.text);
    state.recordingBlob = audioBlob;

    playCue("start");
    await acquireWakeLock();
    setRecordingUI(true, "");
    startKonarkCountdown(false);

    const locationHint = getSimulatedLocationHint(state.simMidway);
    const isOfflineNow = state.simOffline || !navigator.onLine;
    const estDurationSec = Math.max(
      3,
      Math.min(
        MAX_RECORD_SECONDS,
        Math.round(sample.text.split(/\s+/).length * 0.45)
      )
    );
    const pqRecord = createPendingQueueRecord({
      status: isOfflineNow ? "queued_offline" : "pending_review",
      captureType: "audio",
      mimeType: audioBlob.type || "audio/wav",
      durationSec: estDurationSec,
      audioBlob,
      photoBlob: null,
      isSimulatedAudio: true,
      rawTranscript: sample.text
    });
    const queueId = pqRecord.id;

    await dbPut("pendingQueue", pqRecord);
    await refreshDataFromDB();
    renderHeaderAndDrawer();

    let transcript = "";
    try {
      if (isOfflineNow) {
        setHeardBoxState("offline_saved", {
          textOr: "ଅଫ୍‌ଲାଇନ୍ ସେଭ୍ ହେଲା · ତଳେ ଘର ବାଛନ୍ତୁ",
          textEn: "Saved offline · Tag household below"
        });
        await new Promise((r) => setTimeout(r, 550));
      } else {
        const result = await extractFromCapture(audioBlob, "audio", {
          lang: sample.lang,
          locationHint,
          wardHouseholds: state.households,
          onWordChunk: (partial) => {
            setHeardBoxState("transcript", { raw: partial });
          }
        });
        transcript = result.transcript || "";
        if (sample.transcriptOr && sample.transcriptEn) {
          setHeardBoxState("transcript", {
            raw: transcript,
            textOr: sample.transcriptOr,
            textEn: sample.transcriptEn
          });
        }
      }
    } finally {
      state.isRecording = false;
      state.recordingBlob = null;
      state.recordingSampleKey = null;
      stopKonarkCountdown();
      playCue("stop");
      await releaseWakeLock();
      setRecordingUI(false);
    }

    if (isOfflineNow) {
      state.activeOfflineAnchorId = queueId;
      state.offlineAnchorSearch = "";
      state.activeHouseContext = null;
      renderHeaderAndDrawer();
      renderRecordTab();
      const anchorEl = el("offline-anchor-card");
      if (anchorEl && anchorEl.scrollIntoView) {
        anchorEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }

    await processTranscriptToReview(transcript, queueId, locationHint);
  }

  async function processTranscriptToReview(
    rawTranscript,
    queueId,
    locationHint,
    anchoredOverride,
    fromOfflineQueue
  ) {
    // Module B1: Bypass household disambiguation when pre-anchored from "Same House, Next Member"
    const activeCtx = anchoredOverride || state.activeHouseContext;
    if (activeCtx && activeCtx.householdId) {
      const anchoredHh = state.households.find(
        (h) => h.hhId === activeCtx.householdId
      );
      const anchoredMemberId = activeCtx.memberId || null;
      state.activeHouseContext = null;
      renderActiveHouseContextPill();
      if (anchoredHh) {
        openDraftForHousehold(
          anchoredHh,
          rawTranscript,
          queueId,
          `${anchoredHh.headOdia} · ${anchoredHh.sahiOdia} (${anchoredHh.hhId})`,
          null,
          anchoredMemberId,
          Boolean(fromOfflineQueue)
        );
        return;
      }
    }

    const candidates = selectCandidateHouseholds(state.households, {
      text: rawTranscript,
      locationHint
    });
    const match = matchHousehold(rawTranscript, candidates, locationHint);

    if (match.status === "ambiguous") {
      state.pendingDisambig = {
        rawTranscript,
        queueId,
        fromOfflineQueue: Boolean(fromOfflineQueue),
        candidates: match.candidates,
        promptOdia: match.promptOdia,
        promptEn: match.promptEn,
        locationNote: match.locationNote
      };
      renderRecordTab();
      speakText(match.promptOdia, "or-IN");
      el("disambig-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }

    if (match.status === "unmatched") {
      state.pendingDisambig = {
        rawTranscript,
        queueId,
        fromOfflineQueue: Boolean(fromOfflineQueue),
        candidates: state.households.slice(0, 4),
        promptOdia: "ଏହି ଭେଟ କେଉଁ ଘର ପାଇଁ?",
        promptEn: "Which household is this visit for?",
        locationNote: match.matchReason
      };
      renderRecordTab();
      return;
    }

    openDraftForHousehold(
      match.household,
      rawTranscript,
      queueId,
      match.matchReason,
      null,
      null,
      Boolean(fromOfflineQueue)
    );
  }

  function resolveDisambiguation(hhId) {
    if (!state.pendingDisambig) return;
    const hh = state.households.find((h) => h.hhId === hhId);
    if (!hh) return;
    const { rawTranscript, queueId, fromOfflineQueue } = state.pendingDisambig;
    state.pendingDisambig = null;
    renderRecordTab();
    openDraftForHousehold(
      hh,
      rawTranscript,
      queueId,
      `${hh.headOdia} · ${hh.sahiOdia} (${hh.hhId})`,
      null,
      null,
      Boolean(fromOfflineQueue)
    );
  }

  function openDraftForHousehold(
    hh,
    rawTranscript,
    queueId,
    matchReason,
    photoInfo,
    anchoredMemberId,
    fromOfflineQueue
  ) {
    // Always revoke any previous draft audio/photo URLs unless photoInfo is reusing the freshly created URL
    const keepPhotoUrl =
      photoInfo &&
      photoInfo.dataUrl &&
      activeDraftAudio.photoUrl === photoInfo.dataUrl
        ? activeDraftAudio.photoUrl
        : null;
    if (keepPhotoUrl) activeDraftAudio.photoUrl = null;
    cleanupDraftAudio();
    if (keepPhotoUrl) activeDraftAudio.photoUrl = keepPhotoUrl;

    const parsed = parseVisitForHousehold(
      rawTranscript,
      hh,
      state.visits,
      anchoredMemberId || null
    );

    // If coming from Paper Note Photo fallback with no spoken text, pre-populate
    // editable weight/MUAC rows for the household's child so worker can confirm via keypad
    if (photoInfo && parsed.changes.length === 0) {
      const child = resolveTargetChild(hh, "", "");
      if (child && typeof child.weightKg === "number") {
        const priorW = getPriorMetricFromHistory(hh, child, "weight", state.visits);
        const evalW = evaluateMetricFlags("weight", child.weightKg, child, {
          priorValue: priorW
        });
        parsed.changes.push({
          id: "weight",
          fieldType: "weight",
          memberId: child.id,
          memberName: child.name,
          memberOdia: child.odia || child.name,
          labelOdia: `${child.odia || child.name}ର ଓଜନ`,
          labelEn: `${child.name} weight`,
          unit: "kg",
          beforeValue: priorW !== null ? priorW : child.weightKg,
          value: child.weightKg,
          editable: true,
          severity: evalW.severity,
          implausible: Boolean(evalW.implausible),
          reasonOdia: evalW.reasonOdia || "",
          reasonEn: evalW.reasonEn || "",
          delta: typeof evalW.delta === "number" ? evalW.delta : null,
          statusWord: evalW.statusWord,
          statusWordEn: evalW.statusWordEn || evalW.statusWord,
          odiaLine: evalW.odiaLine,
          enLine: evalW.enLine || evalW.odiaLine,
          flagSummary: evalW.flagSummary,
          spokenPhrase:
            state.lang === "en"
              ? "Confirm numbers from paper note (tap to edit)"
              : "ଖାତା ଫଟୋରୁ ସଂଖ୍ୟା ଯାଞ୍ଚ (ଟ୍ୟାପ୍ କରି ବଦଳାନ୍ତୁ)"
        });
      }
      if (child && typeof child.muacCm === "number") {
        const priorM = getPriorMetricFromHistory(hh, child, "muac", state.visits);
        const evalM = evaluateMetricFlags("muac", child.muacCm, child, {
          priorValue: priorM
        });
        parsed.changes.push({
          id: "muac",
          fieldType: "muac",
          memberId: child.id,
          memberName: child.name,
          memberOdia: child.odia || child.name,
          labelOdia: `${child.odia || child.name}ର ବାହୁର ମାପ (MUAC)`,
          labelEn: `${child.name} MUAC`,
          unit: "cm",
          beforeValue: priorM !== null ? priorM : child.muacCm,
          value: child.muacCm,
          editable: true,
          severity: evalM.severity,
          implausible: Boolean(evalM.implausible),
          reasonOdia: evalM.reasonOdia || "",
          reasonEn: evalM.reasonEn || "",
          delta: typeof evalM.delta === "number" ? evalM.delta : null,
          statusWord: evalM.statusWord,
          statusWordEn: evalM.statusWordEn || evalM.statusWord,
          odiaLine: evalM.odiaLine,
          enLine: evalM.enLine || evalM.odiaLine,
          flagSummary: evalM.flagSummary,
          spokenPhrase:
            state.lang === "en"
              ? "Confirm numbers from paper note (tap to edit)"
              : "ଖାତା ଫଟୋରୁ ସଂଖ୍ୟା ଯାଞ୍ଚ (ଟ୍ୟାପ୍ କରି ବଦଳାନ୍ତୁ)"
        });
      }
      parsed.odiaCaption = buildCaption(hh, parsed.changes, "or");
      parsed.enCaption = buildCaption(hh, parsed.changes, "en");
    }

    resetDiscardConfirm();
    stopIdleCueRotation();
    state.activeDraft = {
      hhId: hh.hhId,
      queueId: queueId || null,
      photoQueueId: photoInfo ? photoInfo.queueId : null,
      photoDataUrl: photoInfo ? photoInfo.dataUrl : null,
      anchoredMemberId: anchoredMemberId || null,
      fromOfflineQueue: Boolean(fromOfflineQueue),
      matchReason,
      parsed,
      rawTranscript
    };
    state.lastUndoRecord = null;
    openHouseholdCard(hh.hhId, "confirm");
    const spokenSummary = buildSpokenVerificationSummary(
      hh,
      parsed.changes,
      state.lang
    );
    speakText(
      spokenSummary,
      state.lang === "en" ? "en-IN" : "or-IN",
      "confirm-voice-note"
    );
  }

  async function handleOfflineToggleChange(isOffline) {
    state.simOffline = isOffline;
    saveFlag(LS_KEYS.simOffline, isOffline);

    if (!isOffline) {
      await processQueuedOfflineToPendingReview();
    }

    renderHeaderAndDrawer();
    renderRecordTab();
  }

  async function reviewNextQueuedVisit() {
    const readyItem = state.pendingQueue.find(
      (q) => q.status === "pending_review"
    );
    if (!readyItem) return;
    await openPendingReviewItem(readyItem.id);
  }

  // =========================================================================
  // TAB 2: WARD LIST, HOUSEHOLD CARD & ODIA-FIRST VERIFICATION
  // =========================================================================

  function renderWardTab() {
    const showCard = Boolean(state.selectedHhId);
    el("ward-list-view").classList.toggle("hidden", showCard);
    el("household-card-view").classList.toggle("hidden", !showCard);

    if (!showCard) renderHouseholdList();
    else renderHouseholdCard();
  }

  function renderHouseholdList() {
    const isEn = state.lang === "en";
    const q = fromOdiaDigits(state.searchQuery).trim().toLowerCase();
    const sahi = state.sahiFilter;
    const listEl = el("household-list");

    const filtered = state.households.filter((hh) => {
      if (sahi !== "all" && hh.sahi !== sahi) return false;
      if (!q) return true;
      const hay = [
        hh.hhId,
        hh.headName,
        hh.headOdia,
        hh.sahi,
        hh.sahiOdia,
        hh.summaryNote,
        ...(hh.members || []).map((m) => `${m.name} ${m.odia || ""}`)
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="no-changes-row" style="padding:16px">${isEn ? "No matching households found." : "କୌଣସି ଘର ମିଳିଲା ନାହିଁ।"}</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((hh) => {
        const hhVisits = state.visits.filter((v) => v.hhId === hh.hhId);
        const latest = hhVisits[0];
        const dateStr = latest
          ? formatDateDisplay(latest)
          : isEn
          ? "No visits yet"
          : "ଭେଟ ହୋଇନାହିଁ";
        const primaryHead = tName(hh.namePair || (isEn ? hh.headName : hh.headOdia), state.lang);
        const secondarySahi = tName(hh.sahiPair || (isEn ? hh.sahi : hh.sahiOdia), state.lang);
        const subMeta = isEn ? secondarySahi : `${hh.headName} · ${secondarySahi}`;
        const recheckTag = hh.recheckPinnedAt
          ? `<span class="status-tag status-amber" style="margin-top:4px">${iconSvg("warn")}<span>${isEn ? `Needs Re-measure (${escapeHtml(hh.recheckMetric || "check")})` : `ପୁଣି ମାପିବାକୁ ଅଛି (${escapeHtml(hh.recheckMetric || "ଯାଞ୍ଚ")})`}</span></span>`
          : "";
        return `
          <button type="button" class="register-row-btn" data-hh-id="${escapeHtml(hh.hhId)}">
            <div class="register-row-top">
              <span class="hh-row-odia" lang="${isEn ? "en" : "or"}">${escapeHtml(primaryHead)}</span>
              <span class="hh-id-code">${escapeHtml(hh.hhId)}</span>
            </div>
            <div class="hh-row-sub">
              <span>${escapeHtml(subMeta)}</span>
              <span>${escapeHtml(dateStr)}</span>
            </div>
            <span class="hh-row-note">${escapeHtml(hh.summaryNote)}</span>
            ${recheckTag}
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll(".register-row-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        openHouseholdCard(btn.getAttribute("data-hh-id"), "history");
      });
    });
  }

  function openHouseholdCard(hhId, subtab) {
    state.selectedHhId = hhId;
    if (subtab) state.activeSubtab = subtab;
    if (state.role !== "asha") {
      switchRole("asha");
    }
    if (state.activeTab !== "ward") {
      switchTab("ward");
    } else {
      renderWardTab();
    }
    try {
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch (_e) {
      window.scrollTo(0, 0);
    }
  }

  function renderHouseholdCard() {
    const isEn = state.lang === "en";
    const hh = state.households.find((h) => h.hhId === state.selectedHhId);
    if (!hh) {
      state.selectedHhId = null;
      renderWardTab();
      return;
    }

    el("card-hh-id").textContent = hh.hhId;
    el("card-head-odia").textContent = tName(
      hh.namePair || (isEn ? hh.headName : hh.headOdia),
      state.lang
    );
    el("card-head-odia").setAttribute("lang", isEn ? "en" : "or");
    el("card-head-en").textContent = isEn ? "" : hh.headName;
    el("card-head-en").classList.toggle("hidden", isEn);
    el("card-sahi").textContent = isEn
      ? tName(hh.sahiPair || hh.sahi, "en")
      : `${hh.sahiOdia} · ${hh.sahi}`;
    el("card-members-line").textContent = (hh.members || [])
      .map((m) => {
        const nm = tName(
          m.namePair || (isEn ? m.name : m.odia || m.name),
          state.lang
        );
        const age = isEn ? m.ageLabel : localizeAgeOdia(m.ageLabel);
        return `${nm} (${age})`;
      })
      .join(" · ");

    const isConfirm = state.activeSubtab === "confirm";
    el("subtab-confirm").classList.toggle("active", isConfirm);
    el("subtab-confirm").setAttribute("aria-selected", String(isConfirm));
    el("subtab-history").classList.toggle("active", !isConfirm);
    el("subtab-history").setAttribute("aria-selected", String(!isConfirm));
    el("subpanel-confirm").classList.toggle("hidden", !isConfirm);
    el("subpanel-history").classList.toggle("hidden", isConfirm);

    const undoBanner = el("save-undo-banner");
    if (state.lastUndoRecord && state.lastUndoRecord.hhId === hh.hhId) {
      undoBanner.classList.remove("hidden");
      el("undo-btn-label").textContent = isEn
        ? `Undo (${state.lastUndoRecord.secondsLeft}s)`
        : `ଫେରାନ୍ତୁ (${toOdiaDigits(state.lastUndoRecord.secondsLeft)}s)`;
    } else {
      undoBanner.classList.add("hidden");
    }

    if (isConfirm) renderConfirmSubpanel(hh);
    else renderHistorySubpanel(hh);
  }

  function renderConfirmSubpanel(hh) {
    const isEn = state.lang === "en";
    const hasDraft = Boolean(state.activeDraft && state.activeDraft.hhId === hh.hhId);
    const savedForThisHh =
      !hasDraft &&
      state.lastSavedVisit &&
      state.lastSavedVisit.hhId === hh.hhId
        ? state.lastSavedVisit
        : null;

    // Module A2: Post-save Red Referral Card
    const refCard = el("post-save-referral-card");
    if (refCard) {
      const savedVisitObj = savedForThisHh
        ? state.visits.find((v) => v.id === savedForThisHh.visitId)
        : null;
      if (savedVisitObj && savedVisitObj.flagSeverity === "red") {
        refCard.classList.remove("hidden");
        const refText = el("post-save-referral-text");
        if (refText) {
          refText.setAttribute("lang", isEn ? "en" : "or");
          refText.textContent = isEn
            ? savedVisitObj.enAlertTitle ||
              savedVisitObj.flagLabel ||
              "Urgent referral alert saved. Notify ANM now."
            : savedVisitObj.odiaAlertTitle ||
              savedVisitObj.flagLabel ||
              "ଜରୁରୀ ରେଫରାଲ୍ ସେଭ୍ ହେଲା। ANMଙ୍କୁ ଖବର ଦିଅନ୍ତୁ।";
        }
        const actionWrap = el("post-save-referral-action");
        if (actionWrap) {
          actionWrap.innerHTML = renderAnmActionControlHtml(
            savedVisitObj,
            state.lang
          );
          actionWrap.querySelectorAll("[data-notify-anm]").forEach((btn) => {
            btn.addEventListener("click", () => {
              openAnmHandoverSheet(btn.getAttribute("data-notify-anm"));
            });
          });
        }
      } else {
        refCard.classList.add("hidden");
      }
    }

    // Module B1: Post-save "Another member in this house?" Strip
    const nextStrip = el("next-member-strip");
    if (nextStrip) {
      if (savedForThisHh && (hh.members || []).length > 1) {
        const updatedSet = new Set(savedForThisHh.updatedMemberIds || []);
        const remaining = (hh.members || []).filter((m) => !updatedSet.has(m.id));
        if (remaining.length > 0) {
          nextStrip.classList.remove("hidden");
          const pillsWrap = el("next-member-pills");
          pillsWrap.innerHTML = remaining
            .map((m) => {
              const mName = tName(
                m.namePair || (isEn ? m.shortName || m.name : m.odia || m.name),
                state.lang
              );
              const relLbl = getLocalizedRelationLabel(m, state.lang);
              return `
                <button
                  type="button"
                  class="next-member-pill-btn"
                  data-next-member-id="${escapeHtml(m.id)}"
                >
                  <span lang="${isEn ? "en" : "or"}">+ ${escapeHtml(mName)} (${escapeHtml(relLbl)})</span>
                </button>
              `;
            })
            .join("");

          pillsWrap.querySelectorAll("[data-next-member-id]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const targetMember = (hh.members || []).find(
                (m) => m.id === btn.getAttribute("data-next-member-id")
              );
              if (targetMember) setActiveHouseContext(hh, targetMember);
            });
          });
        } else {
          nextStrip.classList.add("hidden");
        }
      } else {
        nextStrip.classList.add("hidden");
      }
    }

    el("confirm-empty-state").classList.toggle(
      "hidden",
      hasDraft || Boolean(savedForThisHh)
    );
    el("confirm-draft-wrap").classList.toggle("hidden", !hasDraft);

    // Option 4A: Post-save Next Offline Task Card OR Queue Done Card
    const remainingPending = state.pendingQueue.filter(
      (q) => q.status === "pending_review"
    );
    const nextQueueCard = el("post-save-next-queue-card");
    const queueDoneCard = el("post-save-queue-done-card");
    if (nextQueueCard) {
      if (savedForThisHh && remainingPending.length > 0) {
        nextQueueCard.classList.remove("hidden");
        const nextItem = remainingPending[0];
        const nextHh = nextItem.anchoredHouseholdId
          ? state.households.find((h) => h.hhId === nextItem.anchoredHouseholdId)
          : nextItem.extractedDraft && nextItem.extractedDraft.hhId
          ? state.households.find((h) => h.hhId === nextItem.extractedDraft.hhId)
          : null;
        setText(
          "next-queue-heading",
          isEn
            ? `${remainingPending.length} more offline ${remainingPending.length === 1 ? "visit" : "visits"} to review`
            : `ଆହୁରି ${toOdiaDigits(remainingPending.length)}ଟି ଅଫ୍ଲାଇନ୍ ଭେଟ ବାକି ଅଛି`
        );
        const nextPreview = el("next-queue-preview");
        if (nextPreview) {
          nextPreview.setAttribute("lang", isEn ? "en" : "or");
          nextPreview.textContent = nextHh
            ? isEn
              ? `Next: ${tName(nextHh.namePair || nextHh.headName, "en")} · ${tName(nextHh.sahiPair || nextHh.sahi, "en")}`
              : `ପରବର୍ତ୍ତୀ: ${tName(nextHh.namePair || nextHh.headOdia, "or")} · ${tName(nextHh.sahiPair || nextHh.sahiOdia, "or")}`
            : isEn
            ? `Next: Captured at ${formatQueueCaptureTime(nextItem.createdAt, "en")}`
            : `ପରବର୍ତ୍ତୀ: ${formatQueueCaptureTime(nextItem.createdAt, "or")} ରେ ରେକର୍ଡ ହୋଇଛି`;
        }
        setText(
          "next-queue-review-label",
          isEn ? "Review Next Offline Visit →" : "ପରବର୍ତ୍ତୀ ଅଫ୍ଲାଇନ୍ ଭେଟ ଯାଞ୍ଚ କରନ୍ତୁ →"
        );
        setText(
          "next-queue-list-label",
          isEn ? "Back to Offline List" : "ଅଫ୍ଲାଇନ୍ ତାଲିକା ଦେଖନ୍ତୁ"
        );
      } else {
        nextQueueCard.classList.add("hidden");
      }
    }
    if (queueDoneCard) {
      const showDone =
        Boolean(savedForThisHh) &&
        remainingPending.length === 0 &&
        Boolean(
          state.offlineTriageSession && state.offlineTriageSession.wasFromQueue
        );
      queueDoneCard.classList.toggle("hidden", !showDone);
      if (showDone) {
        setText(
          "queue-done-text",
          isEn
            ? "All offline visits reviewed ✓"
            : "ସବୁ ଅଫ୍ଲାଇନ୍ ଭେଟ ଯାଞ୍ଚ ସରିଗଲା ✓"
        );
        setText(
          "queue-done-record-label",
          isEn ? "Back to Record Screen" : "ରେକର୍ଡ ସ୍କ୍ରିନ୍କୁ ଫେରନ୍ତୁ"
        );
      }
    }

    if (!hasDraft) {
      el("sensitive-id-notice").classList.add("hidden");
      return;
    }

    const draft = state.activeDraft;
    const parsed = draft.parsed;

    // Option 4A: Offline Queue Progress Bar inside draft card
    const queueHeader = el("offline-queue-header");
    if (queueHeader) {
      if (draft.fromOfflineQueue) {
        const total = Math.max(
          remainingPending.length,
          (state.offlineTriageSession && state.offlineTriageSession.total) ||
            remainingPending.length ||
            1
        );
        const curIdx = Math.min(
          total,
          Math.max(
            1,
            (state.offlineTriageSession &&
              state.offlineTriageSession.currentIndex) ||
              1
          )
        );
        queueHeader.classList.remove("hidden");
        const progEl = el("offline-queue-progress");
        if (progEl) {
          progEl.setAttribute("lang", isEn ? "en" : "or");
          progEl.textContent = isEn
            ? `Offline Review · ${curIdx} / ${total}`
            : `ଅଫ୍ଲାଇନ୍ ଯାଞ୍ଚ · ${toOdiaDigits(curIdx)} / ${toOdiaDigits(total)}`;
        }
        const backLbl = el("offline-queue-back-label");
        if (backLbl) {
          backLbl.setAttribute("lang", isEn ? "en" : "or");
          backLbl.textContent = isEn ? "← Offline List" : "← ଅଫ୍ଲାଇନ୍ ତାଲିକା";
        }
      } else {
        queueHeader.classList.add("hidden");
      }
    }

    el("sensitive-id-notice").classList.toggle(
      "hidden",
      !parsed.sensitiveIdRemoved
    );

    // Module A1: Original Recording Audio Player Strip (when pendingQueue has audio for this draft)
    const voiceStrip = el("draft-voice-strip");
    if (voiceStrip) {
      const audioRec = draft.queueId
        ? state.pendingQueue.find(
            (q) => q.id === draft.queueId && q.captureType === "audio"
          )
        : null;
      if (audioRec) {
        voiceStrip.classList.remove("hidden");
        if (activeDraftAudio.queueId !== audioRec.id) {
          activeDraftAudio.durationSec = Math.max(
            1,
            Number(audioRec.durationSec) || 6
          );
          activeDraftAudio.elapsedSec = 0;
          activeDraftAudio.isPlaying = false;
        }
        const simNote = el("draft-audio-sim-note");
        if (simNote) {
          simNote.classList.toggle("hidden", !audioRec.isSimulatedAudio);
        }
        syncDraftAudioUI();
      } else {
        voiceStrip.classList.add("hidden");
      }
    }

    // Optional attached Paper Note photo thumbnail + expandable preview
    const photoBanner = el("draft-photo-banner");
    const photoFull = el("draft-photo-full");
    if (draft.photoDataUrl) {
      photoBanner.classList.remove("hidden");
      el("draft-photo-thumb").src = draft.photoDataUrl;
      if (photoFull) {
        photoFull.src = draft.photoDataUrl;
        photoFull.classList.add("hidden");
      }
      const expBtn = el("draft-photo-expand-btn");
      const expLbl = el("draft-photo-expand-label");
      if (expBtn) expBtn.setAttribute("aria-expanded", "false");
      if (expLbl) {
        expLbl.textContent = isEn ? "View Paper Note" : "ଖାତା ଫଟୋ ଦେଖନ୍ତୁ";
      }
    } else {
      photoBanner.classList.add("hidden");
    }

    // Caption in selected UI language
    const captionEl = el("odia-caption-text");
    captionEl.textContent = isEn
      ? parsed.enCaption || buildCaption(hh, parsed.changes, "en")
      : parsed.odiaCaption || buildCaption(hh, parsed.changes, "or");
    captionEl.setAttribute("lang", isEn ? "en" : "or");
    el("match-reason-text").textContent = isEn
      ? `${tName(hh.namePair || hh.headName, "en")} · ${tName(hh.sahiPair || hh.sahi, "en")} (${hh.hhId})`
      : draft.matchReason;

    // Verbatim Spoken Transcript Provenance (script-aware for scripted Demo samples; strictly verbatim for real mic/typed)
    const verbatimBox = el("confirm-verbatim-box");
    const verbatimText = el("confirm-verbatim-text");
    const displayVerbatim =
      parsed.demoTranscriptOr && parsed.demoTranscriptEn
        ? isEn
          ? parsed.demoTranscriptEn
          : parsed.demoTranscriptOr
        : draft.rawTranscript;
    if (displayVerbatim && displayVerbatim.trim()) {
      verbatimBox.classList.remove("hidden");
      verbatimText.setAttribute("lang", isEn ? "en" : "or");
      verbatimText.textContent = displayVerbatim;
    } else {
      verbatimBox.classList.add("hidden");
      verbatimText.textContent = "";
    }

    const listEl = el("confirm-changes-list");
    if (!parsed.changes || parsed.changes.length === 0) {
      listEl.innerHTML = `<div class="no-changes-row" lang="${isEn ? "en" : "or"}">${isEn ? "No new changes detected." : "କୌଣସି ନୂଆ ପରିବର୍ତ୍ତନ ମିଳିଲା ନାହିଁ।"}</div>`;
    } else {
      listEl.innerHTML = parsed.changes
        .map((c) => {
          const rowClass =
            c.severity === "red"
              ? "row-red"
              : c.severity === "amber"
              ? "row-amber"
              : "row-green";
          const tagClass =
            c.severity === "red"
              ? "status-red"
              : c.severity === "amber"
              ? "status-amber"
              : "status-green";
          const icon =
            c.severity === "red"
              ? iconSvg("flag")
              : c.severity === "amber"
              ? iconSvg("warn")
              : iconSvg("tick");

          const statusLabel = isEn
            ? c.statusWordEn || c.statusWord
            : c.statusWord;
          const displayLine = isEn
            ? c.enLine || c.odiaLine
            : c.odiaLine;
          const editLabel = isEn
            ? c.labelEn || c.memberName || "value"
            : c.labelOdia || c.memberOdia || "ସଂଖ୍ୟା";

          let localizedUnit = c.unit || "";
          if (!isEn && localizedUnit) {
            if (/^months?$/i.test(localizedUnit)) localizedUnit = "ମାସ";
            else if (/^years?$/i.test(localizedUnit)) localizedUnit = "ବର୍ଷ";
          }
          const unitSuffix = localizedUnit ? ` ${localizedUnit}` : "";
          const formattedVal =
            typeof c.value === "number"
              ? formatCardNumber(c.value, !Number.isInteger(c.value), state.lang)
              : isEn
              ? fromOdiaDigits(c.value)
              : toOdiaDigits(c.value);

          const editButtonHtml = c.editable
            ? `<button type="button" class="confirm-value-btn" data-edit-change="${escapeHtml(c.id)}" aria-label="Edit ${escapeHtml(editLabel)}">
                ${iconSvg("edit")}
                <span lang="${isEn ? "en" : "or"}">${escapeHtml(formattedVal)}${escapeHtml(unitSuffix)}</span>
              </button>`
            : "";

          const fixBtnHtml =
            c.editable && (c.severity === "amber" || c.severity === "red")
              ? `<div class="confirm-row-edit">
                  <button type="button" class="btn-secondary btn-compact" data-edit-change="${escapeHtml(c.id)}">
                    ${iconSvg("edit")}
                    <span lang="${isEn ? "en" : "or"}">${isEn ? "Edit number" : "ସଂଖ୍ୟା ସଂଶୋଧନ କରନ୍ତୁ"}</span>
                  </button>
                </div>`
              : "";

          const rowPhrase =
            c.spokenPhraseOr && c.spokenPhraseEn
              ? isEn
                ? c.spokenPhraseEn
                : c.spokenPhraseOr
              : c.spokenPhrase;

          return `
            <div class="confirm-row ${rowClass}" data-change-id="${escapeHtml(c.id)}">
              <div class="confirm-row-top">
                <span class="status-tag ${tagClass}">${icon}<span lang="${isEn ? "en" : "or"}">${escapeHtml(statusLabel)}</span></span>
                ${editButtonHtml}
              </div>
              <p class="confirm-odia-line" lang="${isEn ? "en" : "or"}">${escapeHtml(displayLine)}</p>
              <p class="confirm-phrase" lang="${isEn ? "en" : "or"}">“${escapeHtml(rowPhrase)}”</p>
              ${fixBtnHtml}
            </div>
          `;
        })
        .join("");

      listEl.querySelectorAll("[data-edit-change]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openKeypadForChange(btn.getAttribute("data-edit-change"));
        });
      });
    }

    // Implausible-Value Save Gate & Option 3A Symmetrical Secondary Action Grid
    const implausibleChanges = (parsed.changes || []).filter((c) =>
      Boolean(c.implausible)
    );
    const hasImplausible = implausibleChanges.length > 0;

    const replyChip = el("confirm-reply-chip");
    const secondaryGrid = el("confirm-secondary-grid");
    const discardBtn = el("discard-draft-btn");
    const gateNotice = el("save-gate-notice");
    const gateText = el("save-gate-text");
    const saveAnywayWrap = el("save-anyway-wrap");
    const saveAnywayConfirm = el("save-anyway-confirm-row");

    if (replyChip) replyChip.disabled = hasImplausible;
    if (saveAnywayConfirm) saveAnywayConfirm.classList.add("hidden");

    const showDiscardTile = Boolean(draft.fromOfflineQueue);
    if (secondaryGrid) {
      secondaryGrid.classList.toggle("is-draft-mode", showDiscardTile);
    }
    if (discardBtn) {
      discardBtn.classList.toggle("hidden", !showDiscardTile);
    }

    if (hasImplausible) {
      const firstBad = implausibleChanges[0];
      const reason = isEn
        ? firstBad.reasonEn || "Value is outside normal clinical range"
        : firstBad.reasonOdia || "ମାପ ସାଧାରଣ ସୀମା ବାହାରେ ଅଛି";
      if (gateText) {
        gateText.textContent = isEn
          ? `Cannot save yet: ${reason}. Tap the number to edit or choose Next Visit.`
          : `ସେଭ୍ ବନ୍ଦ ଅଛି: ${reason}। ସଂଖ୍ୟା ଟ୍ୟାପ୍ କରି ସଂଶୋଧନ କରନ୍ତୁ କିମ୍ବା ପରବର୍ତ୍ତୀ ଭେଟ ବାଛନ୍ତୁ।`;
      }
      if (gateNotice) gateNotice.classList.remove("hidden");
      if (saveAnywayWrap) saveAnywayWrap.classList.remove("hidden");
    } else {
      if (gateNotice) gateNotice.classList.add("hidden");
      if (saveAnywayWrap) saveAnywayWrap.classList.add("hidden");
    }

    // Care Reminder
    const remBox = el("care-reminder-box");
    const reminderCopy = isEn ? hh.careReminderEn : hh.careReminderOdia;
    if (reminderCopy) {
      remBox.classList.remove("hidden");
      const remP = el("care-reminder-odia");
      remP.textContent = reminderCopy;
      remP.setAttribute("lang", isEn ? "en" : "or");
    } else {
      remBox.classList.add("hidden");
    }
  }

  function localizeAgeOdia(ageLabel) {
    if (!ageLabel) return "";
    let s = String(ageLabel).trim();
    s = s
      .replace(/(\d+)\s*y\b/gi, (_, n) => `${toOdiaDigits(n)} ବର୍ଷ`)
      .replace(/(\d+)\s*m\b/gi, (_, n) => `${toOdiaDigits(n)} ମାସ`)
      .replace(/(\d+)\s*d\b/gi, (_, n) => `${toOdiaDigits(n)} ଦିନ`)
      .replace(/(\d+)\s*w\b/gi, (_, n) => `${toOdiaDigits(n)} ସପ୍ତାହ`);
    return toOdiaDigits(s);
  }

  function localizeClinicalTextOdia(text) {
    if (!text) return "";
    let s = String(text);
    const replacements = [
      [/\bPolio\s*drop\b/gi, "ପୋଲିଓ ବୁନ୍ଦା"],
      [/\bOPV\s*booster\b/gi, "ପୋଲିଓ ବୁଷ୍ଟର୍"],
      [/\bOPV\b/gi, "ପୋଲିଓ ବୁନ୍ଦା"],
      [/\bMR-?1\b/gi, "ମିଳିମିଳା ଟିକା (MR-1)"],
      [/\bMeasles\b/gi, "ମିଳିମିଳା ଟିକା"],
      [/\bPentavalent-?(\d)\b/gi, "ପେଣ୍ଟାଭାଲେଣ୍ଟ-$1 ଟିକା"],
      [/\bDPT\b/gi, "DPT ଟିକା"],
      [/\bVitamin\s*A\b/gi, "ଭିଟାମିନ୍ A"],
      [/\bTd-?2\b/gi, "Td-2 ଟିକା"],
      [/\bTd-?1\b/gi, "Td-1 ଟିକା"],
      [/\bIFA\s*tablets?\b/gi, "ଆଇରନ୍ ବଟିକା (IFA)"],
      [/\bANC\s*checkup\b/gi, "ANC ଯାଞ୍ଚ"],
      [/\bANC\b/gi, "ANC"],
      [/\bUnderweight\s*watch\b/gi, "କମ୍ ଓଜନ ଯାଞ୍ଚ"],
      [/\bSevere\s*anaemia\b/gi, "ଗୁରୁତର ରକ୍ତହୀନତା"],
      [/\bHigh\s*BP\b/gi, "ଉଚ୍ଚ ରକ୍ତଚାପ (BP)"],
      [/\bUrgent\s*referral\b/gi, "ଜରୁରୀ ରେଫରାଲ୍"],
      [/\bSevere\s*drop\b/gi, "ଅଧିକ ଓଜନ କମିଛି"],
      [/\bLow\s*weight\b/gi, "କମ୍ ଓଜନ"],
      [/\bBreastfeeding\s*check\b/gi, "ସ୍ତନ୍ୟପାନ ଯାଞ୍ଚ"],
      [/\bExclusive\s*breastfeeding\b/gi, "କେବଳ ମାଆ କ୍ଷୀର"],
      [/\bDoorstep\s*visit\s*confirmed\b/gi, "ଘର ଭେଟ ନିଶ୍ଚିତ ହେଲା"],
      [/\bno\s*changes\b/gi, "କୌଣସି ପରିବର୍ତ୍ତନ ନାହିଁ"],
      [/\bNormal\s*growth\b/gi, "ସାଧାରଣ ବୃଦ୍ଧି"],
      [/\bNormal\b/gi, "ସାଧାରଣ"],
      [/\bCompleted\b/gi, "ସମ୍ପୂର୍ଣ୍ଣ"],
      [/\bChecked\b/gi, "ଯାଞ୍ଚ ହେଲା"],
      [/\bgiven\b/gi, "ଦିଆଗଲା"],
      [/\bdue\s*in\s*(\d+)\s*weeks?\b/gi, (_, n) => `${toOdiaDigits(n)} ସପ୍ତାହରେ ବାକି`],
      [/\bdue\s*in\s*(\d+)\s*days?\b/gi, (_, n) => `${toOdiaDigits(n)} ଦିନରେ ବାକି`],
      [/\bdue\b/gi, "ବାକି ଅଛି"],
      [/\b(\d+)\s*m\s*pregnant\b/gi, (_, n) => `${toOdiaDigits(n)} ମାସ ଗର୍ଭବତୀ`],
      [/\b(\d+)\s*months?\s*pregnant\b/gi, (_, n) => `${toOdiaDigits(n)} ମାସ ଗର୍ଭବତୀ`],
      [/\bpregnant\b/gi, "ଗର୍ଭବତୀ"],
      [/\bweight\b/gi, "ଓଜନ"],
      [/\bkg\b/gi, "କିଲୋ"],
      [/\bcm\b/gi, "ସେମି"],
      [/\bweeks?\b/gi, "ସପ୍ତାହ"],
      [/\bmonths?\b/gi, "ମାସ"],
      [/\bdays?\b/gi, "ଦିନ"],
      [/\bToday\b/gi, "ଆଜି"]
    ];
    for (const [rx, rep] of replacements) {
      s = s.replace(rx, rep);
    }
    return toOdiaDigits(s);
  }

  function localizeVisitSummaryOdia(visit, hh) {
    let s = String(visit.summary || "");
    if (hh && Array.isArray(hh.members)) {
      for (const m of hh.members) {
        const odFull = m.fullOdia || m.odia || m.name;
        const candidates = [m.fullName, m.name, m.shortName].filter(Boolean);
        for (const nm of candidates) {
          const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          s = s.replace(new RegExp(`\\b${esc}\\b`, "gi"), odFull);
        }
      }
    }
    if (hh && hh.headName && hh.headOdia) {
      const escHead = hh.headName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      s = s.replace(new RegExp(`\\b${escHead}\\b`, "gi"), hh.headOdia);
    }
    return localizeClinicalTextOdia(s);
  }

  function renderHistorySubpanel(hh) {
    const isEn = state.lang === "en";
    const membersEl = el("history-members");
    membersEl.innerHTML = (hh.members || [])
      .map((m) => {
        const stats = [];
        const fullDisplayName = isEn
          ? m.fullName || m.name
          : m.fullOdia || m.odia || m.name;
        stats.push(fullDisplayName);

        if (m.relation) {
          stats.push(isEn ? m.relation : getLocalizedRelationLabel(m, "or"));
        }
        if (m.ageLabel) {
          stats.push(isEn ? m.ageLabel : localizeAgeOdia(m.ageLabel));
        }
        if (typeof m.weightKg === "number") {
          stats.push(
            isEn
              ? `${m.weightKg} kg`
              : `ଓଜନ ${formatOdiaNumber(m.weightKg, !Number.isInteger(m.weightKg))} କିଲୋ`
          );
        }
        if (typeof m.muacCm === "number") {
          stats.push(
            isEn
              ? `MUAC ${m.muacCm} cm`
              : `MUAC ${formatOdiaNumber(m.muacCm, !Number.isInteger(m.muacCm))} ସେମି`
          );
        }
        if (typeof m.hbGdl === "number") {
          stats.push(
            isEn
              ? `Hb ${m.hbGdl} g/dL`
              : `Hb ${formatOdiaNumber(m.hbGdl, true)} g/dL`
          );
        }
        if (m.bpReading) {
          stats.push(
            isEn ? `BP ${m.bpReading}` : `BP ${toOdiaDigits(m.bpReading)}`
          );
        }
        if (m.pregnantMonths) {
          stats.push(
            isEn
              ? `${m.pregnantMonths}m pregnant`
              : `${toOdiaDigits(m.pregnantMonths)} ମାସ ଗର୍ଭବତୀ`
          );
        }
        if (m.immunisation) {
          stats.push(
            isEn ? m.immunisation : localizeClinicalTextOdia(m.immunisation)
          );
        }
        if (m.statusNote) {
          stats.push(
            isEn ? m.statusNote : localizeClinicalTextOdia(m.statusNote)
          );
        }
        if (m.ancStatus) {
          stats.push(
            isEn ? m.ancStatus : localizeClinicalTextOdia(m.ancStatus)
          );
        }

        // Preserve single first-name heading (ମମତା, ରିଙ୍କୁ, ମିଲି) in Odia mode
        const primaryM = isEn
          ? m.fullName || m.name
          : m.odia || m.shortName || m.name;
        return `
          <div class="member-chip">
            <strong lang="${isEn ? "en" : "or"}">${escapeHtml(primaryM)}</strong>
            <span lang="${isEn ? "en" : "or"}">${escapeHtml(stats.join(" · "))}</span>
          </div>
        `;
      })
      .join("");

    const visitsEl = el("history-visits");
    const hhVisits = state.visits
      .filter((v) => v.hhId === hh.hhId)
      .sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a));

    if (hhVisits.length === 0) {
      visitsEl.innerHTML = `<div class="no-changes-row" lang="${isEn ? "en" : "or"}">${isEn ? "No visits recorded yet." : "ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି ଭେଟ ରେକର୍ଡ ହୋଇନାହିଁ।"}</div>`;
      return;
    }

    visitsEl.innerHTML = hhVisits
      .map((v) => {
        const sevClass = v.flagSeverity === "red" ? "status-red" : "status-amber";
        const sevIcon = v.flagSeverity === "red" ? iconSvg("flag") : iconSvg("warn");
        const localizedFlag = v.flagLabel
          ? isEn
            ? v.flagLabel
            : localizeClinicalTextOdia(v.flagLabel)
          : "";
        const badge = localizedFlag
          ? `<span class="status-tag ${sevClass}">${sevIcon}<span lang="${isEn ? "en" : "or"}">${escapeHtml(localizedFlag)}</span></span>`
          : "";
        const displaySummary = isEn
          ? v.summary
          : localizeVisitSummaryOdia(v, hh);
        const displayNote =
          v.note && isEn
            ? v.note
            : v.note && /[\u0B00-\u0B7F]/.test(v.note)
            ? v.note
            : "";
        return `
          <article class="history-visit-row">
            <div class="history-visit-top">
              <span class="history-visit-date" lang="${isEn ? "en" : "or"}">${escapeHtml(formatDateDisplay(v, state.lang))}</span>
              ${badge}
            </div>
            <p class="history-visit-summary" lang="${isEn ? "en" : "or"}">${escapeHtml(displaySummary)}</p>
            ${displayNote ? `<p class="history-visit-note" lang="${isEn ? "en" : "or"}">${escapeHtml(displayNote)}</p>` : ""}
          </article>
        `;
      })
      .join("");
  }

  // =========================================================================
  // SAVE VISIT, ZERO-PRESSURE RECHECK, DELETE AUDIO/PHOTO BLOB & 10s UNDO
  // =========================================================================

  async function saveActiveDraft(forceOverride) {
    const draft = state.activeDraft;
    if (!draft) return;

    const isOverride = forceOverride === true;
    const hasImplausible = (draft.parsed.changes || []).some((c) =>
      Boolean(c.implausible)
    );
    if (hasImplausible && !isOverride) {
      return;
    }

    const hhIndex = state.households.findIndex((h) => h.hhId === draft.hhId);
    if (hhIndex === -1) return;

    const prevHousehold = JSON.parse(JSON.stringify(state.households[hhIndex]));
    const updatedHousehold = JSON.parse(JSON.stringify(prevHousehold));

    let visitWeight = null;
    let visitMuac = null;
    let visitHb = null;
    let visitBp = null;
    const immParts = [];
    const ancParts = [];
    const summaryParts = [];
    const flagParts = [];
    let highestSeverity = "green";
    let primaryMemberName = updatedHousehold.headName;
    let primaryOdiaAlert = "";
    let primaryEnAlert = "";

    for (const c of draft.parsed.changes) {
      const member = (updatedHousehold.members || []).find(
        (m) => m.id === c.memberId
      );
      if (c.memberName && primaryMemberName === updatedHousehold.headName) {
        primaryMemberName = c.memberName;
      }

      if (c.severity === "red") {
        highestSeverity = "red";
        primaryOdiaAlert = c.odiaLine;
        primaryEnAlert = c.enLine || c.odiaLine;
      } else if (
        (c.severity === "amber" || c.underweightAlert) &&
        highestSeverity !== "red"
      ) {
        highestSeverity = "amber";
        if (!primaryOdiaAlert) {
          primaryOdiaAlert = c.odiaLine;
          primaryEnAlert = c.enLine || c.odiaLine;
        }
      }

      if (c.fieldType === "weight") {
        visitWeight = c.value;
        if (member) member.weightKg = c.value;
        summaryParts.push(`${c.memberName} weight ${c.value} kg`);
        if (c.flagSummary) flagParts.push(c.flagSummary);
      } else if (c.fieldType === "muac") {
        visitMuac = c.value;
        if (member) member.muacCm = c.value;
        summaryParts.push(`${c.memberName} MUAC ${c.value} cm`);
        if (c.flagSummary) flagParts.push(c.flagSummary);
      } else if (c.fieldType === "hb") {
        visitHb = c.value;
        if (member) member.hbGdl = c.value;
        summaryParts.push(`${c.memberName} Hb ${c.value} g/dL`);
        if (c.flagSummary) flagParts.push(c.flagSummary);
      } else if (c.fieldType === "bp") {
        visitBp = c.value;
        if (member) member.bpReading = String(c.value);
        summaryParts.push(`${c.memberName} BP ${c.value} mmHg`);
        if (c.flagSummary) flagParts.push(c.flagSummary);
      } else if (c.fieldType === "immunisation") {
        immParts.push(c.value);
        if (member) {
          member.immunisation = member.immunisation
            ? `${member.immunisation}, ${c.value}`
            : c.value;
        }
        summaryParts.push(c.value);
      } else if (c.fieldType === "anc") {
        ancParts.push(`${c.memberName} ${c.value} months pregnant`);
        if (member) member.pregnantMonths = c.value;
        summaryParts.push(`${c.memberName} ${c.value}m pregnant`);
      } else {
        summaryParts.push(`${c.value}`);
      }
    }

    // Clear any prior recheck pin once a confirmed visit is saved
    delete updatedHousehold.recheckPinnedAt;
    delete updatedHousehold.recheckMetric;

    const newVisit = {
      id: `visit-${Date.now()}`,
      hhId: updatedHousehold.hhId,
      createdAt: Date.now(),
      confirmed: true,
      portalEntered: false,
      supervisorReviewed: false,
      anmNotifiedAt: null,
      memberName: primaryMemberName,
      weightKg: visitWeight,
      muacCm: visitMuac,
      hbGdl: visitHb,
      bpReading: visitBp,
      immunisation: immParts.join(", "),
      ancInfo: ancParts.join("; ") || updatedHousehold.careReminderEn || "",
      summary:
        summaryParts.length > 0
          ? summaryParts.join("; ")
          : "Doorstep visit confirmed · no changes",
      note: draft.parsed.cleanedTranscript || (draft.photoDataUrl ? "Paper note confirmed" : ""),
      flagLabel: flagParts.join(" · "),
      flagSeverity: highestSeverity,
      odiaAlertTitle: primaryOdiaAlert,
      enAlertTitle: primaryEnAlert
    };

    if (summaryParts.length > 0) {
      updatedHousehold.summaryNote = summaryParts.join(" · ");
    }

    // Track updated member IDs for Module B1 ("Same House, Next Member" strip)
    const updatedMemberIds = Array.from(
      new Set(
        (draft.parsed.changes || [])
          .map((c) => c.memberId)
          .filter(Boolean)
      )
    );
    if (updatedMemberIds.length === 0 && draft.anchoredMemberId) {
      updatedMemberIds.push(draft.anchoredMemberId);
    }

    // Delete transient audio AND/OR paper-note photo Blobs from pendingQueue upon Save
    const deletedQueueRecords = [];
    for (const qid of [draft.queueId, draft.photoQueueId]) {
      if (qid) {
        const rec = state.pendingQueue.find((q) => q.id === qid);
        if (rec) deletedQueueRecords.push(rec);
        await dbDelete("pendingQueue", qid);
      }
    }
    cleanupDraftAudio();

    await dbPut("visits", newVisit);
    await dbPut("households", updatedHousehold);
    await refreshDataFromDB();

    const savedDraftCopy = draft;
    resetDiscardConfirm();
    state.activeDraft = null;
    state.portalQueueIndex = 0;
    state.lastSavedVisit = {
      visitId: newVisit.id,
      hhId: updatedHousehold.hhId,
      updatedMemberIds,
      flagSeverity: highestSeverity,
      fromOfflineQueue: Boolean(savedDraftCopy.fromOfflineQueue)
    };

    if (state.lastUndoRecord && state.lastUndoRecord.timerId) {
      clearInterval(state.lastUndoRecord.timerId);
    }

    state.lastUndoRecord = {
      hhId: updatedHousehold.hhId,
      visitId: newVisit.id,
      prevHousehold,
      prevDraft: savedDraftCopy,
      deletedQueueRecords,
      secondsLeft: 10,
      timerId: null
    };

    state.lastUndoRecord.timerId = setInterval(() => {
      if (!state.lastUndoRecord) return;
      state.lastUndoRecord.secondsLeft -= 1;
      if (state.lastUndoRecord.secondsLeft <= 0) {
        clearInterval(state.lastUndoRecord.timerId);
        state.lastUndoRecord = null;
      }
      if (state.role === "asha" && state.activeTab === "ward" && state.selectedHhId) {
        renderHouseholdCard();
      }
    }, 1000);

    playCue("stop");
    renderHeaderAndDrawer();
    renderHouseholdCard();
  }

  /**
   * Zero-Pressure Recheck Scheduler:
   * Discards unconfirmed values, deletes transient audio/photo blobs from IndexedDB,
   * and pins the household to the top of Today's Priority Visits with an Amber
   * "Needs Re-measure" / "ପୁଣି ମାପିବାକୁ ଅଛି" badge (never says "tomorrow" / "କାଲି").
   */
  async function scheduleRecheckNextVisit() {
    const draft = state.activeDraft;
    if (!draft) return;

    const hh = state.households.find((h) => h.hhId === draft.hhId);
    if (!hh) return;

    // Delete transient audio/photo blobs immediately from pendingQueue
    for (const qid of [draft.queueId, draft.photoQueueId]) {
      if (qid) {
        await dbDelete("pendingQueue", qid);
      }
    }
    cleanupDraftAudio();

    const changes = (draft.parsed && draft.parsed.changes) || [];
    const flagged =
      changes.find((c) => c.implausible) ||
      changes.find((c) => c.severity === "amber" || c.severity === "red") ||
      changes[0];

    const metricMap = {
      muac: "MUAC",
      weight: state.lang === "en" ? "Weight" : "ଓଜନ",
      hb: "Hb",
      bp: "BP"
    };
    const metricLabel = flagged
      ? metricMap[flagged.fieldType] ||
        (flagged.fieldType === "muac" ? "MUAC" : "Check")
      : "Visit";

    const updatedHousehold = JSON.parse(JSON.stringify(hh));
    updatedHousehold.priorityDue = true;
    updatedHousehold.recheckPinnedAt = Date.now();
    updatedHousehold.recheckMetric = metricLabel;

    const wasFromQueue = Boolean(draft.fromOfflineQueue);
    await dbPut("households", updatedHousehold);
    await refreshDataFromDB();

    resetDiscardConfirm();
    state.activeDraft = null;
    state.selectedHhId = null;

    playCue("stop");
    renderHeaderAndDrawer();

    const hhLabel = tName(
      updatedHousehold.namePair ||
        (state.lang === "en" ? updatedHousehold.headName : updatedHousehold.headOdia),
      state.lang
    );
    showAppToast(
      state.lang === "en"
        ? `Added to next visit checklist · ${hhLabel} (${metricLabel})`
        : `ପରବର୍ତ୍ତୀ ଭେଟ ତାଲିକାରେ ଯୋଡ଼ାଗଲା · ${hhLabel} (${metricLabel})`,
      4000
    );

    // Option 4A: Auto-advance to next unresolved offline visit if any remain
    const remainingPending = state.pendingQueue.filter(
      (q) => q.status === "pending_review"
    );
    if (wasFromQueue && remainingPending.length > 0) {
      await openPendingReviewItem(remainingPending[0].id);
      return;
    }

    state.offlineTriageSession = null;
    switchTab("record");
  }

  async function undoLastSave() {
    const rec = state.lastUndoRecord;
    if (!rec) return;
    if (rec.timerId) clearInterval(rec.timerId);

    await dbDelete("visits", rec.visitId);
    await dbPut("households", rec.prevHousehold);
    for (const qRec of rec.deletedQueueRecords || []) {
      await dbPut("pendingQueue", qRec);
    }

    state.activeDraft = rec.prevDraft;
    state.lastUndoRecord = null;
    state.lastSavedVisit = null;
    await refreshDataFromDB();
    renderHeaderAndDrawer();
    renderHouseholdCard();
  }

  // =========================================================================
  // LARGE STANDARD-DIGIT NUMERIC KEYPAD
  // =========================================================================

  function openKeypadForChange(changeId) {
    if (!state.activeDraft) return;
    const change = state.activeDraft.parsed.changes.find(
      (c) => c.id === changeId
    );
    if (!change) return;

    const isEn = state.lang === "en";
    state.keypadTarget = {
      changeId,
      valueStr: String(change.value),
      label: isEn
        ? change.labelEn || change.memberName
        : change.labelOdia || change.memberOdia || change.memberName,
      unit: change.unit || ""
    };

    el("keypad-title").textContent = state.keypadTarget.label;
    el("keypad-subtitle").textContent =
      change.beforeValue !== null && change.beforeValue !== undefined && change.beforeValue !== ""
        ? isEn
          ? `Previous value: ${change.beforeValue} ${change.unit}`
          : `ପୂର୍ବ ମାପ: ${change.beforeValue} ${change.unit}`
        : isEn
        ? "Enter corrected number (0–9)"
        : "ଠିକ୍ ସଂଖ୍ୟା ଲେଖନ୍ତୁ (0–9)";
    el("keypad-display").textContent = state.keypadTarget.valueStr;
    el("keypad-unit").textContent = state.keypadTarget.unit;
    el("keypad-sheet").classList.remove("hidden");
  }

  function closeKeypad() {
    state.keypadTarget = null;
    el("keypad-sheet").classList.add("hidden");
  }

  function handleKeypadPress(key) {
    if (!state.keypadTarget) return;
    let cur = state.keypadTarget.valueStr;
    if (key === "back") {
      cur = cur.length > 1 ? cur.slice(0, -1) : "0";
    } else if (key === ".") {
      if (!cur.includes(".")) cur = cur + ".";
    } else {
      if (cur === "0") cur = key;
      else if (cur.length < 6) cur = cur + key;
    }
    state.keypadTarget.valueStr = cur;
    el("keypad-display").textContent = cur;
  }

  function applyKeypadValue() {
    if (!state.keypadTarget || !state.activeDraft) {
      closeKeypad();
      return;
    }
    const num = parseFloat(state.keypadTarget.valueStr);
    if (!Number.isFinite(num) || num <= 0) {
      closeKeypad();
      return;
    }

    const hh = state.households.find((h) => h.hhId === state.activeDraft.hhId);
    const change = state.activeDraft.parsed.changes.find(
      (c) => c.id === state.keypadTarget.changeId
    );
    if (change && hh) {
      change.value = Math.round(num * 10) / 10;
      const member = (hh.members || []).find((m) => m.id === change.memberId);
      if (change.fieldType === "anc") {
        const unchanged =
          typeof change.beforeValue === "number" &&
          change.value === change.beforeValue;
        change.odiaLine = `${change.memberOdia}ଙ୍କ ଗର୍ଭାବସ୍ଥା: ${formatOdiaNumber(change.value, false)} ମାସ`;
        change.enLine = `${change.memberName} pregnancy: ${change.value} months`;
        change.severity = "green";
        change.implausible = false;
        change.statusWord = unchanged ? "ନିଶ୍ଚିତ" : "ପରିବର୍ତ୍ତିତ";
        change.statusWordEn = unchanged ? "Confirmed" : "Updated";
      } else {
        const evalRes = evaluateMetricFlags(change.fieldType, change.value, member, {
          priorValue:
            typeof change.beforeValue === "number" ? change.beforeValue : null
        });
        change.severity = evalRes.severity;
        change.implausible = Boolean(evalRes.implausible);
        change.reasonOdia = evalRes.reasonOdia || "";
        change.reasonEn = evalRes.reasonEn || "";
        change.delta = typeof evalRes.delta === "number" ? evalRes.delta : null;
        change.statusWord = evalRes.statusWord;
        change.statusWordEn = evalRes.statusWordEn || evalRes.statusWord;
        change.odiaLine = evalRes.odiaLine;
        change.enLine = evalRes.enLine || evalRes.odiaLine;
        change.flagSummary = evalRes.flagSummary;
        change.underweightAlert = Boolean(evalRes.underweightAlert);
      }
      state.activeDraft.parsed.odiaCaption = buildCaption(
        hh,
        state.activeDraft.parsed.changes,
        "or"
      );
      state.activeDraft.parsed.enCaption = buildCaption(
        hh,
        state.activeDraft.parsed.changes,
        "en"
      );
    }

    closeKeypad();
    renderHouseholdCard();
  }

  // =========================================================================
  // TAB 3: GUIDED PORTAL FORM-FILLER QUEUE & WARD EXCEL EXPORT
  // =========================================================================

  function getTodayConfirmedVisits() {
    const now = Date.now();
    return state.visits.filter(
      (v) => v.confirmed && isSameLocalDay(resolveVisitTimestamp(v), now)
    );
  }

  function getPortalQueueVisits() {
    const todayVisits = getTodayConfirmedVisits();
    if (todayVisits.length > 0) return todayVisits;
    return state.visits.length > 0 ? [state.visits[0]] : [];
  }

  function renderExportTab() {
    renderGuidedPortalHelper();
    renderWardExportControls();
  }

  function renderGuidedPortalHelper() {
    const todayVisits = getTodayConfirmedVisits();
    const queueVisits = getPortalQueueVisits();

    if (state.portalQueueIndex >= queueVisits.length) {
      state.portalQueueIndex = 0;
    }
    if (state.portalQueueIndex < 0) {
      state.portalQueueIndex = Math.max(0, queueVisits.length - 1);
    }

    const isEn = state.lang === "en";
    const totalToday = todayVisits.length;
    const enteredCount = todayVisits.filter((v) => v.portalEntered).length;
    const pct = totalToday > 0 ? Math.round((enteredCount / totalToday) * 100) : 0;

    // Module N5: Portal Progress Strip at top of Helper
    const stripLbl = el("portal-strip-label");
    const stripTxt = el("portal-strip-text");
    const stripBar = el("portal-strip-bar-fill");
    if (stripLbl) {
      stripLbl.setAttribute("lang", isEn ? "en" : "or");
      stripLbl.textContent = isEn ? "Portal Progress" : "ପୋର୍ଟାଲ୍ ପ୍ରଗତି";
    }
    if (stripTxt) {
      stripTxt.setAttribute("lang", isEn ? "en" : "or");
      stripTxt.textContent = isEn
        ? `${enteredCount}/${totalToday} · ${pct}%`
        : `${toOdiaDigits(enteredCount)}/${toOdiaDigits(totalToday)} · ${toOdiaDigits(pct)}%`;
    }
    if (stripBar) {
      stripBar.style.width = `${pct}%`;
    }

    el("portal-progress-text").textContent = isEn
      ? `Today's Entries: ${enteredCount}/${totalToday} completed`
      : `ଆଜିର ଏଣ୍ଟ୍ରି: ${toOdiaDigits(enteredCount)}/${toOdiaDigits(totalToday)} ସରିଛି`;

    el("portal-prev-btn").disabled = queueVisits.length <= 1;
    el("portal-next-btn").disabled = queueVisits.length <= 1;

    const currentVisit = queueVisits[state.portalQueueIndex] || null;
    const sourceEl = el("form-filler-source");
    const groupsEl = el("form-filler-groups");
    const markBtn = el("mark-portal-entered-btn");
    const markLabel = el("mark-portal-entered-label");

    const helperRefBar = el("helper-referral-bar");
    if (!currentVisit) {
      sourceEl.textContent = "No visits available yet.";
      groupsEl.innerHTML = "";
      markBtn.classList.add("hidden");
      if (helperRefBar) helperRefBar.classList.add("hidden");
      return;
    }

    markBtn.classList.remove("hidden");
    const hh =
      state.households.find((h) => h.hhId === currentVisit.hhId) || {};
    const memberObj = (hh.members || []).find(
      (m) =>
        m.name === currentVisit.memberName ||
        m.shortName === currentVisit.memberName
    );
    const pregMember = (hh.members || []).find(
      (m) => m.pregnantMonths !== undefined
    );

    const queuePos =
      todayVisits.length > 0
        ? `Visit ${state.portalQueueIndex + 1} of ${todayVisits.length} today · `
        : "Latest Ward 4 visit · ";
    sourceEl.textContent = `${queuePos}${hh.hhId || currentVisit.hhId} · ${hh.headName || ""} · ${formatIsoDate(currentVisit)}`;

    // Module A2: Show Notify ANM / ANM Notified bar inside Helper when active visit is Red
    if (helperRefBar) {
      if (currentVisit.flagSeverity === "red") {
        helperRefBar.classList.remove("hidden");
        helperRefBar.innerHTML = `
          <span class="status-tag status-red">
            ${iconSvg("flag")}
            <span lang="${isEn ? "en" : "or"}">${escapeHtml(isEn ? currentVisit.flagLabel || "Urgent Referral" : currentVisit.odiaAlertTitle || "ଜରୁରୀ ରେଫରାଲ୍")}</span>
          </span>
          ${renderAnmActionControlHtml(currentVisit, state.lang)}
        `;
        helperRefBar.querySelectorAll("[data-notify-anm]").forEach((btn) => {
          btn.addEventListener("click", () => {
            openAnmHandoverSheet(btn.getAttribute("data-notify-anm"));
          });
        });
      } else {
        helperRefBar.classList.add("hidden");
        helperRefBar.innerHTML = "";
      }
    }

    const portalGroups = [
      {
        title: "1. Beneficiary Lookup",
        fields: [
          {
            label: "Household ID",
            hintOdia: "ଘର ନମ୍ବର",
            value: hh.hhId || currentVisit.hhId
          },
          {
            label: "Head of Household",
            hintOdia: "ପରିବାର ମୁଖ୍ୟ",
            value: hh.headName || "—"
          },
          {
            label: "Hamlet / Sahi",
            hintOdia: "ସାହି",
            value: hh.sahi || "—"
          },
          {
            label: "Beneficiary Name",
            hintOdia: "ହିତାଧିକାରୀ ନାମ",
            value: currentVisit.memberName || hh.headName || "—"
          },
          {
            label: "Visit Date",
            hintOdia: "ଭେଟ ତାରିଖ",
            value: formatIsoDate(currentVisit)
          }
        ]
      },
      {
        title: "2. Growth Monitoring",
        fields: [
          {
            label: "Weight (kg)",
            hintOdia: "ଓଜନ",
            value:
              currentVisit.weightKg !== null && currentVisit.weightKg !== undefined
                ? String(currentVisit.weightKg)
                : "Not measured"
          },
          {
            label: "MUAC (cm)",
            hintOdia: "ବାହୁର ମାପ",
            value:
              currentVisit.muacCm !== null && currentVisit.muacCm !== undefined
                ? String(currentVisit.muacCm)
                : "Not measured"
          },
          {
            label: "Growth Status",
            hintOdia: "ଅବସ୍ଥା",
            value: currentVisit.flagLabel || "Normal"
          }
        ]
      },
      {
        title: "3. Maternal ANC / Immunization",
        fields: [
          {
            label: "Immunization / Drops",
            hintOdia: "ଟିକା / ବୁନ୍ଦା",
            value: currentVisit.immunisation || "None recorded"
          },
          {
            label: "Pregnant Woman",
            hintOdia: "ଗର୍ଭବତୀ ମହିଳା",
            value: pregMember
              ? `${pregMember.name} (${pregMember.pregnantMonths} months)`
              : "None"
          },
          {
            label: "ANC Status / Due",
            hintOdia: "ANC ବିବରଣୀ",
            value:
              currentVisit.ancInfo ||
              (pregMember && pregMember.ancStatus) ||
              (memberObj && memberObj.statusNote) ||
              "Nothing due"
          }
        ]
      }
    ];

    groupsEl.innerHTML = portalGroups
      .map((grp) => {
        const rowsHtml = grp.fields
          .map(
            (f) => `
            <div class="portal-field-row">
              <div class="portal-field-info">
                <span class="portal-field-label">${escapeHtml(f.label)}${isEn ? "" : ` · <span class="portal-field-hint" lang="or">${escapeHtml(f.hintOdia)}</span>`}</span>
                <span class="portal-field-value">${escapeHtml(f.value)}</span>
              </div>
              <button
                type="button"
                class="btn-copy"
                data-copy-value="${escapeHtml(f.value)}"
                aria-label="Copy ${escapeHtml(f.label)}"
              >
                Copy
              </button>
            </div>
          `
          )
          .join("");
        return `
          <div class="portal-group">
            <h3 class="portal-group-title">${escapeHtml(grp.title)}</h3>
            ${rowsHtml}
          </div>
        `;
      })
      .join("");

    groupsEl.querySelectorAll(".btn-copy").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const val = btn.getAttribute("data-copy-value") || "";
        await copyTextWithFallback(val);
        btn.textContent = "Copied ✓";
        btn.classList.add("copied");
        setTimeout(() => {
          btn.textContent = "Copy";
          btn.classList.remove("copied");
        }, 1800);
      });
    });

    const isEntered = Boolean(currentVisit.portalEntered);
    markBtn.classList.toggle("btn-entered-done", isEntered);
    markLabel.setAttribute("lang", isEn ? "en" : "or");
    markLabel.textContent = isEn
      ? isEntered
        ? "Marked Entered in Portal ✓"
        : "Mark Entered in Portal ✓"
      : isEntered
      ? "ପୋର୍ଟାଲ୍ରେ ଲେଖା ହୋଇସାରିଛି ✓"
      : "ପୋର୍ଟାଲ୍ରେ ଲେଖିସାରିଲି ✓";
  }

  async function togglePortalEnteredCurrent() {
    const queueVisits = getPortalQueueVisits();
    const current = queueVisits[state.portalQueueIndex];
    if (!current) return;

    current.portalEntered = !current.portalEntered;
    await dbPut("visits", current);
    await refreshDataFromDB();

    // Auto-advance to next unentered family if just marked entered
    if (current.portalEntered) {
      const updatedQueue = getPortalQueueVisits();
      const nextPendingIdx = updatedQueue.findIndex((v) => !v.portalEntered);
      if (nextPendingIdx !== -1) {
        state.portalQueueIndex = nextPendingIdx;
      }
    }
    renderGuidedPortalHelper();
  }

  async function copyTextWithFallback(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch (_e) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (_e) {}
  }

  function buildWardRegisterRows(mask) {
    const hhMap = new Map(state.households.map((h) => [h.hhId, h]));
    return state.visits.map((v) => {
      const hh = hhMap.get(v.hhId) || {};
      const householdLabel = mask ? v.hhId : hh.headName || v.hhId;
      const memberLabel = mask ? `${v.hhId} member` : v.memberName || "—";
      const immAnc =
        [v.immunisation, v.ancInfo].filter(Boolean).join(" | ") || "—";
      return {
        Date: formatIsoDate(v),
        Ward: "Ward 4",
        "HH-ID": v.hhId,
        Household: householdLabel,
        Sahi: hh.sahi || "—",
        Member: memberLabel,
        "Weight (kg)":
          v.weightKg !== null && v.weightKg !== undefined ? v.weightKg : "",
        "MUAC (cm)":
          v.muacCm !== null && v.muacCm !== undefined ? v.muacCm : "",
        "Immunisation / ANC": immAnc,
        "Flag / Note": v.flagLabel || v.summary || ""
      };
    });
  }

  function renderWardExportControls() {
    el("mask-opt-include").classList.toggle("active", !state.maskNames);
    el("mask-opt-include").setAttribute("aria-checked", String(!state.maskNames));
    el("mask-opt-mask").classList.toggle("active", state.maskNames);
    el("mask-opt-mask").setAttribute("aria-checked", String(state.maskNames));

    const modeNote = state.maskNames
      ? "Household names masked as HH-ID."
      : "Household names included.";
    el("register-summary-line").textContent =
      `${state.visits.length} visits across ${state.households.length} Ward 4 households · ${modeNote}`;
  }

  function openRegisterPreviewModal(rows, title, subtitle) {
    const tbody = el("register-preview-tbody");
    tbody.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td>${escapeHtml(r.Date)}</td>
          <td>${escapeHtml(r.Ward)}</td>
          <td>${escapeHtml(r["HH-ID"])}</td>
          <td>${escapeHtml(r.Household)}</td>
          <td>${escapeHtml(r.Sahi)}</td>
          <td>${escapeHtml(r.Member)}</td>
          <td>${escapeHtml(r["Weight (kg)"])}</td>
          <td>${escapeHtml(r["MUAC (cm)"])}</td>
          <td>${escapeHtml(r["Immunisation / ANC"])}</td>
          <td>${escapeHtml(r["Flag / Note"])}</td>
        </tr>
      `
      )
      .join("");

    el("register-modal-title").textContent = title;
    el("register-modal-subtitle").textContent = subtitle;
    el("register-modal").classList.remove("hidden");
  }

  // =========================================================================
  // MODULE N3: STATE-SCALABLE MAMATA DIWAS & SESSION DUE-LIST SHEET
  // =========================================================================

  function buildMamataDueRows(filterKey) {
    const activeFilter = filterKey || state.mamataFilter || "all";
    const todayVisits = getTodayConfirmedVisits();
    const rows = [];
    const seenRowIds = new Set();

    const addOrMergeRow = (row) => {
      if (seenRowIds.has(row.rowId)) {
        const existing = rows.find((r) => r.rowId === row.rowId);
        if (existing) {
          for (const s of row.sessions) {
            if (!existing.sessions.includes(s)) existing.sessions.push(s);
          }
          if (row.dueEn && !existing.dueEn.includes(row.dueEn)) {
            existing.dueEn = `${existing.dueEn}; ${row.dueEn}`;
          }
          if (row.dueOr && !existing.dueOr.includes(row.dueOr)) {
            existing.dueOr = `${existing.dueOr}; ${row.dueOr}`;
          }
          if (row.priorityRank < existing.priorityRank) {
            existing.priorityRank = row.priorityRank;
            existing.severity = row.severity;
            existing.mcpEn = row.mcpEn;
            existing.mcpOr = row.mcpOr;
          }
        }
        return;
      }
      seenRowIds.add(row.rowId);
      rows.push(row);
    };

    for (const hh of state.households) {
      const redVisit = getRedVisitForHousehold(hh.hhId);
      const hhTodayVisits = todayVisits.filter((v) => v.hhId === hh.hhId);
      const givenTodayStr = hhTodayVisits
        .map((v) => v.immunisation || "")
        .join(" ")
        .toLowerCase();

      for (const m of hh.members || []) {
        const rowId = `${hh.hhId}__${m.id}`;
        const benEn = m.fullName || m.name;
        const benOr = m.fullOdia || m.odia || m.name;
        const statusBlob = `${m.statusNote || ""} ${m.ancStatus || ""} ${hh.careReminderEn || ""}`.toLowerCase();

        // 1. Pregnant women: Mamata Diwas ANC + Immunization (when Td due or <=6m)
        if (typeof m.pregnantMonths === "number" && m.pregnantMonths > 0) {
          const isRed =
            Boolean(redVisit && (m.hbGdl && m.hbGdl < 7)) ||
            (typeof m.hbGdl === "number" && m.hbGdl < 7) ||
            (typeof m.bpReading === "string" &&
              parseInt(m.bpReading.split("/")[0], 10) >= 140);
          const hasTdDue = /td-?\d|tetanus|vaccin/i.test(statusBlob) || m.pregnantMonths <= 6;
          const sessions = hasTdDue ? ["mamata", "immunization"] : ["mamata"];

          const dueEnParts = [`ANC (${m.pregnantMonths}m)`, "Hb, BP, Weight, IFA"];
          const dueOrParts = [
            `ANC (${toOdiaDigits(m.pregnantMonths)} ମାସ)`,
            "Hb, BP, ଓଜନ, IFA"
          ];
          if (hasTdDue) {
            dueEnParts.push("Td-2 vaccine");
            dueOrParts.push("Td-2 ଟିକା");
          }

          addOrMergeRow({
            rowId,
            hhId: hh.hhId,
            headEn: hh.headName,
            headOr: hh.headOdia,
            sahiEn: hh.sahi,
            sahiOr: hh.sahiOdia,
            benEn,
            benOr,
            catEn: "Pregnant Woman",
            catOr: "ଗର୍ଭବତୀ ମହିଳା",
            sessions,
            dueEn: dueEnParts.join(" · "),
            dueOr: dueOrParts.join(" · "),
            mcpEn: isRed
              ? `Red Referral · Hb ${m.hbGdl || ""} / Bring MCP Card`
              : "Bring MCP Card",
            mcpOr: isRed
              ? `ଜରୁରୀ ରେଫରାଲ୍ · MCP କାର୍ଡ ଆଣନ୍ତୁ`
              : "MCP କାର୍ଡ ଆଣନ୍ତୁ",
            severity: isRed ? "red" : "green",
            priorityRank: isRed ? 0 : 2,
            reminded: Boolean(state.mamataRemindedMap[rowId])
          });
        }

        // 2. Children needing Immunization (MR-1, Polio, Pentavalent, DPT, Vit A) or Growth/Underweight
        const isChild = /son|daughter|child|twin|infant|baby/i.test(m.relation || "");
        if (isChild) {
          const needsImm =
            /mr-?1|measles|polio|opv|penta|dpt|vit|vaccin|immun/i.test(
              `${m.statusNote || ""} ${m.ancStatus || ""} ${hh.summaryNote || ""} ${hh.careReminderEn || ""}`
            );
          const isUnderweight =
            /underweight|low weight|sam|mam|watch/i.test(
              `${m.statusNote || ""} ${hh.summaryNote || ""}`
            ) ||
            (typeof m.muacCm === "number" && m.muacCm < 12.5) ||
            Boolean(hh.recheckPinnedAt);
          const isRedChild =
            Boolean(redVisit) &&
            (redVisit.memberName === m.name ||
              redVisit.memberName === m.shortName ||
              redVisit.memberName === m.fullName);

          if (needsImm || isUnderweight || isRedChild) {
            const sessions = [];
            const dueEnParts = [];
            const dueOrParts = [];

            if (needsImm) {
              sessions.push("immunization");
              const polioDoneToday = givenTodayStr.includes("polio");
              if (/mr-?1|measles/i.test(statusBlob)) {
                dueEnParts.push("MR-1 vaccine");
                dueOrParts.push("ମିଳିମିଳା ଟିକା (MR-1)");
              }
              if (/polio|opv/i.test(statusBlob) && !polioDoneToday) {
                dueEnParts.push("Polio drop");
                dueOrParts.push("ପୋଲିଓ ବୁନ୍ଦା");
              } else if (polioDoneToday && dueEnParts.length === 0) {
                dueEnParts.push("Growth & next dose check");
                dueOrParts.push("ଓଜନ ଓ ପରବର୍ତ୍ତୀ ଟିକା ଯାଞ୍ଚ");
              }
              if (dueEnParts.length === 0) {
                dueEnParts.push("Routine immunization");
                dueOrParts.push("ନିୟମିତ ଟିକାକରଣ");
              }
            }

            if (isUnderweight || isRedChild || hh.recheckPinnedAt) {
              if (!sessions.includes("mamata")) sessions.push("mamata");
              if (hh.recheckPinnedAt) {
                dueEnParts.push(`Re-measure ${hh.recheckMetric || "MUAC/Weight"}`);
                dueOrParts.push(`${hh.recheckMetric || "MUAC/ଓଜନ"} ପୁଣି ମାପ`);
              } else {
                dueEnParts.push("Growth & MUAC check");
                dueOrParts.push("ଓଜନ ଓ ବାହୁ ମାପ (MUAC)");
              }
            }

            addOrMergeRow({
              rowId,
              hhId: hh.hhId,
              headEn: hh.headName,
              headOr: hh.headOdia,
              sahiEn: hh.sahi,
              sahiOr: hh.sahiOdia,
              benEn,
              benOr,
              catEn: m.ageLabel ? `Child (${m.ageLabel})` : "Child",
              catOr: m.ageLabel ? `ଶିଶୁ (${localizeAgeOdia(m.ageLabel)})` : "ଶିଶୁ",
              sessions,
              dueEn: dueEnParts.join(" · "),
              dueOr: dueOrParts.join(" · "),
              mcpEn: isRedChild
                ? "Red Alert · Urgent Referral"
                : hh.recheckPinnedAt
                ? `Re-measure ${hh.recheckMetric || "Reading"}`
                : isUnderweight
                ? "Underweight Watch · MCP Card"
                : "Bring MCP Card",
              mcpOr: isRedChild
                ? "ଜରୁରୀ ରେଫରାଲ୍ · MCP କାର୍ଡ"
                : hh.recheckPinnedAt
                ? `ପୁଣି ମାପିବାକୁ ଅଛି (${hh.recheckMetric || "ମାପ"})`
                : isUnderweight
                ? "କମ୍ ଓଜନ ଯାଞ୍ଚ · MCP କାର୍ଡ"
                : "MCP କାର୍ଡ ଆଣନ୍ତୁ",
              severity: isRedChild
                ? "red"
                : isUnderweight || hh.recheckPinnedAt
                ? "amber"
                : "green",
              priorityRank: isRedChild ? 0 : hh.recheckPinnedAt || isUnderweight ? 1 : 3,
              reminded: Boolean(state.mamataRemindedMap[rowId])
            });
          }
        }
      }
    }

    rows.sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      if (a.sahiEn !== b.sahiEn) return a.sahiEn.localeCompare(b.sahiEn);
      return a.hhId.localeCompare(b.hhId);
    });

    if (activeFilter === "all") return rows;
    return rows.filter((r) => r.sessions.includes(activeFilter));
  }

  function openMamataSheet() {
    const sheet = el("mamata-sheet");
    if (!sheet) return;
    if (state.mamataCloseTimerId) {
      clearTimeout(state.mamataCloseTimerId);
      state.mamataCloseTimerId = null;
    }
    const statusEl = el("mamata-export-status");
    if (statusEl) statusEl.classList.add("hidden");
    const voiceNote = el("mamata-voice-note");
    if (voiceNote) voiceNote.classList.add("hidden");
    renderMamataSheet();
    sheet.classList.remove("hidden");
    requestAnimationFrame(() => {
      sheet.classList.add("is-open");
    });
  }

  function closeMamataSheet() {
    const sheet = el("mamata-sheet");
    if (!sheet || sheet.classList.contains("hidden")) return;
    sheet.classList.remove("is-open");
    if (state.mamataCloseTimerId) clearTimeout(state.mamataCloseTimerId);
    state.mamataCloseTimerId = setTimeout(() => {
      sheet.classList.add("hidden");
      state.mamataCloseTimerId = null;
    }, 300);
  }

  function toggleMamataReminded(rowId, checked) {
    if (checked) {
      state.mamataRemindedMap[rowId] = true;
    } else {
      delete state.mamataRemindedMap[rowId];
    }
    try {
      localStorage.setItem(
        LS_KEYS.mamataReminded,
        JSON.stringify(state.mamataRemindedMap)
      );
    } catch (_e) {}
    renderMamataSheet();
  }

  function renderMamataSheet() {
    const isEn = state.lang === "en";
    const langAttr = isEn ? "en" : "or";
    const prof = getActiveStateProfile();

    setText(
      "mamata-sheet-title",
      isEn ? `${prof.titleEn} · Ward 4` : `${prof.titleOr} · ୱାର୍ଡ ୪`
    );
    setText(
      "mamata-sheet-subtitle",
      isEn ? prof.subtitleEn : prof.subtitleOr
    );
    setText("mamata-close-label", isEn ? "× Close" : "× ବନ୍ଦ");
    setText("mamata-listen-label", isEn ? "Listen" : "ଶୁଣନ୍ତୁ");
    setText("mamata-export-label", isEn ? "Export (.xlsx)" : "ଏକ୍ସପୋର୍ଟ (.xlsx)");

    setText("mamata-th-beneficiary", isEn ? "Beneficiary / House" : "ହିତାଧିକାରୀ / ଘର");
    setText("mamata-th-sahi", isEn ? "Sahi" : "ସାହି");
    setText("mamata-th-category", isEn ? "Category" : "ବର୍ଗ");
    setText("mamata-th-due", isEn ? "Due Today" : "ଆଜି ବାକି ଅଛି");
    setText("mamata-th-mcp", isEn ? "MCP / Alert" : "MCP / ସତର୍କତା");
    setText("mamata-th-reminded", isEn ? "Reminded" : "ମନେପକାଇଲି");

    const allRows = buildMamataDueRows("all");
    const countsByFilter = {
      all: allRows.length,
      mamata: allRows.filter((r) => r.sessions.includes("mamata")).length,
      immunization: allRows.filter((r) => r.sessions.includes("immunization")).length
    };

    const filters = (prof.filters || []).map((f) => {
      const cnt = countsByFilter[f.key] !== undefined ? countsByFilter[f.key] : allRows.length;
      const baseLbl = isEn ? f.en : f.or;
      return {
        key: f.key,
        label: isEn ? `${baseLbl} (${cnt})` : `${baseLbl} (${toOdiaDigits(cnt)})`
      };
    });

    const pillsWrap = el("mamata-filter-pills");
    if (pillsWrap) {
      pillsWrap.innerHTML = filters
        .map(
          (f) => `
          <button
            type="button"
            class="filter-btn${state.mamataFilter === f.key ? " active" : ""}"
            role="tab"
            aria-selected="${String(state.mamataFilter === f.key)}"
            data-mamata-filter="${escapeHtml(f.key)}"
          >
            <span lang="${langAttr}">${escapeHtml(f.label)}</span>
          </button>
        `
        )
        .join("");

      pillsWrap.querySelectorAll("[data-mamata-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.mamataFilter = btn.getAttribute("data-mamata-filter") || "all";
          renderMamataSheet();
        });
      });
    }

    const visibleRows = buildMamataDueRows(state.mamataFilter);
    const tbody = el("mamata-sheet-tbody");
    if (!tbody) return;

    if (visibleRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" lang="${langAttr}">${isEn ? "No families due for this session." : "ଏହି ସେସନ୍ ପାଇଁ କୌଣସି ବାକି ତାଲିକା ନାହିଁ।"}</td></tr>`;
      return;
    }

    tbody.innerHTML = visibleRows
      .map((r) => {
        const alertCls =
          r.severity === "red"
            ? "status-red"
            : r.severity === "amber"
            ? "status-amber"
            : "status-green";
        const alertIcon =
          r.severity === "red"
            ? iconSvg("flag")
            : r.severity === "amber"
            ? iconSvg("warn")
            : iconSvg("tick");
        return `
          <tr class="${r.reminded ? "is-reminded" : ""}">
            <td lang="${langAttr}">
              <strong>${escapeHtml(isEn ? r.benEn : r.benOr)}</strong>
              <span class="due-sub-cell">${escapeHtml(isEn ? r.headEn : r.headOr)} · ${escapeHtml(r.hhId)}</span>
            </td>
            <td lang="${langAttr}">${escapeHtml(isEn ? r.sahiEn : r.sahiOr)}</td>
            <td lang="${langAttr}">${escapeHtml(isEn ? r.catEn : r.catOr)}</td>
            <td lang="${langAttr}">${escapeHtml(isEn ? r.dueEn : r.dueOr)}</td>
            <td>
              <span class="status-tag ${alertCls}">
                ${alertIcon}
                <span lang="${langAttr}">${escapeHtml(isEn ? r.mcpEn : r.mcpOr)}</span>
              </span>
            </td>
            <td class="reminded-cell">
              <label class="reminded-check-label" aria-label="${escapeHtml(isEn ? `Mark ${r.benEn} reminded` : `${r.benOr}ଙ୍କୁ ମନେପକାଇଲି`)}">
                <input
                  type="checkbox"
                  data-mamata-reminded="${escapeHtml(r.rowId)}"
                  ${r.reminded ? "checked" : ""}
                />
              </label>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-mamata-reminded]").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        toggleMamataReminded(
          cb.getAttribute("data-mamata-reminded"),
          Boolean(e.target.checked)
        );
      });
    });
  }

  function speakMamataSheetList() {
    const isEn = state.lang === "en";
    const rows = buildMamataDueRows(state.mamataFilter);
    if (rows.length === 0) return;

    const bySahi = new Map();
    for (const r of rows) {
      const key = isEn ? r.sahiEn : r.sahiOr;
      if (!bySahi.has(key)) bySahi.set(key, []);
      bySahi.get(key).push(r);
    }

    const segments = [];
    for (const [sahi, list] of bySahi.entries()) {
      const items = list
        .map((r) =>
          isEn ? `${r.benEn}, ${r.dueEn}` : `${r.benOr}, ${r.dueOr}`
        )
        .join(isEn ? "; " : "। ");
      segments.push(isEn ? `${sahi}: ${items}` : `${sahi}: ${items}`);
    }

    const closing = isEn
      ? "Please remind every family to bring their MCP card."
      : "ସମସ୍ତଙ୍କୁ ନିଜର MCP କାର୍ଡ ଆଣିବାକୁ ମନେପକାଇ ଦିଅନ୍ତୁ।";
    const fullText = `${segments.join(isEn ? ". " : "। ")}${isEn ? ". " : "। "}${closing}`;
    speakText(fullText, isEn ? "en-IN" : "or-IN", "mamata-voice-note");
  }

  function buildMamataExportRows(mask) {
    const allRows = buildMamataDueRows("all");
    return allRows.map((r) => ({
      "HH-ID": r.hhId,
      Beneficiary: mask ? `${r.hhId} member` : r.benEn,
      Household: mask ? r.hhId : r.headEn,
      Sahi: r.sahiEn,
      Category: r.catEn,
      Session: r.sessions
        .map((s) => (s === "mamata" ? "Mamata Diwas (Tue/Fri)" : "Immunization (Wed)"))
        .join(" + "),
      "Due Today": r.dueEn,
      "MCP / Alert": r.mcpEn,
      Reminded: r.reminded ? "Yes" : "Pending"
    }));
  }

  function exportMamataSheetXlsx() {
    const statusEl = el("mamata-export-status");
    const rows = buildMamataExportRows(state.maskNames);
    if (typeof window.XLSX === "undefined") {
      if (statusEl) {
        statusEl.textContent =
          state.lang === "en"
            ? "Excel library unavailable offline."
            : "ଅଫ୍ଲାଇନ୍ରେ Excel ଡାଉନଲୋଡ୍ ଉପଲବ୍ଧ ନାହିଁ।";
        statusEl.classList.remove("hidden");
      }
      return;
    }
    const ws = window.XLSX.utils.json_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Mamata_Diwas_Due_List");
    const filename = "KathaBarta_Mamata_Diwas_Ward4.xlsx";
    window.XLSX.writeFile(wb, filename);
    if (statusEl) {
      statusEl.textContent =
        state.lang === "en"
          ? `Downloaded ${filename} (${rows.length} rows).`
          : `${filename} ଡାଉନଲୋଡ୍ ହେଲା (${toOdiaDigits(rows.length)} ଧାଡ଼ି)।`;
      statusEl.classList.remove("hidden");
    }
  }

  function exportRowsToXlsx(
    rows,
    sheetName,
    filenamePrefix,
    mask,
    statusElId,
    extraSheets
  ) {
    const statusEl = el(statusElId);
    if (typeof window.XLSX === "undefined") {
      statusEl.textContent =
        "Excel library unavailable offline. Use Preview register.";
      statusEl.classList.remove("hidden");
      return;
    }
    const ws = window.XLSX.utils.json_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, sheetName);
    if (Array.isArray(extraSheets)) {
      for (const extra of extraSheets) {
        if (extra && extra.name && Array.isArray(extra.rows)) {
          const extraWs = window.XLSX.utils.json_to_sheet(extra.rows);
          window.XLSX.utils.book_append_sheet(wb, extraWs, extra.name);
        }
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    const suffix = mask ? "masked" : "named";
    const filename = `${filenamePrefix}_${suffix}_${today}.xlsx`;
    window.XLSX.writeFile(wb, filename);

    statusEl.textContent = `Downloaded ${filename} (${rows.length} rows).`;
    statusEl.classList.remove("hidden");
  }

  // =========================================================================
  // ROLE 2: LIVE SUPERVISOR / ANM BLOCK DASHBOARD
  // =========================================================================

  function collectLiveSupervisorAlerts() {
    const isEn = state.lang === "en";
    const hhMap = new Map(state.households.map((h) => [h.hhId, h]));

    // Live alerts from Sunita's IndexedDB visits (Red or Amber)
    const liveWard4Alerts = state.visits
      .filter((v) => v.flagSeverity === "red" || v.flagSeverity === "amber")
      .slice(0, 8)
      .map((v) => {
        const hh = hhMap.get(v.hhId) || {};
        return {
          id: v.id,
          source: "live",
          ward: "Ward 4",
          workerName: isEn
            ? "Sunita Mohanty (Ward 4 · Live)"
            : "ସୁନୀତା ମହାନ୍ତି (Ward 4 · Live)",
          hhId: v.hhId,
          householdName: hh.headName || v.hhId,
          sahi: hh.sahi || "—",
          memberName: v.memberName || "—",
          severity: v.flagSeverity,
          badgeOdia:
            v.flagSeverity === "red"
              ? isEn
                ? "Refer"
                : "ରେଫର୍ କରନ୍ତୁ"
              : isEn
              ? "Check"
              : "ଯାଞ୍ଚ କରନ୍ତୁ",
          titleOdia: isEn
            ? v.enAlertTitle || `${hh.headName || v.hhId} · ${v.flagLabel || v.summary}`
            : v.odiaAlertTitle || `${hh.headOdia || v.hhId} · ${v.flagLabel || v.summary}`,
          detailEn: `${v.summary} · ${formatDateDisplay(v)}`,
          dateIso: formatIsoDate(v),
          weightKg: v.weightKg !== null && v.weightKg !== undefined ? v.weightKg : "",
          muacCm: v.muacCm !== null && v.muacCm !== undefined ? v.muacCm : "",
          immAnc: [v.immunisation, v.ancInfo].filter(Boolean).join(" | ") || "—",
          reviewed: Boolean(v.supervisorReviewed),
          anmNotifiedAt: v.anmNotifiedAt || null
        };
      });

    // Combine live Ward 4 alerts with seeded Ward 2 & Ward 5 alerts
    const seededLocalized = state.seededBlock.alerts.map((a) =>
      isEn
        ? Object.assign({}, a, {
            badgeOdia: a.severity === "red" ? "Refer" : "Check",
            titleOdia: `${a.householdName} (${a.memberName}) · ${a.detailEn}`,
            workerName:
              (a.workerNamePair && a.workerNamePair.en) ||
              (a.ward === "Ward 2"
                ? "Minati Das (Ward 2)"
                : a.ward === "Ward 5"
                ? "Pratima Sahu (Ward 5)"
                : a.workerName)
          })
        : a
    );
    const combined = [...liveWard4Alerts, ...seededLocalized];
    combined.sort((a, b) => {
      if (a.reviewed !== b.reviewed) return a.reviewed ? 1 : -1;
      if (a.severity !== b.severity) return a.severity === "red" ? -1 : 1;
      return 0;
    });
    return combined;
  }

  function renderSupervisorDashboard() {
    const isEn = state.lang === "en";
    const sunitaToday = getTodayConfirmedVisits();
    const sunitaEntered = sunitaToday.filter((v) => v.portalEntered).length;
    const seededWorkers = state.seededBlock.workers;
    const seededVisitsToday = seededWorkers.reduce((s, w) => s + w.visitsToday, 0);
    const seededEnteredToday = seededWorkers.reduce(
      (s, w) => s + w.portalEnteredToday,
      0
    );

    const allAlerts = collectLiveSupervisorAlerts();
    const openAlertsCount = allAlerts.filter((a) => !a.reviewed).length;

    const totalVisitsToday = sunitaToday.length + seededVisitsToday;
    const totalEnteredToday = sunitaEntered + seededEnteredToday;

    // 4 Flat KPI Cards
    el("sup-kpi-workers").textContent = "3 / 3";
    el("sup-kpi-visits").textContent = String(totalVisitsToday);
    el("sup-kpi-visits-sub").textContent =
      `Ward 4 live (${sunitaToday.length}) + ${seededVisitsToday} seeded`;
    el("sup-kpi-alerts").textContent = String(openAlertsCount);
    el("sup-kpi-alerts-sub").textContent = `${allAlerts.length} total flagged`;
    el("sup-kpi-portal").textContent = `${totalEnteredToday} / ${totalVisitsToday}`;

    // Priority Referral & Alert Queue
    const alertsEl = el("sup-alerts-list");
    if (allAlerts.length === 0) {
      alertsEl.innerHTML = `<div class="no-changes-row" lang="${isEn ? "en" : "or"}">${isEn ? "No high-risk alerts right now." : "କୌଣସି ଜରୁରୀ ଆଲର୍ଟ ନାହିଁ।"}</div>`;
    } else {
      alertsEl.innerHTML = allAlerts
        .map((a) => {
          const rowCls = a.reviewed
            ? "alert-reviewed"
            : a.severity === "red"
            ? "alert-red"
            : "alert-amber";
          const tagCls = a.severity === "red" ? "status-red" : "status-amber";
          const tagIcon = a.severity === "red" ? iconSvg("flag") : iconSvg("warn");
          const btnCls = a.reviewed ? "btn-secondary btn-compact" : "btn-primary btn-compact";
          const btnTxt = isEn
            ? a.reviewed
              ? "Reviewed ✓"
              : "Mark Reviewed ✓"
            : a.reviewed
            ? "ଫଲୋ-ଅପ୍ ସରିଛି ✓"
            : "ଫଲୋ-ଅପ୍ ହେଲା ✓ (Reviewed)";
          const anmNotifiedBadge = a.anmNotifiedAt
            ? `<span class="anm-notified-pill" lang="${isEn ? "en" : "or"}">${iconSvg("tick")}<span>${isEn ? "ANM Notified ✓" : "ANMଙ୍କୁ ଖବର ଦିଆଗଲା ✓"}</span></span>`
            : "";
          return `
            <div class="sup-alert-row ${rowCls}">
              <div class="sup-alert-body">
                <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
                  <span class="status-tag ${tagCls}">${tagIcon}<span lang="${isEn ? "en" : "or"}">${escapeHtml(a.badgeOdia)}</span></span>
                  ${anmNotifiedBadge}
                </div>
                <div class="sup-alert-title" lang="${isEn ? "en" : "or"}">${escapeHtml(a.titleOdia)}</div>
                <div class="sup-alert-meta">${escapeHtml(a.workerName)} · ${escapeHtml(a.hhId)} · ${escapeHtml(a.detailEn)}</div>
              </div>
              <button
                type="button"
                class="${btnCls}"
                data-review-alert="${escapeHtml(a.id)}"
                data-review-source="${escapeHtml(a.source)}"
              >
                <span lang="${isEn ? "en" : "or"}">${btnTxt}</span>
              </button>
            </div>
          `;
        })
        .join("");

      alertsEl.querySelectorAll("[data-review-alert]").forEach((btn) => {
        btn.addEventListener("click", () => {
          toggleSupervisorAlertReviewed(
            btn.getAttribute("data-review-alert"),
            btn.getAttribute("data-review-source")
          );
        });
      });
    }

    // Worker Activity Register
    const sunitaOpenAlerts = allAlerts.filter(
      (a) => a.ward === "Ward 4" && !a.reviewed
    ).length;
    const w2Alerts = allAlerts.filter(
      (a) => a.ward === "Ward 2" && !a.reviewed
    ).length;
    const w5Alerts = allAlerts.filter(
      (a) => a.ward === "Ward 5" && !a.reviewed
    ).length;

    const workerRows = [
      {
        name: isEn ? "Sunita Mohanty" : "ସୁନୀତା ମହାନ୍ତି (Sunita Mohanty)",
        ward: "Ward 4 · Live",
        visits: sunitaToday.length,
        portal: `${sunitaEntered} / ${sunitaToday.length}`,
        alerts: sunitaOpenAlerts
      },
      {
        name: isEn ? "Minati Das" : "ମିନତୀ ଦାସ (Minati Das)",
        ward: "Ward 2 · Seeded",
        visits: seededWorkers[0].visitsToday,
        portal: `${seededWorkers[0].portalEnteredToday} / ${seededWorkers[0].visitsToday}`,
        alerts: w2Alerts
      },
      {
        name: isEn ? "Pratima Sahu" : "ପ୍ରତିମା ସାହୁ (Pratima Sahu)",
        ward: "Ward 5 · Seeded",
        visits: seededWorkers[1].visitsToday,
        portal: `${seededWorkers[1].portalEnteredToday} / ${seededWorkers[1].visitsToday}`,
        alerts: w5Alerts
      }
    ];

    el("sup-workers-tbody").innerHTML = workerRows
      .map(
        (w) => `
        <tr>
          <td lang="${isEn ? "en" : "or"}"><strong>${escapeHtml(w.name)}</strong></td>
          <td>${escapeHtml(w.ward)}</td>
          <td>${escapeHtml(w.visits)}</td>
          <td>${escapeHtml(w.portal)}</td>
          <td>${escapeHtml(w.alerts)}</td>
        </tr>
      `
      )
      .join("");

    // Block export privacy buttons
    el("block-mask-include").classList.toggle("active", !state.blockMaskNames);
    el("block-mask-include").setAttribute(
      "aria-checked",
      String(!state.blockMaskNames)
    );
    el("block-mask-hhid").classList.toggle("active", state.blockMaskNames);
    el("block-mask-hhid").setAttribute(
      "aria-checked",
      String(state.blockMaskNames)
    );
  }

  async function toggleSupervisorAlertReviewed(alertId, source) {
    if (source === "live") {
      const visit = state.visits.find((v) => v.id === alertId);
      if (visit) {
        visit.supervisorReviewed = !visit.supervisorReviewed;
        await dbPut("visits", visit);
        await refreshDataFromDB();
      }
    } else {
      const seeded = state.seededBlock.alerts.find((a) => a.id === alertId);
      if (seeded) {
        seeded.reviewed = !seeded.reviewed;
      }
    }
    renderSupervisorDashboard();
  }

  function buildConsolidatedBlockRows(mask) {
    const ward4Rows = buildWardRegisterRows(mask);
    const seededRows = state.seededBlock.alerts.map((a) => ({
      Date: a.dateIso,
      Ward: a.ward,
      "HH-ID": a.hhId,
      Household: mask ? a.hhId : a.householdName,
      Sahi: a.sahi,
      Member: mask ? `${a.hhId} member` : a.memberName,
      "Weight (kg)": a.weightKg,
      "MUAC (cm)": a.muacCm,
      "Immunisation / ANC": a.immAnc,
      "Flag / Note": a.detailEn
    }));
    return [...seededRows, ...ward4Rows];
  }

  // =========================================================================
  // VISIBILITYCHANGE PARTIAL CLIP SAVE & PWA REGISTRATION
  // =========================================================================

  function bindVisibilityPersistence() {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        const nextBucket = getCurrentTimeBucket();
        if (nextBucket !== state.lastTimeBucket) {
          state.lastTimeBucket = nextBucket;
          state.greetingKey = nextBucket;
          renderWorkerGreeting();
        }
      }
      if (document.hidden && state.isRecording) {
        let partialBlob = state.recordingBlob;
        if (!partialBlob && state.activeMediaChunks.length > 0) {
          partialBlob = new Blob(state.activeMediaChunks, {
            type: "audio/webm"
          });
        }
        if (partialBlob) {
          const partialRec = createPendingQueueRecord({
            status: "queued_offline",
            captureType: "audio",
            mimeType: partialBlob.type || "audio/webm;codecs=opus",
            durationSec: Math.max(1, MAX_RECORD_SECONDS - state.recordSecondsLeft),
            audioBlob: partialBlob,
            photoBlob: null,
            isSimulatedAudio: Boolean(state.recordingSampleKey),
            rawTranscript:
              state.liveRecognizedText ||
              (DEMO_SAMPLES[state.recordingSampleKey] &&
                DEMO_SAMPLES[state.recordingSampleKey].text) ||
              ""
          });
          dbPut("pendingQueue", partialRec).catch(() => {});
        }
        releaseWakeLock();
      }
    });
  }

  function initPWA() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      el("pwa-install-btn").classList.remove("hidden");
    });
    window.addEventListener("appinstalled", () => {
      state.deferredInstallPrompt = null;
      el("pwa-install-btn").classList.add("hidden");
    });
    el("pwa-install-btn").addEventListener("click", async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      try {
        await state.deferredInstallPrompt.userChoice;
      } catch (_e) {}
      state.deferredInstallPrompt = null;
      el("pwa-install-btn").classList.add("hidden");
    });
  }

  // =========================================================================
  // EVENT WIRING & INITIALIZATION
  // =========================================================================

  function bindEvents() {
    // Asymmetric Language Toggle (ଓଡ଼ିଆ | EN)
    el("lang-btn-or").addEventListener("click", () => setLanguage("or"));
    el("lang-btn-en").addEventListener("click", () => setLanguage("en"));

    // Bottom nav
    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    // Privacy bottom sheet (with header capsule active highlight)
    el("privacy-btn").addEventListener("click", openPrivacySheet);
    el("privacy-close-btn").addEventListener("click", closePrivacySheet);
    el("privacy-sheet").addEventListener("click", (e) => {
      if (e.target === el("privacy-sheet")) {
        closePrivacySheet();
      }
    });

    // Slide-up Demo & Role Drawer (with spring animation)
    el("demo-drawer-btn").addEventListener("click", openDemoDrawer);
    el("demo-close-btn").addEventListener("click", closeDemoDrawer);
    el("demo-sheet").addEventListener("click", (e) => {
      if (e.target === el("demo-sheet")) {
        closeDemoDrawer();
      }
    });

    // Role Switcher inside Demo Drawer + Supervisor return link
    el("role-btn-asha").addEventListener("click", () => {
      closeDemoDrawer();
      switchRole("asha");
    });
    el("role-btn-supervisor").addEventListener("click", () => {
      closeDemoDrawer();
      switchRole("supervisor");
    });
    el("return-to-asha-btn").addEventListener("click", () => {
      switchRole("asha");
    });

    // Demo Samples inside Drawer
    document.querySelectorAll(".drawer-sample-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        runDemoSample(btn.getAttribute("data-sample"));
      });
    });

    // Field Condition Toggles inside Drawer
    el("toggle-offline").addEventListener("change", (e) => {
      handleOfflineToggleChange(e.target.checked);
    });
    el("toggle-midway").addEventListener("change", (e) => {
      state.simMidway = e.target.checked;
      saveFlag(LS_KEYS.simMidway, state.simMidway);
      renderRecordTab();
    });

    window.addEventListener("online", async () => {
      if (!state.simOffline) {
        await processQueuedOfflineToPendingReview();
      } else {
        renderHeaderAndDrawer();
      }
    });
    window.addEventListener("offline", () => {
      renderHeaderAndDrawer();
      if (state.role === "asha" && state.activeTab === "record") {
        renderRecordTab();
      }
    });

    // Option B: Slim Amber Offline Dock "Review →" jump directly to Pending Review Tray
    const dockReviewBtn = el("offline-dock-review-btn");
    if (dockReviewBtn) {
      dockReviewBtn.addEventListener("click", async () => {
        if (!state.simOffline && navigator.onLine) {
          await processQueuedOfflineToPendingReview();
        }
        if (state.role !== "asha") switchRole("asha");
        state.selectedHhId = null;
        switchTab("record");
        requestAnimationFrame(() => {
          const tray = el("pending-review-tray");
          if (tray && !tray.classList.contains("hidden") && tray.scrollIntoView) {
            tray.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      });
    }

    // Module N3: Mamata Diwas & Session Due-List Sheet controls
    const mamataOpenBtn = el("mamata-sheet-open-btn");
    if (mamataOpenBtn) mamataOpenBtn.addEventListener("click", openMamataSheet);
    const mamataCloseBtn = el("mamata-close-btn");
    if (mamataCloseBtn) mamataCloseBtn.addEventListener("click", closeMamataSheet);
    const mamataSheet = el("mamata-sheet");
    if (mamataSheet) {
      mamataSheet.addEventListener("click", (e) => {
        if (e.target === mamataSheet) closeMamataSheet();
      });
    }
    const mamataListenBtn = el("mamata-listen-btn");
    if (mamataListenBtn) mamataListenBtn.addEventListener("click", speakMamataSheetList);
    const mamataExportBtn = el("mamata-export-btn");
    if (mamataExportBtn) mamataExportBtn.addEventListener("click", exportMamataSheetXlsx);

    // Module B1: Clear pre-anchored house context pill
    el("active-context-clear-btn").addEventListener(
      "click",
      clearActiveHouseContext
    );

    // Module B2: Offline Household Anchor Card controls
    el("offline-anchor-search").addEventListener("input", (e) => {
      state.offlineAnchorSearch = e.target.value;
      renderOfflineAnchorCard();
    });
    el("offline-anchor-skip-btn").addEventListener("click", () => {
      state.activeOfflineAnchorId = null;
      state.offlineAnchorSearch = "";
      renderRecordTab();
    });
    el("offline-anchor-done-btn").addEventListener("click", () => {
      state.activeOfflineAnchorId = null;
      state.offlineAnchorSearch = "";
      renderRecordTab();
    });

    // Reset Demo Data & Exit Demo Mode inside Drawer
    el("reset-demo-btn").addEventListener("click", () => {
      renderDemoDrawerCopy();
      el("reset-confirm-bar").classList.remove("hidden");
    });
    el("exit-demo-btn").addEventListener("click", exitDemoMode);
    el("reset-confirm-no").addEventListener("click", () => {
      el("reset-confirm-bar").classList.add("hidden");
    });
    el("reset-confirm-yes").addEventListener("click", async () => {
      el("reset-confirm-bar").classList.add("hidden");
      state.demoSessionActive = false;
      setDemoSessionStorage(false);
      closeDemoDrawer();
      retractDemoCobrand();
      syncDemoPillState();
      closeAnmHandoverSheet();
      closeMamataSheet();
      cleanupDraftAudio();
      resetDiscardConfirm();
      await seedDatabaseIfEmpty(true);
      state.seededBlock = buildSeededBlockData();
      state.activeDraft = null;
      state.activeHouseContext = null;
      state.activeOfflineAnchorId = null;
      state.offlineAnchorSearch = "";
      state.lastSavedVisit = null;
      state.pendingDisambig = null;
      state.lastUndoRecord = null;
      state.selectedHhId = null;
      state.portalQueueIndex = 0;
      state.simOffline = false;
      state.simMidway = false;
      state.offlineTriageSession = null;
      state.mamataFilter = "all";
      state.mamataRemindedMap = {};
      try {
        localStorage.removeItem(LS_KEYS.mamataReminded);
      } catch (_e) {}
      saveFlag(LS_KEYS.simOffline, false);
      saveFlag(LS_KEYS.simMidway, false);
      setHeardBoxState("idle");
      await refreshDataFromDB();
      renderRoleViews();
    });

    // Hero 96px Record button
    el("record-btn").addEventListener("click", handleMainRecordToggle);

    // Priority visits Listen button
    el("listen-priority-btn").addEventListener("click", speakPriorityMorningBrief);

    // Dual Fallback Card (Text + Paper Note Photo)
    el("open-fallback-btn").addEventListener("click", () => {
      openFallbackCard("text", "manual");
    });
    el("fallback-close-btn").addEventListener("click", () => {
      el("fallback-card").classList.add("hidden");
    });
    el("fallback-tab-text").addEventListener("click", () => {
      switchFallbackMode("text");
    });
    el("fallback-tab-photo").addEventListener("click", () => {
      switchFallbackMode("photo");
    });

    el("type-panel").addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = el("type-input").value.trim();
      if (!val) {
        el("type-error").textContent =
          state.lang === "en"
            ? "Please enter visit details before checking."
            : "ଦୟାକରି ଭେଟ ବିଷୟରେ କିଛି ଲେଖନ୍ତୁ।";
        el("type-error").classList.remove("hidden");
        return;
      }
      el("type-error").classList.add("hidden");
      el("fallback-card").classList.add("hidden");

      const locHint = getSimulatedLocationHint(state.simMidway);
      if (state.simOffline || !navigator.onLine) {
        setHeardBoxState("offline_saved", {
          textOr: "ଅଫ୍‌ଲାଇନ୍ ସେଭ୍ ହେଲା · ତଳେ ଘର ବାଛନ୍ତୁ",
          textEn: "Saved offline · Tag household below"
        });
        const typedRec = createPendingQueueRecord({
          status: "queued_offline",
          captureType: "audio",
          mimeType: "audio/wav",
          durationSec: 1,
          audioBlob: createDemoAudioBlob(val),
          photoBlob: null,
          isSimulatedAudio: true,
          rawTranscript: val
        });
        await dbPut("pendingQueue", typedRec);
        await refreshDataFromDB();
        state.activeOfflineAnchorId = typedRec.id;
        state.offlineAnchorSearch = "";
        state.activeHouseContext = null;
        renderHeaderAndDrawer();
        renderRecordTab();
        return;
      }

      setHeardBoxState("transcript", { raw: val });
      await processTranscriptToReview(val, null, locHint);
    });

    // Paper Note Photo compression (<canvas> max 1024px, JPEG 0.75)
    el("paper-photo-input").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const compressed = await compressPaperNotePhoto(file);
        const sizeKb = Math.max(1, Math.round(compressed.blob.size / 1024));
        state.pendingPhotoCapture = {
          blob: compressed.blob,
          dataUrl: compressed.dataUrl,
          width: compressed.width,
          height: compressed.height,
          sizeKb
        };
        el("photo-preview-img").src = compressed.dataUrl;
        el("photo-preview-meta").textContent =
          `Compressed JPEG (${compressed.width}×${compressed.height} · ~${sizeKb} KB) · Stored locally until Save`;
        el("photo-preview-wrap").classList.remove("hidden");
      } catch (_err) {
        el("photo-preview-meta").textContent = "Could not load image file.";
        el("photo-preview-wrap").classList.remove("hidden");
      }
    });

    el("photo-continue-btn").addEventListener("click", async () => {
      if (!state.pendingPhotoCapture) return;
      const hhId = el("photo-hh-select").value;
      const hh = state.households.find((h) => h.hhId === hhId);
      if (!hh) return;

      const isOfflineNow = state.simOffline || !navigator.onLine;
      const photoRec = createPendingQueueRecord({
        status: isOfflineNow ? "queued_offline" : "pending_review",
        captureType: "photo",
        mimeType: "image/jpeg",
        durationSec: 1,
        audioBlob: null,
        photoBlob: state.pendingPhotoCapture.blob,
        isSimulatedAudio: false,
        rawTranscript: "",
        anchoredHouseholdId: hh.hhId
      });
      const photoQueueId = photoRec.id;
      await dbPut("pendingQueue", photoRec);

      if (isOfflineNow) {
        state.pendingPhotoCapture = null;
        el("photo-preview-wrap").classList.add("hidden");
        el("paper-photo-input").value = "";
        el("fallback-card").classList.add("hidden");
        state.activeOfflineAnchorId = photoQueueId;
        state.offlineAnchorSearch = "";
        state.activeHouseContext = null;
        await refreshDataFromDB();
        renderHeaderAndDrawer();
        renderRecordTab();
        return;
      }

      await extractFromCapture(state.pendingPhotoCapture.blob, "image", {
        wardHouseholds: state.households,
        text: hh.headName
      });
      await refreshDataFromDB();

      const photoInfo = {
        queueId: photoQueueId,
        dataUrl: state.pendingPhotoCapture.dataUrl
      };
      state.pendingPhotoCapture = null;
      el("photo-preview-wrap").classList.add("hidden");
      el("paper-photo-input").value = "";
      el("fallback-card").classList.add("hidden");

      openDraftForHousehold(
        hh,
        "",
        null,
        `${hh.headOdia} · ${hh.sahiOdia} (ଖାତା ଫଟୋ · ${hh.hhId})`,
        photoInfo
      );
    });

    // Queue Review button & Disambiguation Replay
    el("queue-review-btn").addEventListener("click", reviewNextQueuedVisit);
    el("disambig-replay-btn").addEventListener("click", () => {
      if (state.pendingDisambig) {
        speakText(
          state.lang === "en"
            ? state.pendingDisambig.promptEn
            : state.pendingDisambig.promptOdia,
          state.lang === "en" ? "en-IN" : "or-IN"
        );
      }
    });

    // Ward Search & Sahi Filter
    el("ward-search").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderHouseholdList();
    });
    document.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sahiFilter = btn.getAttribute("data-sahi");
        document
          .querySelectorAll(".filter-btn")
          .forEach((b) => b.classList.toggle("active", b === btn));
        renderHouseholdList();
      });
    });

    // Household Card & Verification Controls
    el("back-to-ward-btn").addEventListener("click", () => {
      cleanupDraftAudio();
      state.selectedHhId = null;
      renderWardTab();
    });
    el("subtab-confirm").addEventListener("click", () => {
      state.activeSubtab = "confirm";
      renderHouseholdCard();
    });
    el("subtab-history").addEventListener("click", () => {
      cleanupDraftAudio();
      state.activeSubtab = "history";
      renderHouseholdCard();
    });
    el("empty-record-btn").addEventListener("click", () => {
      switchTab("record");
    });
    el("draft-audio-toggle-btn").addEventListener(
      "click",
      toggleDraftAudioPlayback
    );
    el("draft-photo-expand-btn").addEventListener("click", () => {
      const fullImg = el("draft-photo-full");
      const expBtn = el("draft-photo-expand-btn");
      const expLbl = el("draft-photo-expand-label");
      if (!fullImg) return;
      const isNowVisible = fullImg.classList.toggle("hidden") === false;
      if (expBtn) expBtn.setAttribute("aria-expanded", String(isNowVisible));
      if (expLbl) {
        expLbl.textContent =
          state.lang === "en"
            ? isNowVisible
              ? "Hide Paper Note"
              : "View Paper Note"
            : isNowVisible
            ? "ଫଟୋ ଲୁଚାନ୍ତୁ"
            : "ଖାତା ଫଟୋ ଦେଖନ୍ତୁ";
      }
    });
    el("replay-confirm-speech-btn").addEventListener("click", () => {
      if (!state.activeDraft) return;
      const hh = state.households.find((h) => h.hhId === state.activeDraft.hhId);
      if (!hh) return;
      const summary = buildSpokenVerificationSummary(
        hh,
        state.activeDraft.parsed.changes,
        state.lang
      );
      speakText(
        summary,
        state.lang === "en" ? "en-IN" : "or-IN",
        "confirm-voice-note"
      );
    });
    el("confirm-reply-chip").addEventListener("click", () => saveActiveDraft(false));
    el("record-again-btn").addEventListener("click", () => {
      cleanupDraftAudio();
      resetDiscardConfirm();
      state.activeDraft = null;
      switchTab("record");
    });
    el("recheck-next-visit-btn").addEventListener(
      "click",
      scheduleRecheckNextVisit
    );
    el("discard-draft-btn").addEventListener("click", handleDiscardButtonClick);

    // Option 4A: Offline Queue Triage navigation buttons
    const offlineBackBtn = el("offline-queue-back-btn");
    if (offlineBackBtn) {
      offlineBackBtn.addEventListener("click", () => {
        cleanupDraftAudio();
        resetDiscardConfirm();
        state.activeDraft = null;
        state.selectedHhId = null;
        switchTab("record");
        requestAnimationFrame(() => {
          const tray = el("pending-review-tray");
          if (tray && !tray.classList.contains("hidden") && tray.scrollIntoView) {
            tray.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      });
    }
    const nextQueueReviewBtn = el("next-queue-review-btn");
    if (nextQueueReviewBtn) {
      nextQueueReviewBtn.addEventListener("click", async () => {
        const nextPending = state.pendingQueue.find(
          (q) => q.status === "pending_review"
        );
        if (nextPending) {
          await openPendingReviewItem(nextPending.id);
        }
      });
    }
    const nextQueueListBtn = el("next-queue-list-btn");
    if (nextQueueListBtn) {
      nextQueueListBtn.addEventListener("click", () => {
        state.selectedHhId = null;
        switchTab("record");
        requestAnimationFrame(() => {
          const tray = el("pending-review-tray");
          if (tray && !tray.classList.contains("hidden") && tray.scrollIntoView) {
            tray.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      });
    }
    const queueDoneRecordBtn = el("queue-done-record-btn");
    if (queueDoneRecordBtn) {
      queueDoneRecordBtn.addEventListener("click", () => {
        state.offlineTriageSession = null;
        state.lastSavedVisit = null;
        state.selectedHhId = null;
        switchTab("record");
      });
    }
    el("save-anyway-btn").addEventListener("click", () => {
      el("save-anyway-confirm-row").classList.remove("hidden");
    });
    el("save-anyway-confirm-yes").addEventListener("click", () => {
      el("save-anyway-confirm-row").classList.add("hidden");
      saveActiveDraft(true);
    });
    el("save-anyway-confirm-no").addEventListener("click", () => {
      el("save-anyway-confirm-row").classList.add("hidden");
    });
    el("undo-save-btn").addEventListener("click", undoLastSave);

    // Numeric Keypad
    el("keypad-grid").addEventListener("click", (e) => {
      const btn = e.target.closest(".keypad-key");
      if (!btn) return;
      handleKeypadPress(btn.getAttribute("data-key"));
    });
    el("keypad-clear-btn").addEventListener("click", () => {
      if (!state.keypadTarget) return;
      state.keypadTarget.valueStr = "0";
      el("keypad-display").textContent = "0";
    });
    el("keypad-cancel-btn").addEventListener("click", closeKeypad);
    el("keypad-apply-btn").addEventListener("click", applyKeypadValue);
    el("keypad-sheet").addEventListener("click", (e) => {
      if (e.target === el("keypad-sheet")) closeKeypad();
    });

    // Guided Portal Form-Filler Queue & Ward Export
    el("portal-prev-btn").addEventListener("click", () => {
      const q = getPortalQueueVisits();
      if (q.length <= 1) return;
      state.portalQueueIndex = (state.portalQueueIndex - 1 + q.length) % q.length;
      renderGuidedPortalHelper();
    });
    el("portal-next-btn").addEventListener("click", () => {
      const q = getPortalQueueVisits();
      if (q.length <= 1) return;
      state.portalQueueIndex = (state.portalQueueIndex + 1) % q.length;
      renderGuidedPortalHelper();
    });
    el("mark-portal-entered-btn").addEventListener(
      "click",
      togglePortalEnteredCurrent
    );

    el("mask-opt-include").addEventListener("click", () => {
      state.maskNames = false;
      saveFlag(LS_KEYS.maskNames, false);
      renderWardExportControls();
    });
    el("mask-opt-mask").addEventListener("click", () => {
      state.maskNames = true;
      saveFlag(LS_KEYS.maskNames, true);
      renderWardExportControls();
    });
    el("download-xlsx-btn").addEventListener("click", () => {
      const rows = buildWardRegisterRows(state.maskNames);
      const mamataRows = buildMamataExportRows(state.maskNames);
      exportRowsToXlsx(
        rows,
        "Ward4_Register",
        "KathaBarta_Ward4",
        state.maskNames,
        "export-status-msg",
        [{ name: "Mamata_Diwas_Due_List", rows: mamataRows }]
      );
    });
    el("preview-register-btn").addEventListener("click", () => {
      const rows = buildWardRegisterRows(state.maskNames);
      const subtitle = state.maskNames
        ? `Ward 4, Khordha · ${rows.length} rows · Names masked as HH-ID`
        : `Ward 4, Khordha · ${rows.length} rows · Household names included`;
      openRegisterPreviewModal(
        rows,
        state.lang === "en" ? "Ward 4 Register" : "ୱାର୍ଡ ୪ ରେଜିଷ୍ଟର",
        subtitle
      );
    });

    // Supervisor Block Export Controls
    el("block-mask-include").addEventListener("click", () => {
      state.blockMaskNames = false;
      saveFlag(LS_KEYS.blockMaskNames, false);
      renderSupervisorDashboard();
    });
    el("block-mask-hhid").addEventListener("click", () => {
      state.blockMaskNames = true;
      saveFlag(LS_KEYS.blockMaskNames, true);
      renderSupervisorDashboard();
    });
    el("download-block-xlsx-btn").addEventListener("click", () => {
      const rows = buildConsolidatedBlockRows(state.blockMaskNames);
      exportRowsToXlsx(
        rows,
        "Khordha_Block_Register",
        "KathaBarta_KhordhaBlock",
        state.blockMaskNames,
        "block-export-status"
      );
    });
    el("preview-block-register-btn").addEventListener("click", () => {
      const rows = buildConsolidatedBlockRows(state.blockMaskNames);
      const subtitle = state.blockMaskNames
        ? `Khordha Block (Wards 2, 4, 5) · ${rows.length} rows · Names masked as HH-ID`
        : `Khordha Block (Wards 2, 4, 5) · ${rows.length} rows · Household names included`;
      openRegisterPreviewModal(
        rows,
        state.lang === "en" ? "Khordha Block Register" : "ଖୋର୍ଦ୍ଧା ବ୍ଲକ୍ ରେଜିଷ୍ଟର",
        subtitle
      );
    });

    // Register Preview Modal close
    el("register-close-btn").addEventListener("click", () => {
      el("register-modal").classList.add("hidden");
    });
    el("register-modal").addEventListener("click", (e) => {
      if (e.target === el("register-modal")) {
        el("register-modal").classList.add("hidden");
      }
    });

    // Module A2: ANM Referral Handoff Sheet Controls
    el("anm-close-btn").addEventListener("click", closeAnmHandoverSheet);
    el("anm-sheet").addEventListener("click", (e) => {
      if (e.target === el("anm-sheet")) closeAnmHandoverSheet();
    });
    el("anm-share-btn").addEventListener("click", async () => {
      const target = state.activeAnmTarget;
      if (!target || state.isSharingAnm) return;
      const slipText = target.slipText;
      const title =
        state.lang === "en"
          ? "KathaBarta Referral Alert"
          : "କଥାବାର୍ତ୍ତା ରେଫରାଲ୍ ସୂଚନା";
      state.isSharingAnm = true;
      try {
        // Call navigator.share synchronously before any await to preserve user-activation gesture
        await navigator.share({ title, text: slipText });
        await markVisitAnmNotified(target.visitId);
        closeAnmHandoverSheet();
      } catch (err) {
        if (!err || err.name !== "AbortError") {
          await copyTextWithFallback(slipText);
          await markVisitAnmNotified(target.visitId);
          showAppToast(
            state.lang === "en"
              ? "Slip copied · ANM notified"
              : "ସ୍ଲିପ୍ କପି ହେଲା · ANMଙ୍କୁ ଖବର ଦିଆଗଲା"
          );
        }
      } finally {
        state.isSharingAnm = false;
      }
    });
    el("anm-sms-link").addEventListener("click", () => {
      const target = state.activeAnmTarget;
      if (target) {
        markVisitAnmNotified(target.visitId);
      }
    });
    el("anm-copy-btn").addEventListener("click", async () => {
      const target = state.activeAnmTarget;
      if (!target) return;
      await copyTextWithFallback(target.slipText);
      const copyLbl = el("anm-copy-label");
      if (copyLbl) {
        copyLbl.textContent = state.lang === "en" ? "Copied ✓" : "କପି ହେଲା ✓";
      }
      await markVisitAnmNotified(target.visitId);
      showAppToast(
        state.lang === "en"
          ? "Referral slip copied"
          : "ରେଫରାଲ୍ ସ୍ଲିପ୍ କପି ହେଲା"
      );
    });

    // Escape closes active dialog/sheet
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closePrivacySheet();
        closeDemoDrawer();
        closeAnmHandoverSheet();
        closeMamataSheet();
        el("register-modal").classList.add("hidden");
        closeKeypad();
      }
    });
  }

  async function init() {
    loadFlags();
    const initialGreeting = pickInitialGreeting();
    state.lastTimeBucket = initialGreeting.bucket;
    state.greetingKey = initialGreeting.greetingKey;
    state.demoSessionActive = loadDemoSessionFlag();

    await seedDatabaseIfEmpty(false);
    await refreshDataFromDB();
    bindEvents();
    bindVisibilityPersistence();
    initPWA();
    setHeardBoxState("idle");
    if (state.demoSessionActive) {
      activateDemoCobrand(false);
    }
    syncDemoPillState();
    applyStaticTranslations();
    renderRoleViews();
  }

  if (typeof window !== "undefined") {
    window.__KATHABARTA_CORE__ = {
      CONFIG,
      STATE_SESSION_PROFILES,
      getActiveStateProfile,
      IDLE_SPEAKING_CUES,
      WORKER_TIMEOUT_MS,
      MAX_RECORD_SECONDS,
      CLINICAL_RULES,
      DEMO_SAMPLES,
      getCurrentTimeBucket,
      pickInitialGreeting,
      fromOdiaDigits,
      toOdiaDigits,
      formatCardNumber,
      tName,
      pickSupportedAudioMimeType,
      selectCandidateHouseholds,
      transcribe,
      extractFromCapture,
      buildSeedData,
      buildMamataDueRows,
      scrubSensitiveIds,
      applySelfCorrection,
      parseNumberExpression,
      getPriorMetricFromHistory,
      evaluateMetricFlags,
      matchHousehold,
      parseVisitForHousehold,
      buildCaption,
      buildSpokenVerificationSummary,
      buildAnmReferralSlip,
      buildHouseholdSnapshot,
      speakText,
      getLocationHint
    };
    document.addEventListener("DOMContentLoaded", init);
  }
})();
