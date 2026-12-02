# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

For each function you write, add a one sentence comment explaining what it does.

## Overview

A Chrome MV3 extension (WXT + React 19) that estimates whether a YouTube video or Short has an AI-written script, plus a Cloudflare Worker backend in `server/`. [PLAN.md](PLAN.md) holds the design and [PLAN-EXPLAINED.md](PLAN-EXPLAINED.md) explains the choices. Results are a verdict of likely AI-written at or above the classifier's calibrated 0.5 threshold, likely human-written below it, or "Possibly AI-written" (band `some`) for a video at or above it with only one ~350-word section, since such short videos caused every false flag on the human test set (see `bandLabel` in `utils/labels.ts`); every one-section video, whatever its band, is shown in amber with "Too short to be sure" (`displayBand` / `isTooShortToBeSure`); there is deliberately no "unclear" band between scores, because only the calibrated threshold is backed by data, always shown with the "not proof" disclaimer; wording must not accuse creators.

## Commands

- `npm run dev:all` — start the extension dev build and the backend Worker together
- `npm run dev` / `npm run build` — develop or build the extension (`.output/chrome-mv3/`); add `:firefox` variants for Firefox
- `npm run compile` — type-check with `tsc --noEmit`
- `npm test` — Vitest; run one file with `npx vitest run tests/utils.test.ts`
- `WXT_API_URL=<origin>` — backend origin baked into the build (default `http://localhost:8787`, see `.env.example`; production is `https://api.aiscriptcheck.org` in `.env.production`). It is deliberately not a manifest host permission: the Worker allows the extension by CORS (`server/src/cors.ts`), so the address can change without Chrome disabling the extension until users approve a new permission. Keep it that way. To point a build at one server for testing (custom domain, workers.dev or local), change `SERVER` in `utils/server.ts`; a test fails until it is back on `'default'`.
- `server/`: `npm install` then `npm run dev` there to run the Worker; it needs the KV ids in `server/wrangler.toml` and `DETECTOR_URL` (+ secret `DETECTOR_API_KEY`) for the trained classifier, which is the only model (no Haiku or other fallback)
- Local classifier: in `../ai-text-detector`, run `.venv\Scripts\python.exe scripts\serve.py --model runs\round3\model` (port 8000), and put `DETECTOR_URL=http://127.0.0.1:8000` and `MOCK_MODEL=off` in `server/.dev.vars`

`npm install` runs `wxt prepare`, which generates `.wxt/`; `tsconfig.json` extends it, so type-checking fails until it exists. `server/src/index.ts` and `limits.ts` are excluded from the root type-check because they need Worker types; `server/src/analysis.ts` is pure and is tested from `tests/`.

## Architecture

Request flow for one check:

1. `entrypoints/youtube.content/` (isolated world) watches navigation (`wxt:locationchange`, `yt-navigate-finish`), keeps one `AnalysisController` per video ID, and renders `components/Badge.tsx`: on watch pages an inline card in a shadow root prepended to YouTube's sidebar (`ytd-watch-flexy #secondary-inner`), re-placed every second because YouTube renders and replaces it late, and sized (CSS var `--ais-card-max` on the shadow host, `utils/layout.ts`) so its bottom meets the bottom of the player (`ytd-watch-flexy #movie_player`), falling back to 560px when the player isn't beside it. Only watch pages are checked: `getVideoIdFromUrl` returns null for Shorts (deliberately unsupported) and every other page. Stale results after navigation are dropped via `dispose()`.
2. It posts a window message to `entrypoints/youtube-main.content.ts` (`world: 'MAIN'`), which reads the player response and tries the caption fallbacks in order: `baseUrl` with `fmt=json3`, a signed (`pot`) request the player already made (captured by hooking fetch/XHR), the transcript panel (both the old `ytd-transcript-segment-renderer` and the new `transcript-segment-view-model` markup; a panel the extension opened is closed again), and last asking the player to load captions and waiting up to 8 s for its signed request. Replies are validated as untrusted. This file cannot use WXT's `browser` API.
3. The content script sends the transcript to `entrypoints/background.ts`, which calls `utils/analyze.ts`: local cache, the local gate in `utils/transcript-gate.ts` (English only, 150-word minimum), an in-flight guard in `storage.session`, then the backend through `utils/api.ts`. The background worker keeps no in-memory state.
4. `server/src/index.ts` validates, checks the shared cache (key includes a transcript hash and model version), enforces per-install and per-IP limits, and calls the trained classifier's `POST /score` when `DETECTOR_URL` is set (`detectorToResult` in `server/src/analysis.ts` maps its video score and chunk word ranges to a band and chunks; there is deliberately no confidence level, since nothing calibrates one). There is no fallback model: without `DETECTOR_URL` the Worker returns 500 "detector not configured". Bands: `PROBABILITY_BANDS` = many 0.5 (no "unclear"; `videoBand` softens many to `some` below `MIN_SECTIONS_FOR_MANY` = 2 sections; sections themselves are only few/many), where 0.5 is the classifier's calibrated threshold (~0.01% of human videos, ~90% of AI); mirror any change in `CHUNK_BANDS` and in the classifier's `detector.json`.

For the trained classifier (`ai-text-detector`), the backend may also return `probability` (0-1) and `chunks: [{start, end, probability}]` as whitespace-word ranges of the text it received. `utils/chunks.ts` validates them, adds excerpts and bands (cut-offs mirrored in `server/src/analysis.ts`), and the panel shows an overall card, a heat strip and a per-section list. With `MOCK_MODEL=on` the Worker returns fake chunk scores in this shape. Section timestamps come from caption cue times (`Transcript.cues`, `[char offset, seconds]` from json3 `tStartMs` or the transcript panel), mapped to word positions by `cueWordStarts`; clicking one calls `utils/player.ts` to seek the page's `<video>`. Every video is checked automatically while the extension is on; there is deliberately no in-page consent step (the data sent must be disclosed in the store listing and privacy policy instead).

Usage analytics: `utils/analytics.ts` sends GA4 Measurement Protocol events from the background worker only (`script_scanned` and `ai_flagged` from `handleRequest` in `utils/analyze.ts`, `popup_opened` via a `popupOpened` message from the popup, and a `daily_active` heartbeat at most once per UTC day). It sends nothing unless `WXT_GA_MEASUREMENT_ID` and `WXT_GA_API_SECRET` are set (in the git-ignored `.env.production.local`), uses `mode: 'no-cors'` so no host permission is needed, and must never send video IDs, URLs, transcripts or the install ID. Keep `PRIVACY.md` (in the public report repo) and the store's privacy answers in line with what it sends.

The toolbar popup shows only the logo and a power button bound to `settings.enabled` (default on); the content script follows changes live through `watchEnabled` and, while off, disposes its controller and renders nothing. The names live in `utils/brand.ts`: `APP_NAME` (short, shown in the popup and on-page card, and the manifest `short_name`) and `STORE_NAME` (the manifest `name` and Web Store title). Shared message and state types are in `utils/messages.ts` and `utils/types.ts`.

## Things not yet verified

Nothing has been run against live YouTube. The transcript-panel selectors are unconfirmed. The calibration cut-offs and the 150-word minimum are placeholders until the labelled evaluation in PLAN.md is done.