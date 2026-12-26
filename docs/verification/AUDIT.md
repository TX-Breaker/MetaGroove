# MetaGroove 3.1.0 – surface and design audit

## What changed and why

The 3.0 interface was judged "lifeless, silent, mixed up, crammed, and too poor in information" (critique 2026-12-03, 27/40). 3.1 answers each point:

| Complaint | 3.1 |
|---|---|
| Poor in information | The page reports hidden items per rule and every item per year; the popup draws them as a year strip and a "Why hidden" card; each filter row shows what it hides here ("−3"). |
| No feedback | A change answers where it was made: the count rolls, a +N / −N chip appears beside the control, the in-page badge pulses once, hidden cards fade out. |
| Mixed up, crammed | Cards in the order of the task: this page → why hidden → filters → whole channel; the search method folds away. |
| Lifeless | Warm paper and soft cards; motion on every answer (≤ 400 ms, off under reduced motion). |

## Popup – [sheet](sheet-popup.jpg)

| State | Checked | Verdict |
|---|---|---|
| channel-idle (en light, it dark) | range pill, year strip with the range lit, "4 hidden", why hidden, filters | ok |
| range changed | editor opens in place; 2012–14 → 2015–19 shows "+31" beside the pill, count rolls 4 → 35, strip bars move | ok |
| filter open | "Hide if it contains" chips, row effect "−3" | ok |
| running, partial (it), stale | progress + Stop in the whole-channel card; the early-stop note with its one action | ok |
| fresh (nothing checked yet) | "Nothing checked here yet", no strip, no why card, no NaN | ok |
| whole-channel search | "This page shows 36 of about 237 videos", one button, method disclosure | ok |
| watch (dark), search, SoundCloud (it) | strip and why on every page type; suggestions block on video pages | ok |
| paused, no-script, ytm-disabled, unsupported | dimmed pill and the resume note; reload note with the Year row in the filters; site lists | ok |

Keyboard: the strip is one focusable element; arrows, Home and End move a caption ("2014 · shown 13, hidden 1"). Reduced motion: values update, deltas appear, nothing moves.

## Options – [sheet](sheet-options.jpg)

Soft cards on warm paper, light header with tabs. Live previews: theme swatches (selected one raised), badge corner (the pill moves to the chosen corner), year badge sample. Saved indicator next to each changed row. Narrow (420 px) checked.

## Welcome, guide, in-page – [sheet](sheet-welcome-guide-inpage.jpg)

- Welcome: the example list is topped by its year strip, live with the inputs (it dark: 2015–19 cuts 6 of 7).
- Guide: opens with "Reading the popup", two figures drawn by the popup's own components.
- In-page: warm pill badge with lamp, count and range; panel with a compact strip and why rows; reason labels as vermilion pills.

## Design rules

- Detector: 0 findings. 21 advisories kept on purpose: repeating-gradient stripes are the hatch that marks approximate years and the options page preview grid; small radii (2–7 px) are inside 30–80 px previews and strip bars; 34 px is the welcome/guide title at narrow widths.
- Contrast: every text pair ≥ 4.5:1 and every control boundary ≥ 3:1 in light and dark (`test/contrast.test.js`).
- Copy: 0 FAIL, 0 WARN (taste-skill copy-lint, 3,266 words); Italian counts use plural-free forms where a number can be 1.
