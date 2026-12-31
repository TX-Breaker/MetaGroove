# MetaGroove 3.2.0: verification

Run on 2026-12-26 in real Chrome, not signed in (`node test/manual/live-paths.mjs dist/chrome <group>`). The 3.1.1 notes follow below.

| Group | Checked | Result |
|---|---|---|
| `tabs` (new) | a fresh tab filters nothing; the badge turns filters off and on; another YouTube tab and a bookmark opened next to a filtered tab stay clean; a middle-clicked link carries the filters | 5 / 5 |
| `watched` (new) | a video played past half gets a full red bar, with no filter on; a few seconds don't count; the switch removes the bars; live streams and mixes hidden, recordings kept | 6 / 6 |
| `next` (new) | a video played to its end with autoplay on: YouTube's countdown is stopped, no suggestions over the video, the next one is from the chosen years (2007 for 2005–2009); with nothing that fits, playback stops | 3 / 3 |
| `related` (new) | with the filters off, a video page opens on "Related videos", again on the next video; the user's own pick stays; the switch turns it off. YouTube shows these chips only when signed in, so the test builds the row from YouTube's own component; one press, one request | 5 / 5 |
| `period` (new) | every video on screen shows its year; a search brings the chosen years; the search box keeps the words typed; one repeat, no loop; pausing brings today back; typed dates untouched; the home card leads to the most watched of those years | 8 / 8 |
| `quiet` | labels off and no filter, no date requests; labels on, dates asked only for videos on or near the screen; "No Shorts" on a search page | 3 / 3 |
| `popup`, `reload`, `navigate`, `soundcloud`, `languages` | as in 3.1.1 | 21 / 21 |
| `playback` | the personal build: both stream sources really play | 2 / 2 |
| `truth` | the search for 2015–2016 on `@VirtualRiot` against the real date of all 199 listed videos | 16 of 16, none missing, none extra |

Before and after, same search, years 2010–2012:

| Search | 3.1.1 | 3.2.0 |
|---|---|---|
| "minecraft" | 0 of 7 videos visible | 20 of 20 |
| "dubstep" | 1 of 20 | 20 of 20 |

Unit tests: 169 / 169. A Google Takeout file (JSON) imported in the real options page marks its videos in a search.

Firefox 161 leaves every tab off until it is turned on, then runs on YouTube, SoundCloud and YouTube Music with the years set to 2010–2014 (`live-firefox.mjs`).

Not covered: the click on YouTube's real "Related videos" chip; premieres on a live page (unit-tested on YouTube's markup); link-opened tabs, the watched bar and autoplay on Firefox; YouTube's own red bar, which needs a signed-in session; other signed-in behaviour, so the home card was checked only above an empty home; the period search and the popup on Firefox; SoundCloud search, which takes no years.

---

# MetaGroove 3.1.1: verification

Run on 2026-12-25. The 3.1.0 notes follow below.

## A user's path, in real Chrome

`node test/manual/live-paths.mjs dist/chrome <group>` opens the real toolbar popup, reloads, clicks from page to page and changes YouTube's language, on the live sites. On 3.1.0 the reload group fails three checks out of three.

| Group | Checked | Result |
|---|---|---|
| `popup` | open and close on a tab older than the install and on YouTube Music: no reload; a search goes on; a year being typed is saved | 4 / 4 |
| `reload` | reasons and years after F5; changing the theme brings back no hidden video | 3 / 3 |
| `navigate` | suggestions after a click and on the next video; the full-list panel stays on its channel; "always show" on the channel's own page; channel total | 5 / 5 |
| `languages` | "2005 to today" hides nothing in en, de, nl, ja, ru, tr | 6 / 6 |
| `soundcloud` | an opened track stays; a profile is filtered; pausing keeps the scroll position | 3 / 3 |
| `quiet` | no filter, no date requests; "No Shorts" leaves no Short on a search page | 2 / 2 |
| `truth` | the search for 2015–2016 on `@VirtualRiot` against the real date of all 199 listed videos | 16 of 16, none missing, none extra |

Three testers also tried their own paths on YouTube, SoundCloud, YouTube Music, options, presets and backups. What they led to is fixed: suggestions inside YouTube Music's search box were counted, and some SoundCloud side-column tracks were counted twice.

Unit tests: 142 / 142. Firefox 163 filters YouTube, SoundCloud and YouTube Music (`live-firefox.mjs`).

Not covered: signed-in sessions, the popup on Firefox, other languages than the six above on live pages (22 are unit-tested on real labels).

---

# MetaGroove 3.1.0: verification

What was tested for 3.1.0, where, and what is not covered. Run on 2026-12-04.

## Automated

| Check | Command | Result |
|---|---|---|
| Unit tests (filter engine, page tally, year strip, contrast, contract, migration, spoof, formatting) | `npm test` | 91 / 91 pass |
| Locales, placeholders, hard-coded strings, harness script lists | `npm run lint` | OK, 36 files |
| Build and manifest validation, Chrome and Firefox zips | `node scripts/build.js all` | OK, `metagroove-{chrome,firefox}-v3.1.0.zip` |
| WCAG AA contrast of every token pair, light and dark | `test/contrast.test.js` | pass |
| Design detector on every UI file | `impeccable detect` | 0 findings; 21 advisories (see [AUDIT.md](AUDIT.md)) |
| English copy (3,266 words) | taste-skill `copy-lint` | 0 FAIL, 0 WARN |

## Live, real browsers

Filters set to 2010–2014 through the extension's own message contract, then real pages loaded with a temporary profile (the user's own browsers untouched).

**Google Chrome 159.0.8154.34** – `node test/manual/live-chrome.mjs dist/chrome <out> stats|sites` (branded Chrome ignores `--load-extension`; the build is loaded with CDP `Extensions.loadUnpacked`). Numbers read from `page/context`, exactly as the popup reads them ([live-chrome-stats.json](live-chrome-stats.json)):

| Page | Checked | Hidden | Hidden per rule sums to hidden | Years drawn |
|---|---|---|---|---|
| YouTube `@VirtualRiot/videos` (switched to Oldest) | 76 | 0 | yes | 2011–2014, channel total 237 |
| SoundCloud `virtual-riot/tracks` | 110 | 107 | yes (year 107) | 2017–2026 hidden, 6 undated |
| YouTube Music search "virtual riot" | 13 | 12 | yes (year 12) | 2013 kept, 2018–2026 hidden |

0 page exceptions. Screenshots: [YouTube](live-chrome-youtube.jpg), [SoundCloud](live-chrome-soundcloud.jpg), [YouTube Music](live-chrome-youtube-music.jpg).

**Firefox 160.0** – `node test/manual/live-firefox.mjs dist/firefox <out>` (WebDriver BiDi, `webExtension.install`) ([live-firefox.json](live-firefox.json)):

| Page | Hidden | Cards with a year | Exact years shown |
|---|---|---|---|
| YouTube `@VirtualRiot/videos` | 60 | 120 | 2011–2014 |
| SoundCloud `virtual-riot/tracks` | 123 | 123 | – |
| YouTube Music search | 12 | 13 | 2013 |

Screenshots: [YouTube](live-firefox-youtube.jpg), [SoundCloud](live-firefox-soundcloud.jpg), [YouTube Music](live-firefox-youtube-music.jpg).

Fixed during this pass: YouTube now writes upload dates in a compact form ("15y ago"); 3.0 read them as undated and a year filter hid whole channels (228 of 228 cards). Fixed in `f5604a0`, with tests.

## Every surface

28 states captured from the built pages against the real background (harness `?mock=1`), light and dark, English and Italian, 380 px popup and narrow pages, with 0 console errors: [surfaces/](surfaces/), side by side in [sheet-popup.jpg](sheet-popup.jpg), [sheet-options.jpg](sheet-options.jpg) and [sheet-welcome-guide-inpage.jpg](sheet-welcome-guide-inpage.jpg). Reproduce with `node test/manual/serve.js 41873` and `node test/manual/shoot.mjs <out> <shots.json>`.

## Not covered

- Signed-in YouTube sessions and the stores' review builds: they need the owner's accounts.
- SoundCloud cards that SoundCloud re-renders after they were checked (12 of 142 on one profile) carry no marks and are missing from the year strip until a rescan; the same cards had no reason labels in 3.0.
