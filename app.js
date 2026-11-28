const CONFIG = { WORKER_URL: "" };

(function () {
  "use strict";

  // =========================================================================
  // CONSTANTS & DEMO SAMPLES
  // =========================================================================

  const DB_NAME = "KathaBartaWard4DB";
  const DB_VERSION = 1;

  // Approximate Ward 4, Khordha reference coordinates (used only in memory to
  // compute nearest hamlet and 5 km boundary; raw coordinates are never stored).
  const WARD4_CENTRE = { lat: 20.1824, lng: 85.6164 };
  const SAHI_POINTS = [
    { name: "Upar Sahi", odia: "ଉପର ସାହି", lat: 20.1836, lng: 85.6152 },
    { name: "Tala Sahi", odia: "ତଳ ସାହି", lat: 20.1811, lng: 85.6178 }
  ];

  const DEMO_SAMPLES = {
    v1: {
      key: "v1",
      lang: "or-IN",
      text: "Ramesh Balia ghara, Upar Sahi. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti."
    },
    v2: {
      key: "v2",
      lang: "or-IN",
      text: "Tala Sahi, Sabita Nayak ghara. Pinky ra ojana chha kilo… na na, chha point dui kilo."
    },
    v3: {
      key: "v3",
      lang: "or-IN",
      text: "ଉପର ସାହି, ବିଜୟ ପ୍ରଧାନ ଘର। ପୂଜାର ଓଜନ ଦଶ କିଲୋ, ବାହୁର ମାପ ତିରିଶ ସେଣ୍ଟିମିଟର।"
    },
    rameshNoSahi: {
      key: "rameshNoSahi",
      lang: "or-IN",
      text: "Ramesh Balia ghara. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti."
    }
  };

  const LS_KEYS = {
    demoMode: "kb_demoMode",
    simOffline: "kb_simOffline",
    simMidway: "kb_simMidway",
    v1HintDone: "kb_v1HintDone",
    micExplained: "kb_micExplained",
    maskNames: "kb_maskNames"
  };

  // =========================================================================
  // SEED DATASET — WARD 4, KHORDHA (12 HOUSEHOLDS)
  // Dates are stored as daysAgo and converted from today's date at load so
  // visit history never looks stale.
  // =========================================================================

  function buildSeedData() {
    const households = [
      {
        hhId: "HH-UPAR-019",
        headName: "Ramesh Balia",
        headOdia: "ରମେଶ ବଳିଆ",
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        aliases: ["ramesh balia", "ରମେଶ ବଳିଆ", "mamata balia", "mili", "ମିଲି", "rinku", "ରିଙ୍କୁ"],
        summaryNote: "Wife Mamata 5m pregnant (Td-2 & IFA due); Mili 8m (7.9 kg)",
        careReminderEn: "Mamata, 5 months: check Td-2 and IFA tablets",
        careReminderOdia: "ମମତା (୫ ମାସ ଗର୍ଭବତୀ): ଟିଡି-୨ ଟିକା ଓ ଆଇରନ ବଟିକା ଯାଞ୍ଚ କରନ୍ତୁ।",
        members: [
          {
            id: "m-019-1",
            name: "Mamata Balia",
            odia: "ମମତା ବଳିଆ",
            shortName: "Mamata",
            relation: "Wife",
            ageLabel: "25y",
            ageMonths: 300,
            pregnantMonths: 5,
            ancStatus: "Td-1 given; Td-2 and IFA due"
          },
          {
            id: "m-019-2",
            name: "Rinku",
            odia: "ରିଙ୍କୁ",
            shortName: "Rinku",
            relation: "Son",
            ageLabel: "3y",
            ageMonths: 36,
            weightKg: 13.2
          },
          {
            id: "m-019-3",
            name: "Mili",
            odia: "ମିଲି",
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
        headOdia: "ରମେଶ ବଳିଆ",
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        aliases: ["ramesh balia", "ରମେଶ ବଳିଆ", "sabita balia", "bapun", "ବାପୁନ"],
        summaryNote: "Wife Sabita; Bapun 2y (11.4 kg)",
        careReminderEn: "Bapun, 2 years: routine growth check next month",
        careReminderOdia: "ବାପୁନ (୨ ବର୍ଷ): ଆସନ୍ତା ମାସରେ ଓଜନ ମାପ କରନ୍ତୁ।",
        members: [
          {
            id: "m-052-1",
            name: "Sabita Balia",
            odia: "ସବିତା ବଳିଆ",
            shortName: "Sabita",
            relation: "Wife",
            ageLabel: "27y",
            ageMonths: 324
          },
          {
            id: "m-052-2",
            name: "Bapun",
            odia: "ବାପୁନ",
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
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        aliases: ["sabita nayak", "ସବିତା ନାୟକ", "pinky", "ପିଙ୍କି"],
        summaryNote: "Pinky 1y (6.0 kg) · Underweight — watch",
        careReminderEn: "Pinky, 1 year: marked Underweight — watch; share weight with ANM",
        careReminderOdia: "ପିଙ୍କି (୧ ବର୍ଷ): କମ୍ ଓଜନ — ନଜର ରଖନ୍ତୁ ଏବଂ ଏଏନ୍ଏମ୍‌ଙ୍କୁ ଜଣାନ୍ତୁ।",
        members: [
          {
            id: "m-031-1",
            name: "Pinky",
            odia: "ପିଙ୍କି",
            shortName: "Pinky",
            relation: "Daughter",
            ageLabel: "1y",
            ageMonths: 12,
            weightKg: 6.0,
            muacCm: 12.1,
            underweightWatch: true,
            statusNote: "Underweight — watch"
          }
        ]
      },
      {
        hhId: "HH-UPAR-008",
        headName: "Bijay Pradhan",
        headOdia: "ବିଜୟ ପ୍ରଧାନ",
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        aliases: ["bijay pradhan", "ବିଜୟ ପ୍ରଧାନ", "puja", "ପୂଜା"],
        summaryNote: "Puja 2y (9.8 kg, MUAC 13.8 cm)",
        careReminderEn: "Puja, 2 years: continue monthly weight and MUAC check",
        careReminderOdia: "ପୂଜା (୨ ବର୍ଷ): ମାସିକ ଓଜନ ଓ ବାହୁର ମାପ ଜାରି ରଖନ୍ତୁ।",
        members: [
          {
            id: "m-008-1",
            name: "Puja",
            odia: "ପୂଜା",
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
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        aliases: ["mamata behera", "ମମତା ବେହେରା", "newborn", "ନବଜାତ"],
        summaryNote: "Newborn girl, day 6 · Day-7 home visit due",
        careReminderEn: "Mamata Behera's newborn (day 6): Day-7 HBNC home visit due tomorrow",
        careReminderOdia: "ମମତା ବେହେରାଙ୍କ ନବଜାତ ଶିଶୁ (ଦିନ ୬): ଦିନ-୭ ଘର ଭେଟ ବାକି ଅଛି।",
        members: [
          {
            id: "m-023-1",
            name: "Newborn girl",
            odia: "ନବଜାତ କନ୍ୟା",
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
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        aliases: ["kanhei sahu", "କହ୍ନେଇ ସାହୁ", "pratima", "ପ୍ରତିମା"],
        summaryNote: "Wife 8m pregnant · Low Hb noted · Delivery plan at CHC",
        careReminderEn: "Pratima (8 months pregnant): low haemoglobin noted — confirm CHC delivery plan",
        careReminderOdia: "ପ୍ରତିମା (୮ ମାସ ଗର୍ଭବତୀ): ରକ୍ତହୀନତା ଅଛି — ସିଏଚ୍‌ସି ପ୍ରସବ ଯୋଜନା ଯାଞ୍ଚ କରନ୍ତୁ।",
        members: [
          {
            id: "m-011-1",
            name: "Pratima Sahu",
            odia: "ପ୍ରତିମା ସାହୁ",
            shortName: "Pratima",
            relation: "Wife",
            ageLabel: "24y",
            ageMonths: 288,
            pregnantMonths: 8,
            ancStatus: "Low Hb (8.9 g/dL) · Delivery plan at CHC"
          }
        ]
      },
      {
        hhId: "HH-TALA-040",
        headName: "Laxmi Jena",
        headOdia: "ଲକ୍ଷ୍ମୀ ଜେନା",
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        aliases: ["laxmi jena", "ଲକ୍ଷ୍ମୀ ଜେନା", "chintu", "ଚିଣ୍ଟୁ"],
        summaryNote: "Infant 9m · Measles-rubella first dose due",
        careReminderEn: "Infant (9 months): Measles-Rubella (MR-1) first dose due",
        careReminderOdia: "ଶିଶୁ (୯ ମାସ): ମିଳିମିଳା-ରୁବେଲା (ଏମ୍ଆର୍-୧) ପ୍ରଥମ ଟିକା ବାକି ଅଛି।",
        members: [
          {
            id: "m-040-1",
            name: "Infant (Chintu)",
            odia: "ଶିଶୁ (ଚିଣ୍ଟୁ)",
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
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        aliases: ["ghasi swain", "ଘାସି ସ୍ୱାଇଁ", "kausalya"],
        summaryNote: "Elderly couple · No children · Nothing due",
        careReminderEn: "No maternal or child health items due for this household",
        careReminderOdia: "ଏହି ଘର ପାଇଁ କୌଣସି ଟିକା ବା ଗର୍ଭବତୀ ଯାଞ୍ଚ ବାକି ନାହିଁ।",
        members: [
          {
            id: "m-017-1",
            name: "Ghasi Swain",
            odia: "ଘାସି ସ୍ୱାଇଁ",
            shortName: "Ghasi",
            relation: "Head",
            ageLabel: "68y",
            ageMonths: 816
          },
          {
            id: "m-017-2",
            name: "Kausalya Swain",
            odia: "କୌଶଲ୍ୟା ସ୍ୱାଇଁ",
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
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        aliases: ["sanatan das", "ସନାତନ ଦାସ", "rabi", "ରବି", "ravi", "ରଭି"],
        summaryNote: "Twin boys Rabi (10.6 kg) and Ravi (10.2 kg), 2y",
        careReminderEn: "Check both twins separately: Rabi and Ravi (2 years)",
        careReminderOdia: "ଯମଜ ପୁଅ ରବି ଓ ରଭି (୨ ବର୍ଷ) ଉଭୟଙ୍କ ଓଜନ ଅଲଗା ଅଲଗା ଯାଞ୍ଚ କରନ୍ତୁ।",
        members: [
          {
            id: "m-030-1",
            name: "Rabi",
            odia: "ରବି",
            shortName: "Rabi",
            relation: "Twin son",
            ageLabel: "2y",
            ageMonths: 24,
            weightKg: 10.6,
            muacCm: 13.7
          },
          {
            id: "m-030-2",
            name: "Ravi",
            odia: "ରଭି",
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
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        aliases: ["bhagirathi behera", "ଭାଗୀରଥି ବେହେରା"],
        summaryNote: "Family away for work · Visit pending",
        careReminderEn: "Family was away for work; revisit when returned",
        careReminderOdia: "ପରିବାର କାମ ପାଇଁ ବାହାରକୁ ଯାଇଛନ୍ତି — ଫେରିଲେ ଭେଟ କରନ୍ତୁ।",
        members: [
          {
            id: "m-060-1",
            name: "Bhagirathi Behera",
            odia: "ଭାଗୀରଥି ବେହେରା",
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
        sahi: "Tala Sahi",
        sahiOdia: "ତଳ ସାହି",
        aliases: ["rasmita pradhan", "ରଶ୍ମିତା ପ୍ରଧାନ", "tutu"],
        summaryNote: "Mother with 2-month-old · Breastfeeding check due",
        careReminderEn: "Rasmita Pradhan (2-month infant): exclusive breastfeeding check due",
        careReminderOdia: "ରଶ୍ମିତା ପ୍ରଧାନ (୨ ମାସ ଶିଶୁ): ସ୍ତନ୍ୟପାନ ଯାଞ୍ଚ ବାକି ଅଛି।",
        members: [
          {
            id: "m-025-1",
            name: "Baby (2m)",
            odia: "ଶିଶୁ (୨ ମାସ)",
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
        sahi: "Upar Sahi",
        sahiOdia: "ଉପର ସାହି",
        aliases: ["dhaneswar mohanty", "ଧନେଶ୍ୱର ମହାନ୍ତି", "lipi", "ଲିପି"],
        summaryNote: "Child Lipi 4y (14.2 kg) · Pulse polio campaign day noted",
        careReminderEn: "Lipi (4 years): Pulse Polio booth day reminder",
        careReminderOdia: "ଲିପି (୪ ବର୍ଷ): ପଲ୍ସ ପୋଲିଓ ଅଭିଯାନ ଦିନ ମନେ ରଖନ୍ତୁ।",
        members: [
          {
            id: "m-004-1",
            name: "Lipi",
            odia: "ଲିପି",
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

    // 2 to 4 past visits per household, stored with daysAgo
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
      },

      // 3. HH-TALA-031 Sabita Nayak (3 visits)
      {
        id: "seed-031-1",
        hhId: "HH-TALA-031",
        daysAgo: 12,
        memberName: "Pinky",
        weightKg: 6.0,
        muacCm: 12.1,
        immunisation: "",
        ancInfo: "",
        summary: "Pinky 6.0 kg — Underweight — watch",
        note: "Advised energy-dense feeding; follow up in 2 weeks",
        flagLabel: "Underweight — watch"
      },
      {
        id: "seed-031-2",
        hhId: "HH-TALA-031",
        daysAgo: 38,
        memberName: "Pinky",
        weightKg: 5.9,
        muacCm: 12.0,
        immunisation: "MR-1 given",
        ancInfo: "",
        summary: "Pinky 5.9 kg — Underweight — watch; MR-1 given",
        note: "Informed ANM at VHND",
        flagLabel: "Underweight — watch"
      },
      {
        id: "seed-031-3",
        hhId: "HH-TALA-031",
        daysAgo: 69,
        memberName: "Pinky",
        weightKg: 5.8,
        muacCm: 12.0,
        immunisation: "",
        ancInfo: "",
        summary: "Pinky 5.8 kg; slow weight gain noted",
        note: "Home feeding counselling",
        flagLabel: "Underweight — watch"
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        summary: "Newborn day-3 check: breastfeeding well, cord dry; day-7 visit due",
        note: "Warmth and exclusive breastfeeding advised",
        flagLabel: "Day-7 visit due"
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
        flagLabel: ""
      },

      // 6. HH-UPAR-011 Kanhei Sahu (4 visits)
      {
        id: "seed-011-1",
        hhId: "HH-UPAR-011",
        daysAgo: 9,
        memberName: "Pratima Sahu",
        weightKg: null,
        muacCm: null,
        immunisation: "IFA double dose",
        ancInfo: "8 months pregnant · Hb 8.9 g/dL · CHC delivery plan",
        summary: "Low haemoglobin (8.9 g/dL) noted; delivery plan confirmed for CHC",
        note: "108 ambulance number shared with family",
        flagLabel: "Low Hb · CHC plan"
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: "MR-1 due"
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: "Visit pending"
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
        flagLabel: ""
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
        flagLabel: "Breastfeeding check"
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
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
        flagLabel: ""
      }
    ];

    return { households, visits };
  }

  // =========================================================================
  // PURE PARSER, THRESHOLD & MATCHING LOGIC
  // =========================================================================

  const ODIA_DIGITS = {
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

  function normalizeOdiaDigits(str) {
    return String(str || "").replace(/[୦-୯]/g, (d) => ODIA_DIGITS[d] || d);
  }

  /**
   * Strips any 10–12 digit phone or Aadhaar number runs (including spaces or
   * hyphens between digits, and Odia script digits).
   */
  function scrubSensitiveIds(rawText) {
    const normalized = normalizeOdiaDigits(rawText);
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

  /**
   * Applies self-correction markers ("na na", "ନା ନା", "sorry", "ସରି") by
   * discarding the immediately preceding candidate measurement value and
   * keeping the corrected value that follows.
   */
  function applySelfCorrection(text) {
    const markerRegex = /(?:\.{2,}|…|,|\s)*\b(?:na\s+na|sorry)\b[,.\s]*|(?:…|\.{2,}|,|\s)*(?:ନା\s+ନା|ସରି)[,.\s]*/i;
    if (!markerRegex.test(text)) {
      return { correctedText: text, hadCorrection: false };
    }

    const parts = text.split(markerRegex);
    if (parts.length < 2) {
      return { correctedText: text, hadCorrection: false };
    }

    // Keep context before the erroneous measurement (e.g. "Tala Sahi, Sabita Nayak ghara. Pinky ra ojana ")
    // and attach the corrected measurement after the final "na na" / "sorry".
    const prefix = parts[0];
    const replacement = parts[parts.length - 1].trim();

    // Trim trailing numeric/unit tokens at the end of prefix so old value isn't parsed
    const numUnitTail =
      /(?:\b(?:sadhe|dedha|adhei|shuna|eka|ek|dui|tini|chari|pancha|panch|chha|chhaa|sata|sat|atha|aath|naa|dasa|dash|egara|bara|tera|chauda|pandara|kodiye|pachisa|tirisha|tiris|point|zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+(?:\.\d+)?)\b|(?:ଶୂନ|ଏକ|ଦୁଇ|ତିନି|ଚାରି|ପାଞ୍ଚ|ଛଅ|ସାତ|ଆଠ|ନଅ|ଦଶ|ତିରିଶ|ସାଢ଼େ|ପଏଣ୍ଟ|କିଲୋ|ସେଣ୍ଟିମିଟର))[\s.,]*\b(?:kilo|kg|cm|centimetre|centimeter|masa|months?)?\b[\s.,…]*$/i;

    let trimmedPrefix = prefix;
    for (let i = 0; i < 6; i++) {
      const next = trimmedPrefix.replace(numUnitTail, "").trim();
      if (next === trimmedPrefix) {
        break;
      }
      trimmedPrefix = next;
    }

    return {
      correctedText: `${trimmedPrefix} ${replacement}`.replace(/\s{2,}/g, " ").trim(),
      hadCorrection: true
    };
  }

  const NUMBER_WORDS = {
    // English & Romanised Odia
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
    // Odia script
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

  /**
   * Parses the first number expression (Odia script, romanised Odia,
   * fractions like "sadhe atha", decimals like "chha point dui", or digits)
   * from a short phrase.
   */
  function parseNumberExpression(phrase) {
    const normalized = normalizeOdiaDigits(phrase)
      .toLowerCase()
      .replace(/[।,;:!?()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!normalized) {
      return null;
    }

    const tokens = normalized.split(" ");

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];

      // 1. Half prefix: "sadhe <num>" / "ସାଢ଼େ <num>" -> num + 0.5
      if (t === "sadhe" || t === "ସାଢ଼େ" || t === "ସାଢେ") {
        const nextTok = tokens[i + 1];
        if (nextTok !== undefined) {
          const base =
            NUMBER_WORDS[nextTok] !== undefined
              ? NUMBER_WORDS[nextTok]
              : /^\d+$/.test(nextTok)
              ? parseInt(nextTok, 10)
              : null;
          if (base !== null) {
            return Math.round((base + 0.5) * 10) / 10;
          }
        }
      }

      // 2. Direct numeric literal (possibly followed by "point <word/digit>")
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
          if (frac !== null) {
            return parseFloat(`${Math.floor(val)}.${frac}`);
          }
        }
        return val;
      }

      // 3. Word number (possibly followed by "point <word/digit>")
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
          if (frac !== null) {
            return parseFloat(`${base}.${frac}`);
          }
        }
        return base;
      }
    }

    return null;
  }

  /**
   * Evaluates weight and MUAC against demo safety thresholds.
   * Demo thresholds for prototype validation — not clinical advice.
   */
  function evaluateMetricFlags(fieldType, newValue, member) {
    // Demo thresholds for prototype validation — not clinical advice
    if (fieldType === "muac") {
      if (newValue > 25) {
        return {
          severity: "amber",
          statusWord: "Check",
          reason: `MUAC ${newValue} cm is above 25 cm and not possible for a young child. Check measurement or unit.`
        };
      }
      if (newValue < 11.5) {
        return {
          severity: "red",
          statusWord: "Refer",
          reason: `MUAC ${newValue} cm is below 11.5 cm (severe acute malnutrition range). Refer to NRC / CHC.`
        };
      }
      if (newValue <= 12.5) {
        return {
          severity: "amber",
          statusWord: "Check",
          reason: `MUAC ${newValue} cm is in the 11.5–12.5 cm moderate risk range. Re-measure and inform ANM.`
        };
      }
      return { severity: "green", statusWord: "Changed", reason: "" };
    }

    if (fieldType === "weight") {
      const prev = member && typeof member.weightKg === "number" ? member.weightKg : null;
      const ageMonths = member && typeof member.ageMonths === "number" ? member.ageMonths : 24;
      let growthWatchLine = "";

      if (member && member.underweightWatch && prev !== null) {
        const diff = Math.round((newValue - prev) * 10) / 10;
        if (diff > 0) {
          growthWatchLine = `Gained ${diff.toFixed(1)} kg · still low — tell the ANM`;
        } else if (diff < 0) {
          growthWatchLine = `Lost ${Math.abs(diff).toFixed(1)} kg · still low — tell the ANM`;
        } else {
          growthWatchLine = `No weight gain · still low — tell the ANM`;
        }
      }

      if (prev !== null) {
        const diff = Math.round((newValue - prev) * 100) / 100;
        if (diff < -0.3) {
          return {
            severity: "amber",
            statusWord: "Check",
            reason: `Weight dropped by ${Math.abs(diff).toFixed(1)} kg (more than 0.3 kg loss since last visit). Re-weigh to confirm.`,
            growthWatchLine
          };
        }
        if (ageMonths < 12 && diff > 1.0) {
          return {
            severity: "amber",
            statusWord: "Check",
            reason: `Weight gain of +${diff.toFixed(1)} kg exceeds 1.0 kg between visits for an infant under 12 months. Check reading.`,
            growthWatchLine
          };
        }
        if (ageMonths >= 12 && diff > 2.0) {
          return {
            severity: "amber",
            statusWord: "Check",
            reason: `Weight gain of +${diff.toFixed(1)} kg exceeds 2.0 kg between visits. Check reading.`,
            growthWatchLine
          };
        }
      }

      return {
        severity: "green",
        statusWord: "Changed",
        reason: "",
        growthWatchLine
      };
    }

    return { severity: "green", statusWord: "Changed", reason: "" };
  }

  function detectSpokenSahi(text) {
    const lower = text.toLowerCase();
    if (lower.includes("upar sahi") || text.includes("ଉପର ସାହି")) {
      return "Upar Sahi";
    }
    if (lower.includes("tala sahi") || text.includes("ତଳ ସାହି")) {
      return "Tala Sahi";
    }
    return null;
  }

  /**
   * Matches a transcript to one household or flags ambiguity (specifically
   * the two Ramesh Balia households when Sahi is not spoken or location is unclear).
   */
  function matchHousehold(text, households, locationHint) {
    const lower = text.toLowerCase();
    const spokenSahi = detectSpokenSahi(text);

    // Check explicit head name matches first
    const headMatches = households.filter((hh) => {
      const headEn = hh.headName.toLowerCase();
      return lower.includes(headEn) || text.includes(hh.headOdia);
    });

    // Special check for the two Ramesh Balia families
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
            matchReason: `Matched by spoken name "Ramesh Balia" and spoken Sahi "${spokenSahi}" (${exact.hhId}).`
          };
        }
      }
      // Sahi was NOT spoken — always ask which Ramesh Balia when Sahi is missing or location hint is unclear/midway
      return {
        status: "ambiguous",
        candidates: headMatches,
        promptEn: "Which Ramesh Balia? Upar Sahi or Tala Sahi?",
        promptOdia: "କେଉଁ ରମେଶ ବଳିଆ? ଉପର ସାହି ନା ତଳ ସାହି?",
        locationNote:
          locationHint && locationHint.statusText
            ? locationHint.statusText
            : "Sahi was not spoken."
      };
    }

    if (headMatches.length === 1) {
      const hh = headMatches[0];
      const reasonParts = [`spoken name "${hh.headName}"`];
      if (spokenSahi) {
        reasonParts.push(`spoken Sahi "${spokenSahi}"`);
      }
      return {
        status: "matched",
        household: hh,
        matchReason: `Matched by ${reasonParts.join(" + ")} (${hh.hhId}).`
      };
    }

    // Score by member names & aliases (avoiding the Mamata Behera / Mamata Balia trap)
    const scored = households
      .map((hh) => {
        let score = 0;
        const reasons = [];

        if (spokenSahi && hh.sahi === spokenSahi) {
          score += 3;
          reasons.push(`spoken Sahi "${spokenSahi}"`);
        } else if (
          !spokenSahi &&
          locationHint &&
          locationHint.nearestHamlet &&
          locationHint.strength === "strong" &&
          hh.sahi === locationHint.nearestHamlet
        ) {
          score += 1;
          reasons.push(`location hint near ${locationHint.nearestHamlet}`);
        }

        for (const alias of hh.aliases || []) {
          if (alias && (lower.includes(alias.toLowerCase()) || text.includes(alias))) {
            score += alias.includes(" ") ? 8 : 5;
            reasons.push(`spoken name "${alias}"`);
          }
        }

        for (const m of hh.members || []) {
          const shortLow = (m.shortName || "").toLowerCase();
          if (shortLow && lower.includes(shortLow)) {
            score += 4;
            reasons.push(`member "${m.shortName}"`);
          } else if (m.odia && text.includes(m.odia)) {
            score += 5;
            reasons.push(`member "${m.name}"`);
          }
        }

        return { hh, score, reasons };
      })
      .filter((item) => item.score >= 4)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) {
      return {
        status: "unmatched",
        candidates: households.slice(0, 4),
        matchReason: "Could not match a Ward 4 household from that phrase."
      };
    }

    // If top two are tied (e.g. just "Mamata" without surname)
    if (scored.length >= 2 && scored[0].score === scored[1].score) {
      return {
        status: "ambiguous",
        candidates: [scored[0].hh, scored[1].hh],
        promptEn: `Which household? ${scored[0].hh.headName} (${scored[0].hh.sahi}) or ${scored[1].hh.headName} (${scored[1].hh.sahi})?`,
        promptOdia: "କେଉଁ ଘର? ଦୟାକରି ଠିକ୍ ଘର ବାଛନ୍ତୁ।",
        locationNote: "Similar name found in Ward 4."
      };
    }

    const top = scored[0];
    const uniqueReasons = Array.from(new Set(top.reasons));
    return {
      status: "matched",
      household: top.hh,
      matchReason: `Matched by ${uniqueReasons.join(" + ")} (${top.hh.hhId}).`
    };
  }

  /**
   * Splits transcript into short clauses so we can attach the exact spoken
   * phrase underneath each extracted change.
   */
  function splitClauses(text) {
    return text
      .split(/[।.!?\n]+|,\s+(?=(?:polio|aau|ବାହୁ|ଓଜନ|weight|muac|stri|mamata|pinky|puja|mili|rabi|ravi))/i)
      .map((c) => c.trim())
      .filter(Boolean);
  }

  /**
   * Picks the best child/member inside the matched household for weight/MUAC.
   * Checks the specific measurement clause first, then prefers children over adults.
   */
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

  /**
   * Full rule-based parser for a transcript against a matched household.
   */
  function parseVisitForHousehold(rawTranscript, household) {
    const scrubbed = scrubSensitiveIds(rawTranscript);
    const corrected = applySelfCorrection(scrubbed.text);
    const parseSource = corrected.correctedText;
    const rawClauses = splitClauses(scrubbed.text);
    const cleanClauses = splitClauses(parseSource);

    const changes = [];

    // 1. Weight extraction
    const weightRegex =
      /(?:weight|ojana|ଓଜନ|kilo|କିଲୋ|\bkg\b)/i;
    const weightClauseClean = cleanClauses.find((c) => weightRegex.test(c)) || "";
    const weightClauseOriginal =
      rawClauses.find((c) => weightRegex.test(c)) || scrubbed.text;
    const targetChild = resolveTargetChild(household, parseSource, weightClauseClean);

    if (weightClauseClean) {
      // Capture full segment after weight/ojana keyword up to punctuation
      const weightMatch = weightClauseClean.match(
        /(?:weight|ojana|ଓଜନ)[^,।.]*|(?:\S+\s+){0,4}(?:kilo|କିଲୋ|kg)/i
      );
      const weightSegment = weightMatch ? weightMatch[0] : weightClauseClean;
      const weightVal = parseNumberExpression(weightSegment);

      if (weightVal !== null && weightVal > 0 && weightVal < 150 && targetChild) {
        const evalRes = evaluateMetricFlags("weight", weightVal, targetChild);
        const beforeVal =
          typeof targetChild.weightKg === "number" ? targetChild.weightKg : null;

        changes.push({
          id: "weight",
          fieldType: "weight",
          memberId: targetChild.id,
          memberName: targetChild.name,
          label: `${targetChild.shortName || targetChild.name} · Weight`,
          unit: "kg",
          beforeValue: beforeVal,
          value: weightVal,
          editable: true,
          severity: evalRes.severity,
          statusWord: evalRes.statusWord,
          reason: evalRes.reason,
          growthWatchLine: evalRes.growthWatchLine || "",
          spokenPhrase: weightClauseOriginal.trim()
        });
      }
    }

    // 2. MUAC extraction
    const muacRegex =
      /(?:muac|bahu|ବାହୁ|arm|cm\b|ସେଣ୍ଟିମିଟର|centimet)/i;
    const muacClauseClean = cleanClauses.find((c) => muacRegex.test(c)) || "";
    const muacClauseOriginal =
      rawClauses.find((c) => muacRegex.test(c)) || scrubbed.text;
    const muacChild = resolveTargetChild(household, parseSource, muacClauseClean) || targetChild;

    if (muacClauseClean) {
      const muacMatch = muacClauseClean.match(
        /(?:muac|bahu(?:\s+map)?|ବାହୁର\s+ମାପ|ବାହୁ|arm)[^,।.]*/i
      );
      const muacSegment = muacMatch ? muacMatch[0] : muacClauseClean;
      const muacVal = parseNumberExpression(muacSegment);

      if (muacVal !== null && muacVal > 0 && muacChild) {
        const evalRes = evaluateMetricFlags("muac", muacVal, muacChild);
        const beforeVal =
          typeof muacChild.muacCm === "number" ? muacChild.muacCm : null;

        changes.push({
          id: "muac",
          fieldType: "muac",
          memberId: muacChild.id,
          memberName: muacChild.name,
          label: `${muacChild.shortName || muacChild.name} · MUAC`,
          unit: "cm",
          beforeValue: beforeVal,
          value: muacVal,
          editable: true,
          severity: evalRes.severity,
          statusWord: evalRes.statusWord,
          reason: evalRes.reason,
          growthWatchLine: "",
          spokenPhrase: muacClauseOriginal.trim()
        });
      }
    }

    // 3. Immunisation / Drops (Polio, MR-1, Td-2, IFA)
    const lowerSource = parseSource.toLowerCase();
    if (/polio|ପୋଲିଓ/i.test(parseSource)) {
      const phrase =
        rawClauses.find((c) => /polio|ପୋଲିଓ/i.test(c)) || "polio drop neichi";
      changes.push({
        id: "immunisation-polio",
        fieldType: "immunisation",
        memberId: targetChild ? targetChild.id : "",
        memberName: targetChild ? targetChild.name : household.headName,
        label: `${targetChild ? targetChild.shortName : household.headName} · Polio drop`,
        unit: "",
        beforeValue: "Not recorded today",
        value: "Polio drop given",
        editable: false,
        severity: "green",
        statusWord: "Changed",
        reason: "",
        growthWatchLine: "",
        spokenPhrase: phrase.trim()
      });
    }

    if (/measles|rubella|\bmr[\s-]?1\b|ମିଳିମିଳା/i.test(parseSource)) {
      const phrase =
        rawClauses.find((c) => /measles|rubella|\bmr/i.test(c)) || parseSource;
      changes.push({
        id: "immunisation-mr",
        fieldType: "immunisation",
        memberId: targetChild ? targetChild.id : "",
        memberName: targetChild ? targetChild.name : household.headName,
        label: `${targetChild ? targetChild.shortName : household.headName} · Measles-Rubella`,
        unit: "",
        beforeValue: "MR-1 due",
        value: "MR-1 given",
        editable: false,
        severity: "green",
        statusWord: "Changed",
        reason: "",
        growthWatchLine: "",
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
        changes.push({
          id: "anc-months",
          fieldType: "anc",
          memberId: pregMember.id,
          memberName: pregMember.name,
          label: `${pregMember.shortName} · Maternal ANC`,
          unit: "months",
          beforeValue: pregMember.pregnantMonths,
          value: monthsVal,
          editable: true,
          severity: "green",
          statusWord: "Changed",
          reason: "",
          growthWatchLine: "",
          spokenPhrase: phrase.trim()
        });
      }
    }

    // 5. Breastfeeding check / Away note (only if explicitly spoken)
    if (/breastfeed|ସ୍ତନ୍ୟପାନ/i.test(lowerSource)) {
      changes.push({
        id: "breastfeeding",
        fieldType: "note",
        memberId: targetChild ? targetChild.id : "",
        memberName: targetChild ? targetChild.name : household.headName,
        label: "Breastfeeding check",
        unit: "",
        beforeValue: "Due",
        value: "Checked",
        editable: false,
        severity: "green",
        statusWord: "Changed",
        reason: "",
        growthWatchLine: "",
        spokenPhrase: scrubbed.text
      });
    }

    // Build Odia & English spoken confirmation captions
    const memberOdiaMap = new Map(
      (household.members || []).map((m) => [m.id, m.odia || m.name])
    );
    const odiaItems = [];
    const enItems = [];

    if (changes.length === 0) {
      odiaItems.push("କୌଣସି ନୂଆ ପରିବର୍ତ୍ତନ ମିଳିଲା ନାହିଁ");
      enItems.push("No new changes recorded.");
    } else {
      for (const c of changes) {
        const mOdia = memberOdiaMap.get(c.memberId) || c.memberName;
        if (c.fieldType === "weight") {
          odiaItems.push(`${mOdia} ଓଜନ ${c.value} କିଲୋ`);
          enItems.push(`${c.memberName} weight ${c.value} kg`);
        } else if (c.fieldType === "muac") {
          odiaItems.push(`${mOdia} ବାହୁର ମାପ ${c.value} ସେ.ମି.`);
          enItems.push(`${c.memberName} MUAC ${c.value} cm`);
        } else if (c.fieldType === "immunisation") {
          odiaItems.push("ପୋଲିଓ ଡ୍ରପ୍ ଦିଆଯାଇଛି");
          enItems.push(c.value);
        } else if (c.fieldType === "anc") {
          odiaItems.push(`${mOdia} ${c.value} ମାସ ଗର୍ଭବତୀ`);
          enItems.push(`${c.memberName} ${c.value} months pregnant`);
        } else {
          odiaItems.push(`${c.label}: ${c.value}`);
          enItems.push(`${c.label}: ${c.value}`);
        }
      }
    }

    const odiaCaption = `${household.headOdia} ଘର (${household.sahiOdia}): ${odiaItems.join(", ")}।`;
    const enCaption = `${household.headName} (${household.sahi}): ${enItems.join(" · ")}`;

    return {
      cleanedTranscript: scrubbed.text,
      sensitiveIdRemoved: scrubbed.sensitiveIdRemoved,
      hadSelfCorrection: corrected.hadCorrection,
      changes,
      odiaCaption,
      enCaption
    };
  }

  // =========================================================================
  // INDEXEDDB LAYER (households, visits, audioQueue with real Blobs)
  // =========================================================================

  let dbInstance = null;

  function openDB() {
    if (dbInstance) {
      return Promise.resolve(dbInstance);
    }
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
        if (!db.objectStoreNames.contains("audioQueue")) {
          db.createObjectStore("audioQueue", { keyPath: "id" });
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
      return;
    }
    const { households, visits } = buildSeedData();
    if (forceReset) {
      await dbClear("households");
      await dbClear("visits");
      await dbClear("audioQueue");
    }
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["households", "visits"], "readwrite");
      const hhStore = tx.objectStore("households");
      const vStore = tx.objectStore("visits");
      for (const hh of households) {
        hhStore.put(hh);
      }
      for (const v of visits) {
        vStore.put(v);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // =========================================================================
  // SINGLE transcribe(audioBlob, lang) FUNCTION
  // Demo Mode streams the scripted sample text word by word.
  // Live mode will replace the worker call later.
  // =========================================================================

  const demoBlobTexts = new WeakMap();

  function createDemoAudioBlob(scriptText) {
    // Creates a small valid silent WAV Blob so IndexedDB genuinely stores audio Blobs.
    const sampleRate = 8000;
    const numSamples = 1600; // 0.2s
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

  async function transcribe(audioBlob, lang, onWordChunk) {
    if (!CONFIG.WORKER_URL) {
      // Demo Mode: stream scripted sample text word by word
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
        await new Promise((r) => setTimeout(r, 55));
      }
      return built;
    }

    // Future Live Mode seam (when CONFIG.WORKER_URL is configured)
    const formData = new FormData();
    formData.append("audio", audioBlob, "visit.webm");
    formData.append("lang", lang || "or-IN");
    const response = await fetch(CONFIG.WORKER_URL, {
      method: "POST",
      body: formData
    });
    if (!response.ok) {
      throw new Error("Speech service unavailable");
    }
    const data = await response.json();
    const transcript = data.transcript || "";
    if (typeof onWordChunk === "function") {
      onWordChunk(transcript);
    }
    return transcript;
  }

  // =========================================================================
  // LOCATION HINT (NON-DEMO REAL GEOLOCATION + DEMO SIMULATION)
  // =========================================================================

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

  /**
   * Non-demo geolocation helper:
   * - Called ONLY when the worker taps Record (never on page load).
   * - Runs watchPosition for up to 8 seconds with enableHighAccuracy: true.
   * - Keeps the BEST (smallest accuracy) fix, not the first, then calls clearWatch.
   * - Stores/returns ONLY nearest hamlet and accuracy band, never raw coordinates.
   */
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

        // Raw coordinates are discarded after computing hamlet & ward check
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
          if (!closest || d < closest.dist) {
            return { name: point.name, dist: d };
          }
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
        statusText: "Location · Simulated · Midway between both Sahis · ±15 m"
      };
    }
    return {
      nearestHamlet: "Upar Sahi",
      accuracyBand: "±15 m",
      strength: "strong",
      statusText: "Location · Simulated · ±15 m"
    };
  }

  // =========================================================================
  // FEEDBACK: HAPTIC VIBRATION, SHORT TONE, WAKE LOCK, SPEECH SYNTHESIS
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
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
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

  function speakText(text, lang) {
    try {
      if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang || "or-IN";
      utter.rate = 0.95;
      window.speechSynthesis.speak(utter);
    } catch (_e) {}
  }

  // =========================================================================
  // DATE FORMATTING HELPERS
  // =========================================================================

  function resolveVisitTimestamp(visit) {
    if (typeof visit.createdAt === "number") {
      return visit.createdAt;
    }
    const daysAgo = typeof visit.daysAgo === "number" ? visit.daysAgo : 0;
    const d = new Date();
    d.setHours(10, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return d.getTime();
  }

  function formatDateDisplay(visit) {
    const ts = resolveVisitTimestamp(visit);
    const d = new Date(ts);
    const months = [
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
    const dayStr = `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);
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
  // APPLICATION STATE & DOM BINDING
  // =========================================================================

  const state = {
    activeTab: "record",
    activeSubtab: "confirm",
    demoMode: true,
    simOffline: false,
    simMidway: false,
    maskNames: false,
    v1HintDone: false,
    micExplained: false,
    households: [],
    visits: [],
    audioQueue: [],
    searchQuery: "",
    sahiFilter: "all",
    selectedHhId: null,
    isRecording: false,
    recordingBlob: null,
    recordingSampleKey: null,
    activeDraft: null, // { hhId, queueId, matchReason, parsed, rawTranscript }
    pendingDisambig: null, // { rawTranscript, queueId, candidates, promptEn, promptOdia, locationNote }
    lastUndoRecord: null, // { visitId, prevHousehold, queueRecord, timerId, secondsLeft }
    keypadTarget: null, // { changeId, valueStr, label, unit }
    deferredInstallPrompt: null
  };

  function loadFlags() {
    try {
      const dm = localStorage.getItem(LS_KEYS.demoMode);
      state.demoMode = dm === null ? true : dm === "true";
      state.simOffline = localStorage.getItem(LS_KEYS.simOffline) === "true";
      state.simMidway = localStorage.getItem(LS_KEYS.simMidway) === "true";
      state.v1HintDone = localStorage.getItem(LS_KEYS.v1HintDone) === "true";
      state.micExplained = localStorage.getItem(LS_KEYS.micExplained) === "true";
      state.maskNames = localStorage.getItem(LS_KEYS.maskNames) === "true";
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

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
    return "";
  }

  async function refreshDataFromDB() {
    const [households, visits, audioQueue] = await Promise.all([
      dbGetAll("households"),
      dbGetAll("visits"),
      dbGetAll("audioQueue")
    ]);
    // Keep original 12-household seed order by hhId lookup
    const seedOrder = buildSeedData().households.map((h) => h.hhId);
    households.sort(
      (a, b) => seedOrder.indexOf(a.hhId) - seedOrder.indexOf(b.hhId)
    );
    visits.sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a));
    audioQueue.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    state.households = households;
    state.visits = visits;
    state.audioQueue = audioQueue;
  }

  // =========================================================================
  // NAVIGATION & RENDERING
  // =========================================================================

  function switchTab(tabName) {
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

    for (const key of Object.keys(panels)) {
      const active = key === tabName;
      panels[key].classList.toggle("hidden", !active);
      navs[key].classList.toggle("active", active);
      if (active) {
        navs[key].setAttribute("aria-current", "page");
      } else {
        navs[key].removeAttribute("aria-current");
      }
    }

    if (tabName === "ward") {
      renderWardTab();
    } else if (tabName === "export") {
      renderExportTab();
    } else {
      renderRecordTab();
    }
  }

  function renderHeaderAndToggles() {
    el("toggle-demo-mode").checked = state.demoMode;
    el("toggle-offline").checked = state.simOffline;
    el("toggle-midway").checked = state.simMidway;

    const queuedItems = state.audioQueue.filter((q) => q.status === "queued");
    const readyItems = state.audioQueue.filter((q) => q.status === "ready");
    const syncPill = el("sync-pill");
    const syncText = el("sync-pill-text");
    const iconOnline = el("sync-icon-online");
    const iconOffline = el("sync-icon-offline");

    const isOfflineNow = state.simOffline || !navigator.onLine;
    if (isOfflineNow) {
      syncPill.classList.remove("sync-online");
      syncPill.classList.add("sync-offline");
      iconOnline.classList.add("hidden");
      iconOffline.classList.remove("hidden");
      syncText.textContent = `Offline · ${queuedItems.length} queued`;
    } else {
      syncPill.classList.remove("sync-offline");
      syncPill.classList.add("sync-online");
      iconOnline.classList.remove("hidden");
      iconOffline.classList.add("hidden");
      syncText.textContent =
        readyItems.length > 0
          ? `Online · ${readyItems.length} ready`
          : "Online · Synced";
    }
  }

  function renderRecordTab() {
    // Location chip
    const loc = getSimulatedLocationHint(state.simMidway);
    el("location-chip-text").textContent = state.demoMode
      ? loc.statusText
      : "Location · GPS on tap";

    // First-run hint on V1
    el("v1-first-hint").classList.toggle("hidden", state.v1HintDone);

    // Live mode check
    const liveDisabled = !state.demoMode && !CONFIG.WORKER_URL;
    el("live-disabled-note").classList.toggle("hidden", !liveDisabled);
    const recBtn = el("record-btn");
    recBtn.disabled = liveDisabled;

    // Queue banner
    const queuedItems = state.audioQueue.filter((q) => q.status === "queued");
    const readyItems = state.audioQueue.filter((q) => q.status === "ready");
    const banner = el("queue-banner");
    const bannerText = el("queue-banner-text");
    const reviewBtn = el("queue-review-btn");

    if (state.simOffline && queuedItems.length > 0) {
      banner.classList.remove("hidden");
      bannerText.textContent = `Saved on phone · will process when online (${queuedItems.length} queued)`;
      reviewBtn.classList.add("hidden");
    } else if (!state.simOffline && readyItems.length > 0) {
      banner.classList.remove("hidden");
      const plural = readyItems.length === 1 ? "visit" : "visits";
      bannerText.textContent = `${readyItems.length} ${plural} ready · Review`;
      reviewBtn.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }

    // Disambiguation card
    const disambigCard = el("disambig-card");
    if (state.pendingDisambig) {
      disambigCard.classList.remove("hidden");
      el("disambig-odia").textContent = state.pendingDisambig.promptOdia;
      el("disambig-en").textContent = state.pendingDisambig.promptEn;
      el("disambig-note").textContent = state.pendingDisambig.locationNote || "";

      const optsWrap = el("disambig-options");
      optsWrap.innerHTML = state.pendingDisambig.candidates
        .map((hh) => {
          const memberNames = (hh.members || [])
            .map((m) => m.shortName || m.name)
            .join(", ");
          return `
            <button type="button" class="disambig-chip-btn" data-hh-id="${escapeHtml(hh.hhId)}">
              <span class="disambig-chip-title">${escapeHtml(hh.sahi)} · ${escapeHtml(hh.sahiOdia)}</span>
              <span class="disambig-chip-sub">${escapeHtml(hh.hhId)} · ${escapeHtml(hh.headName)} (${escapeHtml(memberNames)})</span>
            </button>
          `;
        })
        .join("");

      optsWrap.querySelectorAll(".disambig-chip-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const hhId = btn.getAttribute("data-hh-id");
          resolveDisambiguation(hhId);
        });
      });
    } else {
      disambigCard.classList.add("hidden");
    }
  }

  function renderWardTab() {
    const showCard = Boolean(state.selectedHhId);
    el("ward-list-view").classList.toggle("hidden", showCard);
    el("household-card-view").classList.toggle("hidden", !showCard);

    if (!showCard) {
      renderHouseholdList();
    } else {
      renderHouseholdCard();
    }
  }

  function renderHouseholdList() {
    const q = state.searchQuery.trim().toLowerCase();
    const sahi = state.sahiFilter;
    const listEl = el("household-list");

    const filtered = state.households.filter((hh) => {
      if (sahi !== "all" && hh.sahi !== sahi) {
        return false;
      }
      if (!q) return true;
      const hay = [
        hh.hhId,
        hh.headName,
        hh.headOdia,
        hh.sahi,
        hh.summaryNote,
        ...(hh.members || []).map((m) => `${m.name} ${m.odia || ""}`)
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    if (filtered.length === 0) {
      listEl.innerHTML =
        '<div class="no-changes-row" style="padding:16px">No households match your search.</div>';
      return;
    }

    listEl.innerHTML = filtered
      .map((hh) => {
        const hhVisits = state.visits.filter((v) => v.hhId === hh.hhId);
        const latest = hhVisits[0];
        const dateStr = latest ? formatDateDisplay(latest) : "No visits yet";
        return `
          <button type="button" class="register-row-btn" data-hh-id="${escapeHtml(hh.hhId)}">
            <div class="register-row-top">
              <span class="hh-row-odia" lang="or">${escapeHtml(hh.headOdia)}</span>
              <span class="hh-id-code">${escapeHtml(hh.hhId)}</span>
            </div>
            <div class="hh-row-sub">
              <span>${escapeHtml(hh.headName)} · ${escapeHtml(hh.sahi)}</span>
              <span>Last visit: ${escapeHtml(dateStr)}</span>
            </div>
            <span class="hh-row-note">${escapeHtml(hh.summaryNote)}</span>
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll(".register-row-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hhId = btn.getAttribute("data-hh-id");
        openHouseholdCard(hhId, "history");
      });
    });
  }

  function openHouseholdCard(hhId, subtab) {
    state.selectedHhId = hhId;
    if (subtab) {
      state.activeSubtab = subtab;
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
    const hh = state.households.find((h) => h.hhId === state.selectedHhId);
    if (!hh) {
      state.selectedHhId = null;
      renderWardTab();
      return;
    }

    el("card-hh-id").textContent = hh.hhId;
    el("card-head-odia").textContent = hh.headOdia;
    el("card-head-en").textContent = hh.headName;
    el("card-sahi").textContent = `${hh.sahi} · ${hh.sahiOdia}`;
    el("card-members-line").textContent = (hh.members || [])
      .map((m) => `${m.name} (${m.ageLabel})`)
      .join(" · ");

    // Sub-tab active state
    const isConfirm = state.activeSubtab === "confirm";
    el("subtab-confirm").classList.toggle("active", isConfirm);
    el("subtab-confirm").setAttribute("aria-selected", String(isConfirm));
    el("subtab-history").classList.toggle("active", !isConfirm);
    el("subtab-history").setAttribute("aria-selected", String(!isConfirm));
    el("subpanel-confirm").classList.toggle("hidden", !isConfirm);
    el("subpanel-history").classList.toggle("hidden", isConfirm);

    // Undo banner
    const undoBanner = el("save-undo-banner");
    if (state.lastUndoRecord && state.lastUndoRecord.hhId === hh.hhId) {
      undoBanner.classList.remove("hidden");
      el("undo-btn-label").textContent = `Undo (${state.lastUndoRecord.secondsLeft}s)`;
    } else {
      undoBanner.classList.add("hidden");
    }

    if (isConfirm) {
      renderConfirmSubpanel(hh);
    } else {
      renderHistorySubpanel(hh);
    }
  }

  function renderConfirmSubpanel(hh) {
    const hasDraft = state.activeDraft && state.activeDraft.hhId === hh.hhId;
    el("confirm-empty-state").classList.toggle("hidden", hasDraft);
    el("confirm-draft-wrap").classList.toggle("hidden", !hasDraft);

    if (!hasDraft) {
      el("sensitive-id-notice").classList.add("hidden");
      return;
    }

    const draft = state.activeDraft;
    const parsed = draft.parsed;

    el("sensitive-id-notice").classList.toggle(
      "hidden",
      !parsed.sensitiveIdRemoved
    );
    el("match-reason-text").textContent = draft.matchReason;
    el("odia-caption-text").textContent = parsed.odiaCaption;
    el("en-caption-text").textContent = parsed.enCaption;

    // Render changed & flagged rows
    const listEl = el("confirm-changes-list");
    if (!parsed.changes || parsed.changes.length === 0) {
      listEl.innerHTML =
        '<div class="no-changes-row">No changes detected from this visit note. Nothing will be invented.</div>';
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

          const unitSuffix = c.unit ? ` ${c.unit}` : "";
          const beforeAfter =
            c.beforeValue !== null && c.beforeValue !== undefined && c.beforeValue !== ""
              ? `${c.beforeValue}${unitSuffix} → ${c.value}${unitSuffix}`
              : `${c.value}${unitSuffix}`;

          const editButtonHtml = c.editable
            ? `<button type="button" class="confirm-value-btn" data-edit-change="${escapeHtml(c.id)}" aria-label="Edit ${escapeHtml(c.label)} value ${escapeHtml(c.value)}${escapeHtml(unitSuffix)}">
                ${iconSvg("edit")}
                <span>${escapeHtml(c.value)}${escapeHtml(unitSuffix)}</span>
              </button>`
            : "";

          const reasonHtml = c.reason
            ? `<p class="confirm-reason">${escapeHtml(c.reason)}</p>`
            : "";

          const inlineFixHtml =
            c.editable && (c.severity === "amber" || c.severity === "red")
              ? `<div class="confirm-row-edit">
                  <button type="button" class="btn-secondary btn-compact" data-edit-change="${escapeHtml(c.id)}">
                    ${iconSvg("edit")}
                    <span>Fix value with keypad</span>
                  </button>
                </div>`
              : "";

          const growthLineHtml = c.growthWatchLine
            ? `<div class="growth-watch-line">
                ${iconSvg("warn")}
                <span>${escapeHtml(c.growthWatchLine)}</span>
              </div>`
            : "";

          return `
            <div class="confirm-row ${rowClass}" data-change-id="${escapeHtml(c.id)}">
              <div class="confirm-row-top">
                <div>
                  <span class="status-tag ${tagClass}">${icon}<span>${escapeHtml(c.statusWord)}</span></span>
                  <div class="confirm-field-title">${escapeHtml(c.label)}</div>
                  <div class="confirm-before-after">${escapeHtml(beforeAfter)}</div>
                </div>
                ${editButtonHtml}
              </div>
              <p class="confirm-phrase" lang="or">“${escapeHtml(c.spokenPhrase)}”</p>
              ${reasonHtml}
              ${growthLineHtml}
              ${inlineFixHtml}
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

    // Care reminder from history
    const remBox = el("care-reminder-box");
    if (hh.careReminderEn) {
      remBox.classList.remove("hidden");
      el("care-reminder-odia").textContent = hh.careReminderOdia || "";
      el("care-reminder-en").textContent = hh.careReminderEn;
    } else {
      remBox.classList.add("hidden");
    }
  }

  function renderHistorySubpanel(hh) {
    // Member chips
    const membersEl = el("history-members");
    membersEl.innerHTML = (hh.members || [])
      .map((m) => {
        const stats = [];
        if (m.relation) stats.push(m.relation);
        if (m.ageLabel) stats.push(m.ageLabel);
        if (typeof m.weightKg === "number") stats.push(`${m.weightKg} kg`);
        if (typeof m.muacCm === "number") stats.push(`MUAC ${m.muacCm} cm`);
        if (m.pregnantMonths) stats.push(`${m.pregnantMonths}m pregnant`);
        if (m.statusNote) stats.push(m.statusNote);
        if (m.ancStatus) stats.push(m.ancStatus);

        return `
          <div class="member-chip">
            <strong lang="or">${escapeHtml(m.odia || m.name)}</strong>
            <span>${escapeHtml(m.name)} · ${escapeHtml(stats.join(" · "))}</span>
          </div>
        `;
      })
      .join("");

    // Reverse-chronological visit log
    const visitsEl = el("history-visits");
    const hhVisits = state.visits
      .filter((v) => v.hhId === hh.hhId)
      .sort((a, b) => resolveVisitTimestamp(b) - resolveVisitTimestamp(a));

    if (hhVisits.length === 0) {
      visitsEl.innerHTML =
        '<div class="no-changes-row">No visits recorded yet.</div>';
      return;
    }

    visitsEl.innerHTML = hhVisits
      .map((v) => {
        const badge = v.flagLabel
          ? `<span class="status-tag status-amber">${iconSvg("warn")}<span>${escapeHtml(v.flagLabel)}</span></span>`
          : "";
        return `
          <article class="history-visit-row">
            <div class="history-visit-top">
              <span class="history-visit-date">${escapeHtml(formatDateDisplay(v))}</span>
              ${badge}
            </div>
            <p class="history-visit-summary">${escapeHtml(v.summary)}</p>
            ${v.note ? `<p class="history-visit-note">${escapeHtml(v.note)}</p>` : ""}
          </article>
        `;
      })
      .join("");
  }

  // =========================================================================
  // RECORDING, STREAMING & OFFLINE QUEUE WORKFLOW
  // =========================================================================

  async function runDemoSampleOrRecord(sampleKey) {
    if (state.isRecording) {
      return;
    }

    if (sampleKey === "v1" && !state.v1HintDone) {
      state.v1HintDone = true;
      saveFlag(LS_KEYS.v1HintDone, true);
    }

    const chosenKey =
      sampleKey || (state.simMidway ? "rameshNoSahi" : "v1");
    const sample = DEMO_SAMPLES[chosenKey] || DEMO_SAMPLES.v1;

    // Highlight selected sample chip
    document.querySelectorAll(".sample-chip").forEach((chip) => {
      chip.classList.toggle(
        "active-sample",
        chip.getAttribute("data-sample") === chosenKey
      );
    });

    state.pendingDisambig = null;
    state.isRecording = true;
    state.recordingSampleKey = chosenKey;
    const audioBlob = createDemoAudioBlob(sample.text);
    state.recordingBlob = audioBlob;

    // Start feedback: vibrate + beep + wake lock + waveform
    playCue("start");
    await acquireWakeLock();
    setRecordingUI(true, "");

    const locationHint = getSimulatedLocationHint(state.simMidway);

    // Save audio blob immediately in IndexedDB (even before completion, so nothing is lost)
    const queueId = `clip-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const queueRecord = {
      id: queueId,
      blob: audioBlob,
      mimeType: audioBlob.type,
      sampleKey: chosenKey,
      transcriptHint: sample.text,
      locationHint,
      status: state.simOffline ? "queued" : "pending",
      createdAt: Date.now()
    };
    await dbPut("audioQueue", queueRecord);
    await refreshDataFromDB();
    renderHeaderAndToggles();

    // Stream text word-by-word via single transcribe(audioBlob, lang) function
    let transcript = "";
    try {
      if (state.simOffline) {
        // Offline mode: short capture then queue clip on phone
        const transcriptBox = el("live-transcript");
        transcriptBox.setAttribute("data-empty", "false");
        transcriptBox.textContent =
          "Voice clip saved on phone · will process when online.";
        await new Promise((r) => setTimeout(r, 650));
      } else {
        transcript = await transcribe(audioBlob, sample.lang, (partial) => {
          const box = el("live-transcript");
          box.setAttribute("data-empty", "false");
          box.textContent = partial;
        });
      }
    } finally {
      state.isRecording = false;
      state.recordingBlob = null;
      state.recordingSampleKey = null;
      playCue("stop");
      await releaseWakeLock();
      setRecordingUI(false);
    }

    if (state.simOffline) {
      renderHeaderAndToggles();
      renderRecordTab();
      return;
    }

    await processTranscriptToReview(transcript, queueId, locationHint);
  }

  function setRecordingUI(active, resetText) {
    const recBtn = el("record-btn");
    const wave = el("waveform");
    recBtn.classList.toggle("is-recording", active);
    recBtn.setAttribute("aria-pressed", String(active));
    el("record-icon-mic").classList.toggle("hidden", active);
    el("record-icon-stop").classList.toggle("hidden", !active);
    el("record-btn-odia").textContent = active ? "ଶୁଣୁଛି…" : "କଥା କୁହନ୍ତୁ";
    el("record-btn-en").textContent = active
      ? "Listening… tap to finish"
      : "Tap to speak · Record visit";
    wave.setAttribute("data-active", String(active));

    if (resetText !== undefined) {
      const box = el("live-transcript");
      box.setAttribute("data-empty", resetText ? "false" : "true");
      box.textContent =
        resetText ||
        "Listening…";
    }
  }

  async function processTranscriptToReview(rawTranscript, queueId, locationHint) {
    const match = matchHousehold(rawTranscript, state.households, locationHint);

    if (match.status === "ambiguous") {
      state.pendingDisambig = {
        rawTranscript,
        queueId,
        candidates: match.candidates,
        promptEn: match.promptEn,
        promptOdia: match.promptOdia,
        locationNote: match.locationNote
      };
      renderRecordTab();
      speakText(match.promptEn, "en-IN");
      el("disambig-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }

    if (match.status === "unmatched") {
      // Offer quick selection of Ward 4 households so worker isn't stuck
      state.pendingDisambig = {
        rawTranscript,
        queueId,
        candidates: state.households.slice(0, 4),
        promptEn: "Which household is this visit for?",
        promptOdia: "ଏହି ଭେଟ କେଉଁ ଘର ପାଇଁ?",
        locationNote: match.matchReason
      };
      renderRecordTab();
      return;
    }

    openDraftForHousehold(match.household, rawTranscript, queueId, match.matchReason);
  }

  function resolveDisambiguation(hhId) {
    if (!state.pendingDisambig) return;
    const hh = state.households.find((h) => h.hhId === hhId);
    if (!hh) return;
    const { rawTranscript, queueId } = state.pendingDisambig;
    state.pendingDisambig = null;
    renderRecordTab();
    openDraftForHousehold(
      hh,
      rawTranscript,
      queueId,
      `Selected by worker: ${hh.headName}, ${hh.sahi} (${hh.hhId}).`
    );
  }

  function openDraftForHousehold(hh, rawTranscript, queueId, matchReason) {
    const parsed = parseVisitForHousehold(rawTranscript, hh);
    state.activeDraft = {
      hhId: hh.hhId,
      queueId: queueId || null,
      matchReason,
      parsed,
      rawTranscript
    };
    state.lastUndoRecord = null;
    openHouseholdCard(hh.hhId, "confirm");
    speakText(parsed.odiaCaption, "or-IN");
  }

  async function handleOfflineToggleChange(isOffline) {
    state.simOffline = isOffline;
    saveFlag(LS_KEYS.simOffline, isOffline);

    if (!isOffline) {
      // Transition queued offline clips to ready for review
      const queued = state.audioQueue.filter((q) => q.status === "queued");
      for (const item of queued) {
        item.status = "ready";
        await dbPut("audioQueue", item);
      }
      await refreshDataFromDB();
    }

    renderHeaderAndToggles();
    renderRecordTab();
  }

  async function reviewNextQueuedVisit() {
    const readyItem = state.audioQueue.find((q) => q.status === "ready");
    if (!readyItem) return;

    const blob = readyItem.blob || createDemoAudioBlob(readyItem.transcriptHint || DEMO_SAMPLES.v1.text);
    if (readyItem.transcriptHint) {
      demoBlobTexts.set(blob, readyItem.transcriptHint);
    }

    const transcript = await transcribe(blob, "or-IN", (partial) => {
      const box = el("live-transcript");
      box.setAttribute("data-empty", "false");
      box.textContent = partial;
    });

    await processTranscriptToReview(
      transcript,
      readyItem.id,
      readyItem.locationHint || getSimulatedLocationHint(state.simMidway)
    );
  }

  // =========================================================================
  // SAVE VISIT, DELETE VOICE CLIP & 10-SECOND UNDO
  // =========================================================================

  async function saveActiveDraft() {
    const draft = state.activeDraft;
    if (!draft) return;

    const hhIndex = state.households.findIndex((h) => h.hhId === draft.hhId);
    if (hhIndex === -1) return;

    // Deep snapshot for Undo
    const prevHousehold = JSON.parse(JSON.stringify(state.households[hhIndex]));
    const updatedHousehold = JSON.parse(JSON.stringify(prevHousehold));

    let visitWeight = null;
    let visitMuac = null;
    const immParts = [];
    const ancParts = [];
    const summaryParts = [];
    const flagParts = [];
    let primaryMemberName = updatedHousehold.headName;

    for (const c of draft.parsed.changes) {
      const member = (updatedHousehold.members || []).find(
        (m) => m.id === c.memberId
      );
      if (c.memberName && primaryMemberName === updatedHousehold.headName) {
        primaryMemberName = c.memberName;
      }

      if (c.fieldType === "weight") {
        visitWeight = c.value;
        if (member) member.weightKg = c.value;
        summaryParts.push(`${c.memberName} weight ${c.value} kg`);
        if (c.growthWatchLine) flagParts.push(c.growthWatchLine);
        if (c.severity === "amber" || c.severity === "red") {
          flagParts.push(`${c.statusWord}: weight ${c.value} kg`);
        }
      } else if (c.fieldType === "muac") {
        visitMuac = c.value;
        if (member) member.muacCm = c.value;
        summaryParts.push(`${c.memberName} MUAC ${c.value} cm`);
        if (c.severity === "amber" || c.severity === "red") {
          flagParts.push(`${c.statusWord}: MUAC ${c.value} cm`);
        }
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
        summaryParts.push(`${c.label}: ${c.value}`);
      }
    }

    const newVisit = {
      id: `visit-${Date.now()}`,
      hhId: updatedHousehold.hhId,
      createdAt: Date.now(),
      confirmed: true,
      memberName: primaryMemberName,
      weightKg: visitWeight,
      muacCm: visitMuac,
      immunisation: immParts.join(", "),
      ancInfo: ancParts.join("; ") || updatedHousehold.careReminderEn || "",
      summary:
        summaryParts.length > 0
          ? summaryParts.join("; ")
          : "Doorstep visit confirmed · no changes",
      note: draft.parsed.cleanedTranscript,
      flagLabel: flagParts.join(" · ")
    };

    // Update summary note on household card for Ward list visibility
    if (summaryParts.length > 0) {
      updatedHousehold.summaryNote = summaryParts.join(" · ");
    }

    // Persist visit & updated household, and DELETE voice clip from IndexedDB
    let deletedQueueRecord = null;
    if (draft.queueId) {
      deletedQueueRecord =
        state.audioQueue.find((q) => q.id === draft.queueId) || null;
      await dbDelete("audioQueue", draft.queueId);
    }
    await dbPut("visits", newVisit);
    await dbPut("households", updatedHousehold);
    await refreshDataFromDB();

    // Clear active draft & start 10-second Undo countdown
    const savedDraftCopy = draft;
    state.activeDraft = null;

    if (state.lastUndoRecord && state.lastUndoRecord.timerId) {
      clearInterval(state.lastUndoRecord.timerId);
    }

    state.lastUndoRecord = {
      hhId: updatedHousehold.hhId,
      visitId: newVisit.id,
      prevHousehold,
      prevDraft: savedDraftCopy,
      deletedQueueRecord,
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
      if (state.activeTab === "ward" && state.selectedHhId) {
        renderHouseholdCard();
      }
    }, 1000);

    playCue("stop");
    renderHeaderAndToggles();
    renderHouseholdCard();
  }

  async function undoLastSave() {
    const rec = state.lastUndoRecord;
    if (!rec) return;

    if (rec.timerId) {
      clearInterval(rec.timerId);
    }
    await dbDelete("visits", rec.visitId);
    await dbPut("households", rec.prevHousehold);
    if (rec.deletedQueueRecord) {
      await dbPut("audioQueue", rec.deletedQueueRecord);
    }

    state.activeDraft = rec.prevDraft;
    state.lastUndoRecord = null;
    await refreshDataFromDB();
    renderHeaderAndToggles();
    renderHouseholdCard();
  }

  // =========================================================================
  // LARGE NUMERIC KEYPAD FOR VALUE CORRECTION
  // =========================================================================

  function openKeypadForChange(changeId) {
    if (!state.activeDraft) return;
    const change = state.activeDraft.parsed.changes.find(
      (c) => c.id === changeId
    );
    if (!change) return;

    state.keypadTarget = {
      changeId,
      valueStr: String(change.value),
      label: change.label,
      unit: change.unit || ""
    };

    el("keypad-title").textContent = change.label;
    el("keypad-subtitle").textContent =
      change.beforeValue !== null && change.beforeValue !== undefined
        ? `Previous recorded value: ${change.beforeValue} ${change.unit}`
        : "Enter corrected measurement";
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
      if (!cur.includes(".")) {
        cur = cur + ".";
      }
    } else {
      if (cur === "0") {
        cur = key;
      } else if (cur.length < 6) {
        cur = cur + key;
      }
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
      const evalRes = evaluateMetricFlags(change.fieldType, change.value, member);
      change.severity = evalRes.severity;
      change.statusWord = evalRes.statusWord;
      change.reason = evalRes.reason;
      if (evalRes.growthWatchLine !== undefined) {
        change.growthWatchLine = evalRes.growthWatchLine;
      }
    }

    closeKeypad();
    renderHouseholdCard();
  }

  // =========================================================================
  // TAB 3: FORM-FILLER HELPER & SUPERVISOR REGISTER (EXCEL + PREVIEW)
  // =========================================================================

  function getLatestConfirmedVisit() {
    const confirmed = state.visits.filter((v) => v.confirmed);
    if (confirmed.length > 0) {
      return confirmed[0];
    }
    return state.visits[0] || null;
  }

  function renderExportTab() {
    renderFormFillerHelper();
    renderSupervisorRegisterControls();
  }

  function renderFormFillerHelper() {
    const latestVisit = getLatestConfirmedVisit();
    const sourceEl = el("form-filler-source");
    const groupsEl = el("form-filler-groups");

    if (!latestVisit) {
      sourceEl.textContent = "No visits recorded yet.";
      groupsEl.innerHTML = "";
      return;
    }

    const hh =
      state.households.find((h) => h.hhId === latestVisit.hhId) || {};
    const memberObj = (hh.members || []).find(
      (m) => m.name === latestVisit.memberName || m.shortName === latestVisit.memberName
    );
    const pregMember = (hh.members || []).find(
      (m) => m.pregnantMonths !== undefined
    );

    sourceEl.textContent = `${hh.hhId || latestVisit.hhId} · ${hh.headName || ""} · ${formatDateDisplay(latestVisit)}`;

    const portalGroups = [
      {
        title: "1. Household",
        fields: [
          { label: "Household ID", value: hh.hhId || latestVisit.hhId },
          { label: "Head of Household", value: hh.headName || "—" },
          { label: "Hamlet / Sahi", value: hh.sahi || "—" },
          { label: "Visit Date", value: formatIsoDate(latestVisit) }
        ]
      },
      {
        title: "2. Member",
        fields: [
          { label: "Member Name", value: latestVisit.memberName || hh.headName || "—" },
          {
            label: "Relation / Age",
            value: memberObj
              ? `${memberObj.relation || "Member"}, ${memberObj.ageLabel || ""}`
              : "Household member"
          }
        ]
      },
      {
        title: "3. Growth Monitoring",
        fields: [
          {
            label: "Weight (kg)",
            value:
              latestVisit.weightKg !== null && latestVisit.weightKg !== undefined
                ? `${latestVisit.weightKg} kg`
                : "Not measured"
          },
          {
            label: "MUAC (cm)",
            value:
              latestVisit.muacCm !== null && latestVisit.muacCm !== undefined
                ? `${latestVisit.muacCm} cm`
                : "Not measured"
          },
          {
            label: "Immunisation / Drops",
            value: latestVisit.immunisation || "None recorded"
          },
          {
            label: "Growth Flag / Note",
            value: latestVisit.flagLabel || "Normal"
          }
        ]
      },
      {
        title: "4. Maternal ANC",
        fields: [
          {
            label: "Pregnant Woman",
            value: pregMember
              ? `${pregMember.name} (${pregMember.pregnantMonths} months)`
              : "None in household"
          },
          {
            label: "ANC Status / Reminder",
            value:
              latestVisit.ancInfo ||
              (pregMember && pregMember.ancStatus) ||
              hh.careReminderEn ||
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
                <span class="portal-field-label">${escapeHtml(f.label)}</span>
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

  function buildRegisterRows() {
    const mask = state.maskNames;
    const hhMap = new Map(state.households.map((h) => [h.hhId, h]));

    return state.visits.map((v) => {
      const hh = hhMap.get(v.hhId) || {};
      const householdLabel = mask ? v.hhId : hh.headName || v.hhId;
      const memberLabel = mask ? `${v.hhId} member` : v.memberName || "—";
      const immAnc = [v.immunisation, v.ancInfo].filter(Boolean).join(" | ") || "—";
      return {
        Date: formatIsoDate(v),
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

  function renderSupervisorRegisterControls() {
    el("mask-opt-include").classList.toggle("active", !state.maskNames);
    el("mask-opt-include").setAttribute("aria-checked", String(!state.maskNames));
    el("mask-opt-mask").classList.toggle("active", state.maskNames);
    el("mask-opt-mask").setAttribute("aria-checked", String(state.maskNames));

    const modeNote = state.maskNames
      ? "Household and member names masked as HH-ID."
      : "Household names included in register.";
    el("register-summary-line").textContent =
      `${state.visits.length} visits across ${state.households.length} Ward 4 households · ${modeNote}`;
  }

  function openRegisterPreviewModal() {
    const rows = buildRegisterRows();
    const tbody = el("register-preview-tbody");
    tbody.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td>${escapeHtml(r.Date)}</td>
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

    el("register-modal-subtitle").textContent = state.maskNames
      ? `Ward 4, Khordha · ${rows.length} rows · Names masked as HH-ID`
      : `Ward 4, Khordha · ${rows.length} rows · Household names included`;

    el("register-modal").classList.remove("hidden");
  }

  function downloadRegisterExcel() {
    const statusEl = el("export-status-msg");
    if (typeof window.XLSX === "undefined") {
      statusEl.textContent =
        "Excel library is still loading or unavailable offline. Use Preview register.";
      statusEl.classList.remove("hidden");
      return;
    }

    const rows = buildRegisterRows();
    const ws = window.XLSX.utils.json_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Ward4_Register");
    const today = new Date().toISOString().slice(0, 10);
    const suffix = state.maskNames ? "masked" : "named";
    const filename = `KathaBarta_Ward4_${suffix}_${today}.xlsx`;
    window.XLSX.writeFile(wb, filename);

    statusEl.textContent = `Downloaded ${filename} (${rows.length} rows).`;
    statusEl.classList.remove("hidden");
  }

  // =========================================================================
  // MICROPHONE PERMISSION & TYPE INSTEAD HANDLING
  // =========================================================================

  function openTypeInstead(prefillText) {
    el("mic-explain-box").classList.add("hidden");
    el("type-panel").classList.remove("hidden");
    el("type-error").classList.add("hidden");
    if (typeof prefillText === "string") {
      el("type-input").value = prefillText;
    }
    el("type-input").focus();
  }

  async function handleRecordButtonClick() {
    if (!state.demoMode && !CONFIG.WORKER_URL) {
      renderRecordTab();
      return;
    }

    if (state.demoMode) {
      // In Demo Mode, show one-line Odia mic explanation before the first request
      if (!state.micExplained) {
        el("mic-explain-box").classList.remove("hidden");
        return;
      }
      await runDemoSampleOrRecord(null);
      return;
    }

    // Non-demo live flow (only active when CONFIG.WORKER_URL is set later)
    if (!state.micExplained) {
      el("mic-explain-box").classList.remove("hidden");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      const locHint = await getLocationHint();
      el("location-chip-text").textContent = locHint.statusText;
    } catch (_deniedErr) {
      openTypeInstead();
    }
  }

  // =========================================================================
  // VISIBILITYCHANGE PARTIAL CLIP SAVE
  // =========================================================================

  function bindVisibilityPersistence() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state.isRecording && state.recordingBlob) {
        const partialId = `partial-${Date.now()}`;
        const partialRec = {
          id: partialId,
          blob: state.recordingBlob,
          mimeType: state.recordingBlob.type || "audio/wav",
          sampleKey: state.recordingSampleKey || "v1",
          transcriptHint:
            (DEMO_SAMPLES[state.recordingSampleKey] &&
              DEMO_SAMPLES[state.recordingSampleKey].text) ||
            DEMO_SAMPLES.v1.text,
          locationHint: getSimulatedLocationHint(state.simMidway),
          status: "queued",
          createdAt: Date.now()
        };
        dbPut("audioQueue", partialRec).catch(() => {});
        releaseWakeLock();
      }
    });
  }

  // =========================================================================
  // SERVICE WORKER & PWA INSTALL PROMPT
  // =========================================================================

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
    // Bottom nav
    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    // Privacy-first bottom sheet
    el("privacy-btn").addEventListener("click", () => {
      el("privacy-sheet").classList.remove("hidden");
    });
    el("privacy-close-btn").addEventListener("click", () => {
      el("privacy-sheet").classList.add("hidden");
    });
    el("privacy-sheet").addEventListener("click", (e) => {
      if (e.target === el("privacy-sheet")) {
        el("privacy-sheet").classList.add("hidden");
      }
    });

    // Demo strip toggles
    el("toggle-demo-mode").addEventListener("change", (e) => {
      state.demoMode = e.target.checked;
      saveFlag(LS_KEYS.demoMode, state.demoMode);
      renderRecordTab();
    });

    el("toggle-offline").addEventListener("change", (e) => {
      handleOfflineToggleChange(e.target.checked);
    });

    el("toggle-midway").addEventListener("change", (e) => {
      state.simMidway = e.target.checked;
      saveFlag(LS_KEYS.simMidway, state.simMidway);
      renderRecordTab();
    });

    window.addEventListener("online", renderHeaderAndToggles);
    window.addEventListener("offline", renderHeaderAndToggles);

    // Sample chips (V1, V2, V3)
    document.querySelectorAll(".sample-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const key = chip.getAttribute("data-sample");
        if (!state.demoMode) {
          state.demoMode = true;
          saveFlag(LS_KEYS.demoMode, true);
          renderHeaderAndToggles();
        }
        runDemoSampleOrRecord(key);
      });
    });

    // Record button & pre-mic explanation
    el("record-btn").addEventListener("click", handleRecordButtonClick);

    el("mic-allow-btn").addEventListener("click", async () => {
      state.micExplained = true;
      saveFlag(LS_KEYS.micExplained, true);
      el("mic-explain-box").classList.add("hidden");
      if (state.demoMode) {
        await runDemoSampleOrRecord(null);
      } else {
        await handleRecordButtonClick();
      }
    });

    el("mic-skip-type-btn").addEventListener("click", () => {
      state.micExplained = true;
      saveFlag(LS_KEYS.micExplained, true);
      openTypeInstead();
    });

    // Type instead
    el("type-instead-btn").addEventListener("click", () => {
      openTypeInstead();
    });

    el("type-cancel-btn").addEventListener("click", () => {
      el("type-panel").classList.add("hidden");
      el("type-error").classList.add("hidden");
    });

    el("type-panel").addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = el("type-input").value.trim();
      if (!val) {
        el("type-error").textContent = "Please type a short visit update first.";
        el("type-error").classList.remove("hidden");
        return;
      }
      el("type-error").classList.add("hidden");
      el("type-panel").classList.add("hidden");

      const box = el("live-transcript");
      box.setAttribute("data-empty", "false");
      box.textContent = val;

      const locHint = getSimulatedLocationHint(state.simMidway);
      if (state.simOffline) {
        const queueId = `typed-${Date.now()}`;
        await dbPut("audioQueue", {
          id: queueId,
          blob: createDemoAudioBlob(val),
          mimeType: "audio/wav",
          sampleKey: "typed",
          transcriptHint: val,
          locationHint: locHint,
          status: "queued",
          createdAt: Date.now()
        });
        await refreshDataFromDB();
        renderHeaderAndToggles();
        renderRecordTab();
        return;
      }

      await processTranscriptToReview(val, null, locHint);
    });

    // Queue Review button
    el("queue-review-btn").addEventListener("click", () => {
      reviewNextQueuedVisit();
    });

    // Disambiguation replay
    el("disambig-replay-btn").addEventListener("click", () => {
      if (state.pendingDisambig) {
        speakText(state.pendingDisambig.promptEn, "en-IN");
      }
    });

    // Ward search & Sahi filter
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

    // Reset Demo Data (inline two-step confirm, no window.confirm)
    el("reset-demo-btn").addEventListener("click", () => {
      el("reset-confirm-bar").classList.remove("hidden");
    });

    el("reset-confirm-no").addEventListener("click", () => {
      el("reset-confirm-bar").classList.add("hidden");
    });

    el("reset-confirm-yes").addEventListener("click", async () => {
      el("reset-confirm-bar").classList.add("hidden");
      await seedDatabaseIfEmpty(true);
      state.activeDraft = null;
      state.pendingDisambig = null;
      state.lastUndoRecord = null;
      state.selectedHhId = null;
      state.v1HintDone = false;
      saveFlag(LS_KEYS.v1HintDone, false);
      await refreshDataFromDB();
      renderHeaderAndToggles();
      renderWardTab();
      renderRecordTab();
    });

    // Household Card navigation & sub-tabs
    el("back-to-ward-btn").addEventListener("click", () => {
      state.selectedHhId = null;
      renderWardTab();
    });

    el("subtab-confirm").addEventListener("click", () => {
      state.activeSubtab = "confirm";
      renderHouseholdCard();
    });

    el("subtab-history").addEventListener("click", () => {
      state.activeSubtab = "history";
      renderHouseholdCard();
    });

    el("empty-record-btn").addEventListener("click", () => {
      switchTab("record");
    });

    // Confirm Update actions
    el("replay-confirm-speech-btn").addEventListener("click", () => {
      if (state.activeDraft) {
        speakText(state.activeDraft.parsed.odiaCaption, "or-IN");
      }
    });

    el("confirm-reply-chip").addEventListener("click", saveActiveDraft);
    el("save-visit-btn").addEventListener("click", saveActiveDraft);

    el("record-again-btn").addEventListener("click", () => {
      state.activeDraft = null;
      switchTab("record");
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
      if (e.target === el("keypad-sheet")) {
        closeKeypad();
      }
    });

    // Helper & Export tab
    el("mask-opt-include").addEventListener("click", () => {
      state.maskNames = false;
      saveFlag(LS_KEYS.maskNames, false);
      renderSupervisorRegisterControls();
    });

    el("mask-opt-mask").addEventListener("click", () => {
      state.maskNames = true;
      saveFlag(LS_KEYS.maskNames, true);
      renderSupervisorRegisterControls();
    });

    el("download-xlsx-btn").addEventListener("click", downloadRegisterExcel);
    el("preview-register-btn").addEventListener("click", openRegisterPreviewModal);

    el("register-close-btn").addEventListener("click", () => {
      el("register-modal").classList.add("hidden");
    });

    el("register-modal").addEventListener("click", (e) => {
      if (e.target === el("register-modal")) {
        el("register-modal").classList.add("hidden");
      }
    });

    // Escape key closes open dialogs
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        el("privacy-sheet").classList.add("hidden");
        el("register-modal").classList.add("hidden");
        closeKeypad();
      }
    });
  }

  async function init() {
    loadFlags();
    await seedDatabaseIfEmpty(false);
    await refreshDataFromDB();
    bindEvents();
    bindVisibilityPersistence();
    initPWA();
    renderHeaderAndToggles();
    renderRecordTab();
  }

  // Expose pure helpers on window for deterministic verification without
  // polluting the UI or adding extra files.
  if (typeof window !== "undefined") {
    window.__KATHABARTA_CORE__ = {
      CONFIG,
      DEMO_SAMPLES,
      buildSeedData,
      scrubSensitiveIds,
      applySelfCorrection,
      parseNumberExpression,
      evaluateMetricFlags,
      matchHousehold,
      parseVisitForHousehold,
      getLocationHint,
      transcribe
    };
    document.addEventListener("DOMContentLoaded", init);
  }
})();
