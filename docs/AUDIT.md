# KathaBarta cross-device audit

**Date:** 30 Nov 2026 · **Build audited:** `main` @ `39aca82` · **Lenses:** product, UX, UI, engineering

## Verdict

**The demo works everywhere we tested. The field promise works nowhere yet.**

The layout holds from 320 px to 1440 px on Chromium, WebKit and Firefox with
zero horizontal overflow, Odia renders correctly, the service worker reloads
the app offline, and the scripted demo runs end to end on every engine with
persistent storage. A judge on a laptop or an Android phone will see a
polished app.

An ASHA worker in Ward 4 would not get what the pitch describes. The
"offline-first Odia voice" loop is not connected: the Sarvam/Gemini worker
exists but the app never calls it, and audio recorded offline is never
transcribed later. On top of that, two bugs on the capture path made live
recording feel broken (an 8 s dead wait after every stop, and a permanent
lock-up in Safari Private Browsing). Those two are fixed in this PR set; the
wiring gap is the top open item.

## Status after the fix pass (30 Nov 2026, later the same day)

Every finding below now has a status. The fixes land as a stack of PRs on
top of #1–#4: `feat/voice-backend` → `fix/ux-flow-copy` → `fix/ui-polish` →
`feat/neo-glass` → `feat/field-mechanics` → `feat/demo-data` →
`docs/audit-status`.

| # | Finding | Status | Where |
|---|---|---|---|
| 1 | App never called `/api/stt` / `/api/tts` | **Fixed** | feat/voice-backend |
| 2 | Offline clips never transcribed | **Fixed**: transcribed on reconnect (and at start-up) | feat/voice-backend |
| 3 | Safari Private Browsing locked the recorder | **Fixed** | #2 |
| 4 | Fixed 8 s wait after stop | **Fixed**: 0.26 s with a GPS fix, 1.3 s without | #2 |
| 5 | SheetJS blocked app start | **Fixed**: 10.6 s → 4.6 s on slow 3G | #3 (+ font work in feat/neo-glass) |
| 6 | `http://` LAN: no mic, misleading copy | **Fixed**: "open the https link"; tunnel profile in #1 | feat/voice-backend, #1 |
| 7 | No Odia TTS voice | **Fixed when keys are set**: read-backs use Gemini TTS via `/api/tts` | feat/voice-backend |
| 8 | Live Odia STT depended on the browser | **Fixed when keys are set**: Sarvam via `/api/stt`; Firefox can now record too | feat/voice-backend |
| 9 | Demo pill needed two taps | **Fixed**: one tap opens the drawer | fix/ux-flow-copy |
| 10 | Pending review called "offline visit" | **Fixed** | fix/ux-flow-copy |
| 11 | Small touch targets | **Fixed**, with a correction (see below) | fix/ui-polish |
| 12 | Large text: pill covered the wordmark | **Fixed** | fix/ui-polish, feat/demo-data |
| 13 | Ward empty state unstyled | **Fixed**, root cause was a CSS class mismatch | fix/ui-polish |
| 14 | axe: contrast + ARIA | **Fixed**: 0 axe violations on all 12 profiles | fix/ui-polish |
| 15 | 10–11.5 px type | **Fixed**: 12 px floor | fix/ui-polish |
| 16 | Landscape height | **Improved**: compact header, nav hides while recording | fix/ui-polish |
| 17 | Developer copy in the drawer | **Fixed** | fix/ux-flow-copy |
| 18 | Supervisor stays phone-width on desktop | **Fixed**: two-column ≥ 1024 px | fix/ui-polish |
| 19 | Fonts from Google's CDN | **Fixed**: self-hosted OFL subsets, display fonts idle-loaded | feat/neo-glass |
| 20 | Safe areas | **Fixed**: `viewport-fit=cover` | fix/ui-polish |

### Found while fixing

Walking the *seeded demo ward*, not just the empty live ward, turned up
bugs the first pass missed:

- **Supervisor "Portal changes" list rendered `undefined (undefined)`** on
  every row: the collector and the renderer disagreed on the shape.
- **Member card lifecycle pill, POSHAN bucket and watch banner were
  silently empty** (`escapeHtml(undefined)` renders `""`), from the same kind
  of field-name drift.
- **The map's Discrepancies toggle never switched**: markup said
  `clinical/discrepancies`, state said `risk/discrepancy`.
- **40 class names used in markup had no CSS rule**, including the Ward
  filter chips, map household rows and supervisor transition rows.
- **The service worker cached `/api/health`** cache-first, so the app kept
  thinking voice keys were missing after they were added.
- **Ward 4 alerts were capped at the first 8 flagged visits**; households
  past that disappeared from the supervisor queue.
- **Duplicate-name disambiguation only worked for the literal "Ramesh
  Balia"**, and the worker register only knew two hard-coded workers.
- **Regression caught and fixed:** after the row styling, the map sheet
  squeezed the map to 2 px once the ward had 30 households.

All of these are fixed. `audit/undefined-scan.mjs` now walks 122 screens
in both languages and finds no `undefined`, `NaN`, `null` or empty badges.

### Corrections to the first pass

- **Touch targets (11) were overstated for the header.** The header pills
  already had invisible 48 px hit areas (`::after`); the first pass measured
  visual size only. The genuinely small controls were the filter chips,
  which had no styles at all.
- **"iPhone SE" in the matrix is the 320 × 568 first generation**, not
  375 px. The harness label is corrected.

### Final matrix (same 12 profiles)

0 px overflow, 0 page errors and 0 axe violations everywhere. The scripted
demo reaches the confirm card on every engine, including WebKit with
private storage. Offline reload works on Chromium and Firefox. The record
button is visible in 4.6 s on slow 3G with a 4× CPU throttle.

![After: phones, home](audit/after-phones-home.png)
![After: map with three Sahis](audit/after-map-three-sahis.png)
![After: portal list with scheme and status](audit/after-portal-list.png)

## How this was tested

Everything below was measured, not eyeballed, using the harness in
[`audit/`](../audit) against the `docker compose` build (see PR for the
container). Re-run with `./audit/run.sh`.

| Profile | Engine | Stands in for |
|---|---|---|
| 360×640 @2x, touch | Chromium | Budget Android (Redmi/Galaxy A class) |
| Pixel 7 (412×915) | Chromium | Mid-range Android |
| 320×568 @2x | Chromium | Smallest phones still in use |
| 640×360 landscape | Chromium | Phone turned sideways |
| 360×640, page zoom 130% | Chromium | Android "Large text" |
| iPhone SE (375×667) | WebKit | Small iPhone |
| iPhone 15 (393×852) | WebKit | Current iPhone |
| iPad Mini (768×1024) | WebKit | Supervisor tablet |
| 360×640 | Firefox | Firefox on Android |
| 1440×900 | Chromium | Supervisor / judge laptop |
| 1280×800 | Firefox, WebKit | Desktop Firefox, Safari |

Each profile walks: Odia home → English home → Ward → Helper → Demo drawer →
scripted sample V1 → Supervisor → live mic (fake audio device) → axe-core
accessibility scan → offline reload. Separate runs cover a slow-3G cold load
(500 kbps, 400 ms RTT, 4× CPU throttle), Google Fonts and SheetJS CDNs being
unreachable, an insecure LAN origin (`http://192.168.x.x:8080`), and Safari
with ephemeral storage.

**Limits.** Playwright's WebKit is close to Safari but is not iOS: it has no
`MediaRecorder` or `SpeechRecognition`, so live voice on iPhone is not
measured here. Container browsers have no Odia TTS voices installed, so
"no Odia voice" is confirmed for these engines only. Both are listed under
*needs an on-device check*.

## Compatibility matrix

| | Layout 320–1440 | Scripted demo | Live mic → text | Offline reload | Console errors |
|---|---|---|---|---|---|
| Android Chrome | ✅ no overflow | ✅ | ⚠️ browser speech only, 8 s stall after stop (fixed) | ✅ | none |
| Firefox (Android/desktop) | ✅ | ✅ | ↪︎ no speech API, falls back to type/photo card | ✅ | none |
| Safari / iPhone / iPad | ✅ | ✅ normal tabs; ❌ Private Browsing locks recorder (fixed) | not measurable in Playwright WebKit | not measured | 2 in private mode (fixed) |
| Any browser on `http://` LAN IP | ✅ | ✅ | ❌ no mic, no service worker | ❌ | none |

![Phones, home screen](audit/phones-home.png)

## Findings

Severity: **P0** breaks the core promise or loses data · **P1** hurts real
field use · **P2** polish. Status shows whether this PR set fixes it.

### P0

**1. The app never talks to the voice backend.** *Product · open*
`CONFIG.WORKER_URL` is `""` in `app.js`, so all "voice" is either scripted
demo text or the browser's own speech recognition. Setting it would not help
yet: the client posts multipart `audio`/`capture` fields to the root URL and
`/speak`, while `worker.js` expects a raw audio body at `/api/stt` and
`{text, voice}` at `/api/tts`. Only `voice-test.html` uses the real
endpoints.
*Fix:* point `transcribe()` at `/api/stt?lang=od` with the raw Blob and its
`Content-Type`, and `speakText()` at `/api/tts`. Keep browser speech as the
fallback when `/api/health` reports no keys.

**2. Offline recordings are never transcribed.** *Product · open*
Offline, speech recognition is skipped (correctly) and the clip is saved with
`rawTranscript: ""`. Nothing transcribes it when the phone is back online, so
the queue item cannot match a household or parse values; the worker has to
replay her own audio and key everything in. For an app whose headline is
"offline-first voice", this is the gap a field pilot would hit on day one.
*Fix:* on `online`, send each `queued_offline` clip to `/api/stt`, store the
transcript, then run the existing matcher and parser. The data model already
has every field needed.

**3. Safari Private Browsing permanently locks the recorder.** *Engineering · fixed in `fix/recording-lockups`*
WebKit refuses Blobs in IndexedDB on ephemeral storage (`UnknownError: Error
preparing Blob/File data to be stored in object store`). `dbPut` rejected
with `null`, nothing caught it, and `state.isRecording` stayed `true`: the
capture was lost and the record button stopped responding until reload. The
same applies to in-app browsers that use non-persistent storage.
*Fixed:* Blobs fall back to ArrayBuffers and are rebuilt on read; a failed
save tells the worker and always resets the recorder. Verified: V1 and V2
both reach the confirm card in ephemeral WebKit.

**4. Every live recording stalls for 8 s after stop.** *UX · fixed in `fix/recording-lockups`*
`getLocationHint()` sampled GPS for the full 8 s even after a good fix, and
only started after stop. During that time the screen still said
"Listening…", which reads as "the app didn't hear me stop".
*Fixed:* sampling starts at mic-on, ends early at ≤ 30 m, and stop waits at
most 1.2 s; "Saving…" shows the moment the mic is off.
*Measured stop → result:* before > 6 s with or without a fix (8.2 s earlier
run); after 0.26 s with a fix, 1.3 s without.

### P1

**5. SheetJS blocked app start.** *Performance · fixed in `perf/lazy-sheetjs`*
The 900 KB export library was a `defer` script ahead of `app.js`, so the app
waited for it. *Measured, slow 3G + 4× CPU, time to record button:* 10.6 s →
4.9 s. Export still works and stays offline-capable via the service worker.

**6. Served over plain `http://` the app loses voice and offline, and blames the browser.** *Engineering, UX · partly addressed*
On a LAN IP, `isSecureContext` is false: no `getUserMedia`, no service
worker. The app shows "voice typing isn't available in this browser", which
sends people to the wrong fix. Production on Cloudflare is HTTPS, so this
bites local demos and pilots on phones.
*Addressed:* `docker compose --profile tunnel up` gives a phone an HTTPS URL.
*Open:* when `!window.isSecureContext`, say "open the https link" instead.

**7. No Odia voice for read-backs.** *Product · needs an on-device check*
`speechSynthesis.getVoices()` had zero `or-*` voices on every engine tested,
so "Listen" read-backs fall to the "helper voice" note. Read-back is the
trust mechanic for an ASHA confirming numbers hands-free. Gemini TTS is
already in `worker.js`; wiring finding 1 fixes this too.

**8. Live Odia speech-to-text varies by browser.** *Product · needs an on-device check*
With no worker, live text depends on `SpeechRecognition`: Chrome on Android
sends `or-IN` to Google's service, Firefox has no API (measured: falls back
to type/photo, gracefully), and iOS Safari's support for Odia is unverified.
Another reason to make the Sarvam path (finding 1) primary.

**9. "Demo" is a hidden mode switch.** *UX · open*
The first tap on the header "Demo" pill doesn't open anything. It switches
to a separate demo database, adds the Wispr co-brand, turns the pill into a
gear, and shows a toast saying to tap the gear. The drawer opens on the
second tap. Judges will tap once and wonder what happened.
*Fix:* open the drawer on the first tap, with "Start demo session" as its
first control.

**10. A pending review is labelled "offline".** *UX copy · open*
Right after an online capture, the amber dock says "Online · 1 offline visit
ready". The item is a pending *review*, not an offline visit.

### P2: UI polish

**11. Header controls are below touch size.** Language pills are 39×28 px,
privacy 34×30, Demo 54×30; Ward filter chips are 21 px tall; map-mode
toggles are 32 px; pager buttons are 40 px. Aim for 44 px minimum, 48 px for
a one-handed doorstep tool. These are the controls a worker hits while
holding a register.

**12. Large text breaks the header.** At 130% the language pill sits on top
of the KathaBarta wordmark. At 320 px and at 130% the offline dock text is
cut off ("…ଭେଟ ବା").

**13. The Ward empty state looks unstyled.** An "All (0)" chip with no styling
and empty-state text with no padding, flush against the card edge (320 px,
large text).

![Ward and Helper on small phones](audit/phones-ward-helper.png)

**14. Accessibility (axe-core, every profile).** *Serious:* the orange "Barta"
in the wordmark fails contrast on white, in both lines. *Serious:*
`.wispr-logo-wrap` carries an ARIA attribute not allowed on its role (give it
`role="img"` or drop the label).

**15. Small type for Odia.** 10–11.5 px text is in use. Odia's stacked
conjuncts need more room than Latin; 13 px is a sensible floor for Odia
body text and 12 px for Latin labels.

**16. Landscape leaves a slot.** At 640×360 the header (58 px) and bottom nav
(71 px) take 36% of the height and the record button is half off screen.
Consider hiding the nav while recording, or a compact header in landscape.

**17. Developer copy in the drawer.** "Hidden in field builds (DEMO_MODE =
false)" is visible to judges and trainees.

**18. Supervisor view stays phone-width on a laptop.** At 1440 px the block
dashboard (KPIs, map, transitions) is a narrow column. Supervisors are the
laptop users; a two-column layout above ~1024 px would use the space.

![Landscape, iPad, desktop](audit/wide.png)

**19. Fonts depend on Google's CDN.** With the CDN blocked, Odia falls back to
the system font. It renders, but metrics change. Self-hosting a Noto Sans
Oriya subset makes the first visit match the cached ones.

**20. Safe areas.** CSS uses `env(safe-area-inset-bottom)` but the viewport
meta has no `viewport-fit=cover`, so it is always 0. Harmless today; needed
if the installed PWA goes edge-to-edge.

![Drawer, offline and fallback states](audit/drawer-offline-fallbacks.png)

## What already works well

- **No horizontal overflow** on any engine from 320 to 1440 px, in either
  language, across all tabs and the supervisor view.
- **Offline reload** through the service worker works on Chromium and Firefox.
- **Graceful degradation:** without a speech API (Firefox, http origin) the
  app offers typing or a note photo instead of failing.
- **No console errors** on Chromium or Firefox anywhere in the walk.
- **Bilingual throughout,** with Odia numerals, and the Odia font loads on
  every engine.
- **Small payload once compressed:** 147 KB gzipped for HTML+JS+CSS (the
  compose server gzips; Cloudflare does too).

## Ideas where the medium acts out the content

*All three shipped in `feat/field-mechanics`; the offline fog shipped with the theme.*

Each of these makes an invisible system state visible to the worker, which
is the real UX problem in findings 2, 4 and 7.

- **The chakra finds you.** The Konark countdown ring already exists. While
  recording, light its spokes as GPS accuracy improves (8 spokes ≈ ±30 m).
  The worker sees the location settle while she talks, and learns why
  stepping outside helps, instead of waiting on a spinner afterwards.
- **Slips waiting to be typed up.** Offline captures appear as handwritten
  paper slips pinned to the queue, in the look of the khata she already
  keeps. When the phone gets signal and the clip is transcribed (finding 2),
  each slip "types itself up" into a printed card. The offline queue stops
  being an abstract badge and becomes something she can count.
- **Read-back you can follow.** When a confirmation is read aloud, each
  number lights up in Odia numerals as it is spoken, karaoke-style, so a
  wrong digit is caught by eye as well as ear. This works even with the
  helper voice of finding 7.

## Priority order

1. Wire `/api/stt` and `/api/tts` (findings 1, 7, 8).
2. Transcribe the offline queue on reconnect (finding 2).
3. Merge the three PRs: container, recording fixes, lazy SheetJS (3, 4, 5).
4. Demo-drawer first tap, dock copy, insecure-context message (6, 9, 10).
5. Touch targets, large-text header, empty state, contrast (11–15).
6. Landscape, supervisor desktop layout, fonts, safe areas (16–20).
