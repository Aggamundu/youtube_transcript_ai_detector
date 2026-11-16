# The plan, explained simply

This is a plain-language walkthrough of [PLAN.md](PLAN.md). For each part it says what the part is, why it was chosen, and what it costs you. Claims marked *(estimate)* are inferred or unverified, not tested.

## The idea in one paragraph

When you open a YouTube video or Short, the extension reads its captions (the words spoken), sends that text to a small server of yours, and the server asks an AI model whether the writing has patterns common in AI-written scripts. You see a small badge: "Few", "Some" or "Many AI-style signals", or "Insufficient data". It is an estimate from writing style, never proof.

---

## 1. Product limits

**What it is:** Four rules that shape everything: no yes/no answer, English only, Shorts will often say "Insufficient data", and the wording never accuses a creator.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Bands instead of "AI / not AI"** | Honest: edited AI scripts and AI-polished human scripts can't be told apart. Fewer false accusations. | Less satisfying. Users who want a verdict will find "Some signals" vague. |
| **English only at launch** | Detectors are less reliable on other languages, and translated captions are weak evidence. Keeps the first version testable. | Excludes most of YouTube's audience. Non-English videos just show "Insufficient data". |
| **Refusing short transcripts (under 150 words)** | Short text gives unreliable results, so this avoids confident wrong answers. | Most Shorts will show nothing. The 150 figure is a guess to tune later *(estimate)*. |
| **Ignoring YouTube's "Made with AI" label** | That label explicitly doesn't cover scripts, so it would mislead. | You lose a free signal for AI visuals or voices, which is a different question anyway. |

---

## 2. Architecture

**What it is:** Five parts that each do one job.

- **Main-world script:** runs inside YouTube's own page so it can read the video player's data.
- **Content script:** watches for you moving between videos and draws the badge.
- **Background worker:** keeps the saved results and talks to your server.
- **Popup:** the toolbar window with status and settings.
- **Server:** holds the AI key and does the checking.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Splitting into five parts** | Each part has one job and is easier to test. The page's own code can't read your settings or server details. | More files and message passing. Bugs can hide between parts. |
| **A script inside the page itself** | The only reliable way to reach the data the player already has. | It depends on YouTube's internal, undocumented code, which can change without warning. |
| **A server in the middle (Cloudflare Worker)** | Your AI key stays secret. You can limit usage and cap spending. Results can be shared between users to save money. | You have to run and pay for a server, and keep it secure. |
| **Bring-your-own-key instead (rejected)** | No server, no running costs. | Almost no ordinary user will paste in an API key, so it kills mainstream adoption. |
| **Bundling your key in the extension (rejected)** | Simplest to build. | Anyone can extract the key from the extension and run up your bill. |

---

## 3. Getting the transcript

**What it is:** A list of ways to get the captions, tried in order until one works. This is the riskiest part of the project.

1. Read the caption list from the player's data and fetch it.
2. If that comes back empty (common now), reuse the signed request YouTube's own player makes.
3. If the player hasn't made one, ask the player to load captions so it does.
4. Last resort on watch pages: open the "Show transcript" panel and read the text.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Reusing the player's own request** | Works where plain caption links now return nothing. Uses the same access you already have as a viewer. | Fragile, because YouTube can change it at any time. It runs on your computer, so a breakage hits every user at once. |
| **Reading the transcript panel as a last resort** | Needs no special tokens. | Depends on page layout that changes often. It briefly opens a panel on screen. Not available on Shorts. |
| **Skipping unofficial YouTube app APIs (rejected)** | Avoids the highest terms-of-service and store-review risk. | Loses one possible fallback. |
| **Using only captions, never audio** | Cheap, fast and private. | Videos without captions can't be checked, and auto-captions are rough. |

**Things that could go wrong:** YouTube's rules on accessing captions this way are unclear, so get a legal opinion before a public release. Behaviour on Shorts has not been tested.

---

## 4. Detection

**What it is:** Three steps: a local check (right language, enough words), then the AI model, then a calibration step that turns its score into a band.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Claude Haiku as the classifier** | Very cheap, roughly $0.0005 per video *(estimate)*. Gives reasons and quotes you can show. Easy to change. | Not proven accurate for this job. Chosen for cost, not quality. |
| **Pangram (dedicated detector)** | Reported as the strongest in outside research, even on short text. | Much more expensive, around $0.75 per video *(estimate)*. Mostly tested on written text, not speech. |
| **Running a model on the user's device (rejected)** | Fully private, no server cost. | Needs a powerful computer, which excludes many users. No evidence it's accurate. |
| **Simple word-pattern rules only (rejected)** | Free and instant. | People now copy "AI words" in normal speech, so it would flag real humans. Kept only as a weak hint. |
| **Calibrating against your own labelled examples** | Turns a vague score into something with a measured error rate. | You must collect and label hundreds of videos first. The cut-offs in the code are placeholders until you do. |
| **Showing quoted evidence** | Users can judge for themselves. Quotes that aren't in the transcript are thrown away. | Evidence can look convincing even when the verdict is wrong. |

**Honest limits:** it can't prove who wrote a script. It can't separate AI-written from human-written-then-AI-polished. Research on older detectors found serious false accusations, especially against non-native English speakers, so the false-positive target below matters more than anything else.

---

## 5. Evaluation

**What it is:** A test before launch. Collect videos you know are human (made before late 2022, or verified) and videos you know are AI (generated, read aloud, captioned), then measure the mistakes.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Target: at most 1% false positives for "Many"** | Protects creators from being wrongly called out. | You'll miss a lot of real AI scripts (low recall). |
| **Testing across groups (genre, accent, caption type, length)** | Finds unfair spots before users do. | About 300 clean examples per group is a lot of work. |
| **Using pre-November-2022 videos as "human"** | A reliable way to know no modern AI was involved. | Language and style have shifted since, so it may not match today's human videos. |
| **Re-testing whenever models change** | Keeps results honest over time. | Ongoing cost. |

This step is the main thing separating a demo from something you can responsibly release.

---

## 6. Backend, caching and privacy

**What it is:** The rules for the server, saved results and what data leaves the browser.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Check only when the user clicks (default)** | Sends nothing until you ask. Lower cost. | Extra click. People may not bother. |
| **Automatic checking (opt-in)** | Frictionless. | Sends your viewing history to the server, so it needs clear disclosure. |
| **Saving results on the device for 30 days** | Instant repeat views, no server cost. | Not shared between devices. |
| **A shared server cache** | One check serves every user, which saves money. | Needs careful keying. The cache key includes a hash of the text, so a fake transcript can't overwrite the real verdict. |
| **Usage limits plus a daily spending cap** | Stops abuse and surprise bills. | Heavy honest users can hit the limit. A forged install ID is easy, so IP limits and the spending cap do the real work. |
| **Not keeping transcripts** | Better privacy and simpler legal position. | You can't later re-check old data or investigate disputes. |

---

## 7. User interface

**What it is:** A small badge under the video title (or on the Short), drawn inside a sealed container so YouTube's styling can't break it. It shows five states: ready to check, checking, result, unavailable, or error. A first-use message asks for consent.

| Choice | Advantages | Disadvantages |
| --- | --- | --- |
| **Badge on the page** | Seen exactly where you watch. | Depends on YouTube's page layout. The positions are unverified and may need adjusting. |
| **Sealed container (Shadow DOM)** | Page styles can't break it, and it can't break the page. | Slightly more complex styling. |
| **Popup for settings only** | Keeps the page uncluttered. | Another place for users to look. |
| **Wording like "Many AI-style signals"** | Fair to creators, and legally safer. | Less punchy than "AI detected". |

---

## 8. Milestones (order of work)

1. Project setup and tests.
2. A live check on real YouTube pages to confirm the unverified assumptions.
3. The badge, using fake results.
4. Messaging between parts and local saving.
5. Transcript fetching.
6. The server.
7. The accuracy evaluation.
8. Popup and consent.
9. Privacy policy, store submission, legal review.

**Why this order:** the riskiest unknowns (can we actually get captions? is it accurate enough?) come before polish. **Downside:** step 2 and step 7 might reveal the idea doesn't work well enough, which is useful to learn early but means the plan could change.

---

## Biggest risks, ranked

1. **Accuracy is unproven.** No study covers AI detection on YouTube transcripts. Your own evaluation is the only real evidence.
2. **Transcript access is fragile** and sits in a legal grey area with YouTube's terms.
3. **False accusations.** Even a small error rate hurts real creators. This is why the design hedges everywhere.
4. **Running costs and abuse** from the server, managed by limits, but never zero.
5. **Chrome Web Store review** of the privacy disclosure and the transcript access.
