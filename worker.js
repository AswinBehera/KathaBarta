const DEFAULT_KEYTERMS = [
  "Upar Sahi", "Tala Sahi", "Khordha", "Mamata", "MUAC", "HBNC", "IFA",
  "POSHAN", "Td-2", "Hb", "Ramesh Balia", "Anita Das", "Mamata Behera",
  "Kanhei Sahu", "Riya", "Mili", "ପୋଲିଓ ବୁନ୍ଦା", "ମମତା", "ଉପର ସାହି", "ତଳ ସାହି"
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function normalizeAudioMime(rawHeader) {
  const base = String(rawHeader || "audio/webm").split(";")[0].trim().toLowerCase();
  if (!base || base === "application/octet-stream" || base === "video/webm") return "audio/webm";
  if (base === "video/mp4" || base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "video/ogg") return "audio/ogg";
  return base;
}

function extForMime(mime) {
  if (mime.includes("mp4") || mime.includes("aac")) return "mp4";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

function wrapPcmAsWav(pcm, sampleRate = 24000, channels = 1, bits = 16) {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  const byteRate = sampleRate * channels * (bits / 8);
  writeStr(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, byteRate, true);
  v.setUint16(32, channels * (bits / 8), true);
  v.setUint16(34, bits, true);
  writeStr(36, "data");
  v.setUint32(40, pcm.length, true);
  const wav = new Uint8Array(44 + pcm.length);
  wav.set(new Uint8Array(header), 0);
  wav.set(pcm, 44);
  return wav;
}

function parseKeyterms(headerVal) {
  try {
    const parsed = headerVal ? JSON.parse(decodeURIComponent(headerVal)) : [];
    const merged = [...new Set([...DEFAULT_KEYTERMS, ...(Array.isArray(parsed) ? parsed : [])])];
    return merged
      .map(s => String(s).trim())
      .filter(s => s.length > 0 && s.length <= 64)
      .slice(0, 50);
  } catch {
    return DEFAULT_KEYTERMS;
  }
}

async function handleSTT(request, env, url) {
  const lang = (url.searchParams.get("lang") || request.headers.get("x-lang") || "od").toLowerCase();
  const mime = normalizeAudioMime(request.headers.get("content-type"));
  const audioBuf = await request.arrayBuffer();

  if (!audioBuf || audioBuf.byteLength < 200) {
    return json({ error: "Audio clip is empty or too short." }, 400);
  }
  if (audioBuf.byteLength > 10 * 1024 * 1024) {
    return json({ error: "Audio clip exceeds 10 MB limit." }, 413);
  }

  const sarvamKey = String(env.SARVAM_API_KEY || "").trim();
  const keyterms = JSON.stringify(parseKeyterms(request.headers.get("x-keyterms")));

  async function sarvamSTT(languageCode, mode) {
    const form = new FormData();
    form.append("file", new Blob([audioBuf], { type: mime }), `visit.${extForMime(mime)}`);
    form.append("model", "saaras:v4");
    form.append("language_code", languageCode);
    form.append("mode", mode);
    form.append("keyterms", keyterms);
    const res = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": sarvamKey },
      body: form,
      signal: AbortSignal.timeout(20000)
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  // 1. Odia STT -> Sarvam Saaras v4 (od-IN + codemix + keyterms)
  if (lang !== "en") {
    if (!sarvamKey) return json({ error: "SARVAM_API_KEY not set", fallback: true }, 503);
    const { res, data } = await sarvamSTT("od-IN", "codemix");
    if (!res.ok) {
      return json({ error: "Sarvam STT failed", status: res.status, detail: data }, res.status);
    }
    return json({
      transcript: String(data.transcript || "").trim(),
      language_code: data.language_code || "od-IN",
      request_id: data.request_id || null,
      provider: "sarvam:saaras:v4"
    });
  }

  // 2. English STT -> Sarvam first when its key is set (2-3 s, handles
  //    Indian-English code-mixing and the ward keyterms). Gemini below is the
  //    fallback; on Vercel it ran past the 30 s function limit.
  let sarvamEnNote = null;
  if (sarvamKey) {
    try {
      const { res, data } = await sarvamSTT("en-IN", "transcribe");
      if (!res.ok) {
        // Keep Sarvam's own error text (never the key) for the response.
        sarvamEnNote = { status: res.status, message: (data && (data.error?.message || data.message || data.detail)) || null };
      }
      if (res.ok && String(data.transcript || "").trim()) {
        return json({
          transcript: String(data.transcript).trim(),
          language_code: data.language_code || "en-IN",
          request_id: data.request_id || null,
          provider: "sarvam:saaras:v4"
        });
      }
    } catch (e) {
      sarvamEnNote = { status: 0, message: String(e && e.name) };
    }
  }

  // 2. English STT -> Gemini 3.8 Flash (with 429/503 failover to Gemini 3.5 Flash-Lite)
  const geminiKey = String(env.GEMINI_API_KEY || "").trim();
  if (!geminiKey) return json({ error: "GEMINI_API_KEY not set", fallback: true }, 503);

  const b64 = bytesToBase64(new Uint8Array(audioBuf));
  const sttTargets = [
    {
      model: "gemini-3.8-flash",
      generationConfig: {
        maxOutputTokens: 1024,
        thinkingConfig: { thinkingLevel: "LOW" }
      }
    },
    {
      model: "gemini-3.5-flash-lite",
      generationConfig: {
        maxOutputTokens: 1024
      }
    }
  ];

  let lastStatus = 502;
  let lastDetail = null;

  for (const target of sttTargets) {
    // Each model gets 12 s, so a slow one fails over instead of hitting the
    // host's function time limit.
    let res;
    try {
      res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${target.model}:generateContent`,
      {
        signal: AbortSignal.timeout(12000),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey
        },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { inlineData: { mimeType: mime, data: b64 } },
              {
                text: "Transcribe this short rural maternal/child health doorstep visit verbatim in English. Preserve Indian personal names, hamlet names (Upar Sahi, Tala Sahi, Bhoi Sahi), decimals, weights (kg), MUAC (cm), and Hb values accurately. Output only the raw transcript with no markdown, quotes, or commentary."
              }
            ]
          }],
          generationConfig: target.generationConfig
        })
      }
    );
    } catch (_timeoutOrNetwork) {
      lastStatus = 504;
      lastDetail = { error: `${target.model} timed out` };
      continue;
    }

    const data = await res.json().catch(() => ({}));
    if (res.status === 429 || res.status === 503) {
      lastStatus = res.status;
      lastDetail = data;
      continue;
    }
    if (!res.ok) {
      return json({ error: "Gemini STT failed", model: target.model, status: res.status, detail: data }, res.status);
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const transcript = parts
      .filter(p => !p.thought && typeof p.text === "string")
      .map(p => p.text)
      .join(" ")
      .trim();

    return json({
      transcript,
      language_code: "en-IN",
      provider: target.model,
      ...(sarvamEnNote ? { sarvam_fallback_reason: sarvamEnNote } : {})
    });
  }

  return json({ error: "Gemini STT temporarily overloaded/rate-limited", status: lastStatus, detail: lastDetail, fallback: true }, lastStatus);
}

async function handleTTS(request, env) {
  const geminiKey = String(env.GEMINI_API_KEY || "").trim();
  if (!geminiKey) return json({ error: "GEMINI_API_KEY not set", fallback: true }, 503);

  const body = await request.json().catch(() => ({}));
  const cleanText = String(body.text || "").trim().slice(0, 600);
  const voice = String(body.voice || "Kore").trim() || "Kore";
  if (!cleanText) return json({ error: "Missing text" }, 400);

  // Odia + English TTS -> Gemini 3.8 Flash-Lite TTS (with 429/503 failover to Gemini 3.8 Flash TTS)
  const models = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
  let lastStatus = 429;
  let lastDetail = null;

  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: cleanText }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { voice } }
          }
        })
      }
    );

    const data = await res.json().catch(() => ({}));
    if (res.status === 429 || res.status === 503) {
      lastStatus = res.status;
      lastDetail = data;
      continue;
    }
    if (!res.ok) {
      return json({ error: "Gemini TTS failed", model, status: res.status, detail: data }, res.status);
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const part = parts.find(p => p.inlineData?.data);
    if (!part) {
      return json({ error: "No audio returned by Gemini TTS", model, detail: data }, 502);
    }

    const rawMime = String(part.inlineData.mimeType || "audio/wav").toLowerCase();
    let audioBytes = base64ToBytes(part.inlineData.data);
    let outMime = rawMime.split(";")[0].trim() || "audio/wav";

    if (rawMime.includes("l16") || rawMime.includes("pcm")) {
      const rateMatch = rawMime.match(/rate=(\d+)/);
      audioBytes = wrapPcmAsWav(audioBytes, rateMatch ? Number(rateMatch[1]) : 24000, 1, 16);
      outMime = "audio/wav";
    }

    return new Response(audioBytes, {
      status: 200,
      headers: {
        "Content-Type": outMime,
        "Cache-Control": "no-store",
        "X-TTS-Model": model
      }
    });
  }

  return json({ error: "Gemini TTS rate-limited/overloaded", status: lastStatus, detail: lastDetail, fallback: true }, lastStatus);
}

// ---------------------------------------------------------------------------
// /api/understand: the "brain". An LLM (via OpenRouter) reads the transcript
// with the worker's ward as context and calls ONE app function. It decides
// intent and normalises the speech; it never writes data itself. The app's
// own parser, the change card and the worker's confirmation still decide
// what is saved, so a model mistake cannot store a wrong value.
// ---------------------------------------------------------------------------
const DEFAULT_LLM_MODEL = "anthropic/claude-haiku-5.5";

const BRAIN_TOOLS = [
  {
    name: "record_visit",
    description: "The worker is reporting a doorstep visit to an EXISTING household in the ward list (measurements, vaccines, pregnancy, notes).",
    parameters: {
      type: "object",
      properties: {
        hhId: { type: "string", description: "hhId from the ward list. Use the Sahi she said (or GPS sahi) to choose between same-name heads." },
        normalized_transcript: { type: "string", description: "Rewrite as short clear sentences in Odia-English the app parser understands, e.g. 'Ramesh Balia ghara, Upar Sahi. Mili weight 8.5 kg. Mili polio drop given. Mamata 5 months pregnant.' Start with '<head name> ghara, <Sahi>.' Keep every number EXACTLY as spoken (apply her own corrections like 'no, 6.2'). Never invent values." },
        confidence: { type: "number", description: "0-1" }
      },
      required: ["hhId", "normalized_transcript"]
    }
  },
  {
    name: "ask_which_household",
    description: "Several households match and the speech does not say which (e.g. two heads with the same name and no Sahi).",
    parameters: {
      type: "object",
      properties: {
        candidate_hhIds: { type: "array", items: { type: "string" } },
        question_or: { type: "string", description: "Short question in Odia script" },
        question_en: { type: "string" }
      },
      required: ["candidate_hhIds", "question_or", "question_en"]
    }
  },
  {
    name: "new_household",
    description: "The worker describes a household that is NOT in the ward list.",
    parameters: {
      type: "object",
      properties: {
        head_name: { type: "string" },
        sahi: { type: "string" },
        normalized_transcript: { type: "string", description: "Short sentences with digits and parser field words, e.g. 'Gopal Sethi ghara, Bhoi Sahi. New household. Son Raju weight 9 kg.' Keep every value exactly as spoken." }
      },
      required: ["head_name", "normalized_transcript"]
    }
  },
  {
    name: "open_screen",
    description: "A navigation command, not a visit report: open a screen or a household.",
    parameters: {
      type: "object",
      properties: {
        screen: { type: "string", enum: ["record", "ward", "helper", "map", "mamata_list", "household", "supervisor"] },
        hhId: { type: "string", description: "Only for screen=household" }
      },
      required: ["screen"]
    }
  },
  {
    name: "read_out",
    description: "She asks to hear something read aloud.",
    parameters: {
      type: "object",
      properties: { what: { type: "string", enum: ["priority_visits", "mamata_list"] } },
      required: ["what"]
    }
  },
  {
    name: "not_understood",
    description: "Speech is empty, noise, or unrelated to the app.",
    parameters: {
      type: "object",
      properties: { reply_or: { type: "string" }, reply_en: { type: "string" } },
      required: ["reply_or", "reply_en"]
    }
  }
];

const BRAIN_SYSTEM = `You are the brain of KathaBarta, a voice app for ASHA and Anganwadi health workers in Odisha, India. Workers speak Odia, English, or a code-mix (Odia written in Latin or Odia script). You receive the speech-to-text transcript (it may contain recognition errors in names) and the worker's ward list. Call exactly ONE function.
- Visit reports go to record_visit (existing household) or new_household. Match names phonetically (Baliya = Balia, Mamta = Mamata). Pick the household whose head or members match; use the spoken Sahi to separate same-name heads; if a same-name head has no Sahi said, call ask_which_household.
- Keep every value exactly as spoken, applying her self-corrections. Never add measurements she did not say.
- In normalized_transcript write numbers as digits and use the field words the parser knows: weight ... kg, MUAC ... cm, Hb ..., ... months pregnant, polio drop given, Td-1/Td-2 given, IFA given (e.g. "nau kilo" -> "weight 9 kg", "sadhe atha kilo" -> "weight 8.5 kg", "chha point dui" -> "6.2").
- Commands like "open map", "Mamata Diwas list", "go to helper", "open Ramesh Balia's house" go to open_screen.
- Requests to hear something go to read_out: "priority suna", "aaji kaha ghare jibaku achhi", "today's visits", "kie kie bakі achhanti" -> priority_visits; "Mamata Diwas list padha/suna" -> mamata_list.
- Anything else: not_understood with a short polite reply.`;

async function handleUnderstand(request, env) {
  const key = String(env.OPENROUTER_API_KEY || "").trim();
  if (!key) return json({ error: "OPENROUTER_API_KEY not set", fallback: true }, 503);
  const body = await request.json().catch(() => ({}));
  const transcript = String(body.transcript || "").trim().slice(0, 4000);
  if (!transcript) return json({ error: "Missing transcript" }, 400);
  const ward = Array.isArray(body.households) ? body.households.slice(0, 200) : [];
  const model = String(env.OPENROUTER_MODEL || DEFAULT_LLM_MODEL).trim();
  const t0 = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "X-Title": "KathaBarta"
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 600,
      tools: BRAIN_TOOLS.map((t) => ({ type: "function", function: t })),
      tool_choice: "required",
      messages: [
        { role: "system", content: BRAIN_SYSTEM },
        {
          role: "user",
          content: `Ward list (JSON): ${JSON.stringify(ward)}\nGPS nearest Sahi: ${String(body.gpsSahi || "unknown")}\nUI language: ${body.lang === "en" ? "English" : "Odia"}\nTranscript: ${transcript}`
        }
      ]
    })
  }).catch((e) => ({ ok: false, status: 504, json: async () => ({ error: String(e && e.name) }) }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: "LLM call failed", status: res.status, detail: data, fallback: true }, 502);
  const call = data?.choices?.[0]?.message?.tool_calls?.[0]?.function;
  if (!call || !call.name) return json({ error: "No function call returned", fallback: true }, 502);
  let args = {};
  try {
    args = typeof call.arguments === "string" ? JSON.parse(call.arguments) : call.arguments || {};
  } catch (_e) {
    return json({ error: "Bad function arguments", fallback: true }, 502);
  }
  return json({ action: call.name, args, model, ms: Date.now() - t0 });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      if (url.pathname === "/api/health") {
        const sarvam = Boolean(String(env.SARVAM_API_KEY || "").trim());
        const gemini = Boolean(String(env.GEMINI_API_KEY || "").trim());
        const llm = Boolean(String(env.OPENROUTER_API_KEY || "").trim());
        return json({ ok: sarvam && gemini, sarvam, gemini, llm });
      }

      if (url.pathname === "/api/stt") {
        if (request.method !== "POST") return json({ error: "Use POST /api/stt" }, 405);
        return await handleSTT(request, env, url);
      }

      if (url.pathname === "/api/understand") {
        if (request.method !== "POST") return json({ error: "Use POST /api/understand" }, 405);
        return await handleUnderstand(request, env);
      }

      if (url.pathname === "/api/tts") {
        if (request.method !== "POST") return json({ error: "Use POST /api/tts" }, 405);
        return await handleTTS(request, env);
      }

      if (env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      return json({ error: "Worker internal error", detail: String(err?.message || err) }, 500);
    }
  }
};
