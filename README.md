# KathaBarta · କଥାବାର୍ତ୍ତା

**A voice-first, offline-first companion for ASHA and Anganwadi health workers in Odisha.**

At a doorstep an ASHA worker taps the mic and speaks the way she would to a colleague:

> "Ramesh Balia ghara, Upar Sahi. Jhia Mili ra weight sadhe atha kilo hela, polio drop neichi, aau stri Mamata 5 masa pregnant achanti."

KathaBarta then:

1. finds the household, asking "which Ramesh Balia, Upar or Tala Sahi?" when two families share a name
2. pulls out the measurements and shows what changed since the last visit (Mili 7.9 → 8.5 kg)
3. reads the summary back aloud in Odia, with numbers lighting up as they're spoken
4. saves on the phone, even without signal

Back online, clips recorded offline are transcribed and written up automatically. A Portal Form Helper then lays the day's visits out field by field for copying into POSHAN Tracker / ANMOL, and a block supervisor sees alerts, workers and portal deadlines across five gram panchayats.

- **Who it's for:** ASHA workers and Anganwadi workers, about 10 lakh ASHAs nationally (figure from general knowledge; verify before citing). The pilot geography is Khordha block, Odisha. Today they keep paper registers at the door and re-type everything into government apps at night.
- **Voice-first:** the record button is the home screen. Speech is the primary input. Typing and a photo of the paper note are fallbacks for when voice can't work.

## Run it

```bash
docker compose up --build
# open http://localhost:8080
```

That's all. **No `.env` and no API keys are needed** to start: the main screen, the demo ward, scripted demo samples and the browser's own speech recognition all work without keys. Features that need a key degrade gracefully, and the voice status in the Privacy sheet says "key not set".

To use the real voice models, copy `.env.example` to `.env`, add keys, and restart:

| Variable | Used for | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Odia speech-to-text (Sarvam Saaras v4) at `/api/stt?lang=od` | browser speech recognition, if the browser has it |
| `GEMINI_API_KEY` | English speech-to-text and all read-back voice (Gemini) at `/api/stt?lang=en`, `/api/tts` | browser voice; many phones have no Odia voice |
| `OPENROUTER_API_KEY` | the "brain": an LLM (default Claude Haiku 5.5) reads each transcript and calls one app function: record a visit, ask which household, create a household, open a screen, read out | rule-based parser only |
| `OPENROUTER_MODEL` | optional model override | `anthropic/claude-haiku-5.5` |
| `KB_PORT` | host port for docker compose (default 8080) | 8080 |

**Testing on a real phone:** the microphone and offline mode need https. `docker compose --profile tunnel up --build` also starts a Cloudflare quick tunnel and prints a public `https://…trycloudflare.com` URL for the phone.

### Try the demo
Tap **Demo** in the header. It opens a practice ward (Keranga Ward 4: 30 households in three Sahis) and a drawer with three scripted samples:

| Sample | Shows |
|---|---|
| **V1** | code-mixed Odia; household match; weight change; read-back |
| **V2** | self-correction mid-sentence ("6 kilo… no, 6.2"); falling weight flagged |
| **V3** | an implausible MUAC (30 cm) caught before it can be saved |

The drawer's **Offline** toggle simulates losing signal; **Supervisor** switches to the block dashboard.

## How it works

```
phone (PWA)                                      server
───────────                                      ──────
MediaRecorder (24 kbps Opus) ──raw audio──► /api/stt ──► Sarvam (Odia) / Gemini (English)
  │                                                  └── keyterms: ward names + Sahis
  ├─ offline? save clip to IndexedDB ─(reconnect)─► /api/stt
  ▼
local parser (Odia + English numbers, self-corrections, units)
  ▼
household matcher (names, aliases, spoken Sahi, GPS hint)
  ▼
change card ── /api/tts (Gemini) ──► read-back
  ▼
IndexedDB (kb_live) ──► Portal Form Helper · Excel register · supervisor view
```

- **Front end:** a vanilla-JS PWA (`index.html`, `app.js`, `styles.css` + `glass.css` theme), with a service worker for offline use and IndexedDB for storage. The demo ward lives in a separate database (`kb_demo`) and never touches real data (`kb_live`).
- **Back end:** `worker.js`, one file that is
  - a Cloudflare Worker
  - run unchanged by `server.js` under docker
  - wrapped by `api/*.js` on Vercel
- **Demo data:** `demo-data.js`, synthetic, loaded only in demo sessions.
- **Fonts:** self-hosted Noto Sans/Serif Oriya, Figtree, Instrument Serif and Geist Mono (OFL, see `fonts/LICENSE.md`).

## Deploy

| Host | How |
|---|---|
| Docker | `docker compose up --build` |
| Vercel | `vercel deploy` (uses `vercel.json`; set `SARVAM_API_KEY` / `GEMINI_API_KEY` as project environment variables) |
| Cloudflare Workers | `npx wrangler deploy` (uses `wrangler.jsonc`; `wrangler secret put SARVAM_API_KEY`) |

## Tests and audits

```bash
node audit/demo-data-check.mjs     # dataset: counts, IDs, WHO plausibility, triage mix
./audit/run.sh                     # cross-browser matrix in Playwright (needs the compose app running)
./audit/run.sh ux-crawl            # taps every control on 18 screens, reports dead ones
./audit/run.sh mobile-check        # covered controls, clipped text, iOS input zoom at 320-390 px
```

`docs/AUDIT.md` has the full cross-device UI/UX/product audit and the status of every finding.

Pitch deck: [`docs/KathaBarta-pitch-deck.pdf`](docs/KathaBarta-pitch-deck.pdf) (source: `docs/deck/deck.html`, rendered by `docs/deck/render.mjs`).

## Limits, honestly

- No official write API exists for e-ASHA, POSHAN Tracker or ANMOL, so the Portal Form Helper is a guided copy bridge, not an integration.
- The read-back and the change card are there so a person confirms every value. Nothing is saved without a tap.
- Odia speech recognition quality depends on Sarvam; place names and family names use ward-specific key terms to help.
- All demo people, households and IDs are invented.
