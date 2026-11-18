# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

For each function you write, add a one sentence comment explaining what it does.

## Overview

A Chrome MV3 extension (WXT + React 19) that estimates whether a YouTube video or Short has an AI-written script, plus a Cloudflare Worker backend in `server/`. [PLAN.md](PLAN.md) holds the design and [PLAN-EXPLAINED.md](PLAN-EXPLAINED.md) explains the choices. Results are bands, never a yes/no verdict, and wording must not accuse creators.

## Commands

- `npm run dev:all` — start the extension dev build and the backend Worker together
- `npm run dev` / `npm run build` — develop or build the extension (`.output/chrome-mv3/`); add `:firefox` variants for Firefox
- `npm run compile` — type-check with `tsc --noEmit`
- `npm test` — Vitest; run one file with `npx vitest run tests/utils.test.ts`
- `WXT_API_URL=<origin>` — backend origin baked into the build and the manifest host permission (default `http://localhost:8787`, see `.env.example`)
- `server/`: `npm install` then `npm run dev` there to run the Worker; it needs the KV ids in `server/wrangler.toml` and `wrangler secret put ANTHROPIC_API_KEY`

`npm install` runs `wxt prepare`, which generates `.wxt/`; `tsconfig.json` extends it, so type-checking fails until it exists. `server/src/index.ts` and `limits.ts` are excluded from the root type-check because they need Worker types; `server/src/analysis.ts` is pure and is tested from `tests/`.

## Architecture

Request flow for one check:

1. `entrypoints/youtube.content/` (isolated world) watches navigation (`wxt:locationchange`, `yt-navigate-finish`), keeps one `AnalysisController` per video ID, and renders `components/Badge.tsx` (a floating launcher fixed to the top-right edge that opens a result panel) in one shadow root appended to `<body>`. Stale results after navigation are dropped via `dispose()`.
2. It posts a window message to `entrypoints/youtube-main.content.ts` (`world: 'MAIN'`), which reads the player response and tries the caption fallbacks in order: `baseUrl` with `fmt=json3`, the player's own signed (`pot`) request captured by hooking fetch/XHR, then the transcript panel. Replies are validated as untrusted. This file cannot use WXT's `browser` API.
3. The content script sends the transcript to `entrypoints/background.ts`, which calls `utils/analyze.ts`: local cache, the local gate in `utils/transcript-gate.ts` (English only, 150-word minimum, confidence caps), an in-flight guard in `storage.session`, then the backend through `utils/api.ts`. The background worker keeps no in-memory state.
4. `server/src/index.ts` validates, checks the shared cache (key includes a transcript hash and model version), enforces per-install, per-IP and daily-spend limits, calls `claude-haiku-5-5`, and returns a band. `server/src/analysis.ts` holds the prompt, parsing and the placeholder calibration cut-offs.

The popup reads the active tab's state by messaging the content script (`getStatus`) and holds the auto-check opt-in. Shared message and state types are in `utils/messages.ts` and `utils/types.ts`.

## Things not yet verified

Nothing has been run against live YouTube. The launcher's position against YouTube's own fixed elements, the Shorts player ID, the transcript-panel selectors and Shorts caption behaviour are unconfirmed. The calibration cut-offs and the 150/300-word thresholds are placeholders until the labelled evaluation in PLAN.md is done. Model price defaults in `server/src/index.ts` are Haiku 5.5 list prices (cached 2026-10-06); update them if the model or its pricing changes.
