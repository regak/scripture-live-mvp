# Scripture Live — MVP

A desktop app, inspired by [scripturelive.app](https://www.scripturelive.app/),
that detects Bible references spoken in a live sermon and pushes them to a
projector. This is **Option A (single-church MVP)**: KJV + Swahili Union
Version, local-first, no accounts/billing/multi-tenant SaaS.

## Status: Phase 1 complete

- [x] Bible data store (KJV + Swahili Union Version, public domain, bundled offline)
- [x] Pattern-matching reference detector (book aliases, ordinals, spoken
      numbers, ranges, single-chapter-book shortcuts, ambiguous-name guard,
      scripture context-carry with 3-minute TTL)
- [x] Projector window (borderless fullscreen, pick monitor, black-screen toggle, next/prev verse, translation swap)
- [x] Operator window (reference search, manual transcript test box, projector controls)
- [ ] Phase 2: live cloud STT feeding the detector in real time
- [ ] Phase 3: semantic/paraphrase matching + cloud AI fallback for ambiguous cases
- [ ] Phase 4: OBS browser-source overlay feed, session history/transcripts

See `scripts/test-pattern-engine.ts` for a runnable spec of the detector's
behavior against the real-world speech-handling cases from the original app
(stutters, mishearings, ambiguous names, context-carry, etc).

## Project layout

```
src/main/bible/store.ts            Bible data access (loads resources/bible/*.json)
src/main/bible/pattern-engine.ts   Regex + alias + spoken-number reference detector
src/main/bible/context-carry.ts    "Turn to Genesis 18" -> "verse 23" memory (3 min TTL)
src/main/windows.ts                Operator + projector BrowserWindow creation
src/main/ipc.ts                    IPC handlers tying it all together
src/preload/index.ts               Renderer-safe API surface (window.api.*)
src/renderer/src/                  Operator UI (React)
src/renderer/src-projector/        Projector UI (React, full-screen verse display)
src/shared/types.ts                Types shared across main/preload/renderer
data/raw/                          Source Bible JSON (thiagobodruk/bible, public domain)
resources/bible/                  Built Bible data bundled with the app
scripts/build-bible-data.mjs       Regenerates resources/bible/* from data/raw/*
scripts/test-pattern-engine.ts     Manual test harness for the detection engine
```

If you ever need to rebuild the bundled Bible data (e.g. add a translation):

```bash
node scripts/build-bible-data.mjs
```

## Development

```bash
npm install
npm run dev          # launches the operator window with hot reload
npm run typecheck    # tsc --noEmit for both main/preload and renderer
npx tsx scripts/test-pattern-engine.ts   # run the detector's test cases
```

## Building

```bash
npm run build:win     # Windows NSIS installer (run on Windows, or with wine)
npm run build:linux   # AppImage/deb/snap
npm run build:mac     # macOS dmg
npm run build:unpack  # unpacked build for the current platform, no installer
```

**Note on this dev environment:** this sandbox has no GTK system libraries and
no root access, so Electron's GUI cannot actually launch here — `npm run
build` and `npm run build:unpack` both succeed (bundling, typecheck, and
packaging all verified), but a live window smoke test needs to happen on a
machine with a desktop (e.g. your Windows target). If `npm run dev` fails with
a `libgtk-3.so.0` / similar error, that's a Linux desktop dependency issue,
not an app bug.

## Data licensing

- **KJV**: public domain (US).
- **Swahili Union Version (Revised)**: public domain, sourced via
  [thiagobodruk/bible](https://github.com/thiagobodruk/bible) (`sw_sruv`).
- **NIV is intentionally NOT included** — it's copyrighted (Biblica/Zondervan)
  and needs a license (e.g. API.Bible) before bundling. Revisit if/when needed.
