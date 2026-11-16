# Build plan: AI script signals for YouTube

Build a Chrome MV3 extension in this repo (WXT, React 19, TypeScript) that estimates whether a YouTube video or Short has an AI-written script. Follow the repo rule in `CLAUDE.md`: every function, including React components, gets a one-sentence comment.

## Product limits

- **The result is never yes or no.** Authorship is a spectrum, and polished human scripts overlap with edited AI scripts. Show one of four bands: "Few AI-style signals", "Some", "Many", or "Insufficient data".
- **Most Shorts will return "Insufficient data".** They rarely have enough words. Do not lower the threshold to avoid this.
- **Launch is English only.** Translated caption tracks are poor evidence, so don't analyse them.
- **Never accuse a creator.** Use wording like: "This transcript has patterns common in AI-assisted scripts. This isn't proof."
- **Ignore YouTube's "Made with AI" disclosure.** Script use is explicitly exempt from it, so it says nothing about the script.

## Architecture

| Part | Responsibility |
| --- | --- |
| Main-world content script | Reads player data, captures caption requests, and posts results by window message |
| Isolated content script | Detects navigation, validates main-world messages as untrusted, and renders the badge |
| Background service worker | Owns the local cache and backend calls, and keeps no in-memory state |
| Popup | Shows current status, the auto-analysis toggle, and the data disclosure |
| Backend (Cloudflare Worker) | Holds the API key, enforces limits, runs the classifier, and keeps the shared cache |

Proposed layout:

```
entrypoints/background.ts
entrypoints/youtube.content/index.tsx    replaces content.ts
entrypoints/youtube-main.content.ts      world: 'MAIN', runAt: 'document_start'
entrypoints/popup/
components/Badge.tsx
utils/{messages,cache,api,settings,video-id}.ts
server/
tests/
```

Configuration:

- Set content script `matches` to `https://www.youtube.com/*`. Don't narrow it to `/watch*`, because SPA navigation wouldn't inject the script.
- In `wxt.config.ts`, set `permissions: ['storage']` and `host_permissions` to the backend origin only.
- Set a real extension name and description. Call it "… for YouTube", not a name implying YouTube's endorsement.

## Getting the transcript

No static caption URL works reliably, because `timedtext` often returns an empty 200 without a `pot` token. Reuse the player's own signed request, trying these in order:

1. Call `getPlayerResponse()` in the main world, trying the Shorts player and then `#movie_player`. Use `ytInitialPlayerResponse` only if its video ID matches the URL. Prefer a manual track in the spoken language, then `kind: "asr"`.
2. Try `baseUrl` with `fmt=json3`. Treat `exp=xpe` as a sign the response is likely to be empty, not as a verdict.
3. Hook fetch/XHR (or scan resource timing) for `/api/timedtext` with `pot`, then refetch with `fmt=json3`. If nothing was captured, enable a track with `setOption('captions', 'track', …)` and wait out any pre-roll ad.
4. On watch pages only, read the transcript panel. Match both `transcript-segment-view-model` and `ytd-transcript-segment-renderer`, read only the expanded panel, and exclude accessibility timestamps.

Do not use `get_transcript` (reported to return 400) or impersonate the ANDROID client (store and ToS risk).

Handle these cases:

- Classify failures as `none`, `gated`, `pending`, or `login`. An empty 200 does not mean there are no captions.
- Old video data can outlive a navigation, and the swap can precede `yt-navigate-finish`. Check the video ID before analysing or rendering, and drop stale responses.
- The player response can arrive up to 30 seconds late when a blocker delays it.

## Detection

1. **Local gate:** check language, word count, and caption type. Strip tags such as `[Music]`. Under 150 words returns "Insufficient data", and 150–300 words caps confidence at low. These thresholds are provisional and get tuned in evaluation.
2. **Classifier:** call `claude-haiku-5-5` from the backend with a fixed prompt, returning structured signals with quoted evidence. Treat the transcript as untrusted data. Don't use sentence-rhythm signals on auto-captions, and use vocabulary only as a weak signal.
3. **Calibration:** map classifier output to bands using a layer fitted on our own labelled set.

Show the band, confidence, quoted signals, and caption type. Auto-captions lower confidence.

Haiku is chosen on cost (about $0.0005 for a 10-minute video, estimated), not proven accuracy. Run it against Pangram (about $0.75 for the same video) on the same labelled set before launch, and keep the classifier swappable.

## Evaluation

- **Negatives:** videos from before November 2022, plus verified recent human scripts.
- **Positives:** scripts from several LLMs, read aloud and captioned, in unedited, human-edited, and AI-polished variants.
- **Stratify by:** genre, non-native speakers, caption type, and length.
- **Launch gate:** at most 1% false positives for "Many" in each stratum on a held-out set, which needs about 300 clean negatives per stratum. Low recall is acceptable.
- **Recalibrate** whenever the classifier changes or new LLMs become common.

## Backend, caching, and privacy

- Analysis runs on click by default. Auto-analysis is opt-in with a disclosure because it sends viewing history to the backend; on Shorts it waits for about 3 seconds of dwell time. Local cache hits display automatically.
- Check `storage.local` first, storing verdicts only with a 30-day TTL and capped entries. Use a short TTL for unavailable results.
- Key the shared cache on `videoId + normalizedTranscriptHash + modelVersion`. Keying on video ID alone lets a forged transcript poison the verdict for everyone.
- Apply a per-install quota of about 20 new analyses a day, IP limits, a transcript size cap, and a global daily spend cap with a kill switch. Install IDs can be forged, so IP limits and the spend cap are the real controls.
- Send only the video ID, transcript, and install ID. Don't retain transcripts.
- Keep calls under about 30 seconds. Register service worker listeners synchronously, and use `storage.session` to dedupe in-flight requests. Make requests idempotent so the content script can time out and retry.

## UI

Render the badge with `createShadowRootUi` (`cssInjectionMode: 'ui'`, `position: 'inline'`, `autoMount()`), anchored to the `ytd-watch-metadata` title and the active `ytd-reel-video-renderer`. Its states are idle (Check), loading, result, unavailable, and error/quota.

## Milestones

1. **Project setup:** configuration, manifest name, and Vitest with `wxt/testing`.
2. **Live spike:** confirm the unverified items below on real pages before building on them.
3. **Badge:** navigation, video ID, and the badge with a mocked verdict.
4. **Plumbing:** messaging and local cache.
5. **Transcripts:** the full fallback chain, with saved fixtures.
6. **Backend:** proxy, limits, shared cache, and classifier.
7. **Evaluation:** labelled set, Pangram comparison, calibration, and the launch gate.
8. **Popup and consent:** status, auto toggle, and first-run disclosure.
9. **Release:** Playwright smoke tests on fixtures, privacy policy, store data declarations, legal review, and submission.

## Unverified

Nothing here was tested live. Confirm these in milestone 2:

- Shorts `pot` behaviour, the Shorts player ID, and whether `setOption` works on Shorts
- Selectors for the badge anchors and transcript panel
- Current Chrome Web Store rules, and how far unofficial caption access is a YouTube ToS risk

Headless browsers get empty caption bodies, so Playwright tests must use saved fixtures. No study covers AI detection on YouTube transcripts specifically, so the evaluation result is the only real accuracy evidence.
