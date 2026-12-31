<p align="center">
  <img src="docs/media/hero.gif" alt="MetaGroove filtering a YouTube channel to 2012–2014: videos from other years get a red label and step aside" width="820">
</p>

<h1 align="center">MetaGroove</h1>

<p align="center">
  <b>Go back in time on YouTube and SoundCloud.</b><br>
  Pick 2011–2014 and that is what you get: searches, channels and suggestions from those years. One switch brings today back.
</p>

<p align="center">
  <a href="docs/media/metagroove-3.mp4"><b>▶ Watch the 20-second tour</b></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/metagroove/ijflglpnfblbpkcjilndgnnhlahfdjek"><img alt="Chrome Web Store" src="https://img.shields.io/badge/Chrome-Web%20Store-2141B5?style=flat-square"></a>
  <a href="https://addons.mozilla.org/it/firefox/addon/metagroove/"><img alt="Firefox Add-ons" src="https://img.shields.io/badge/Firefox-Add--ons-2141B5?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-C8361B?style=flat-square"></a>
</p>

---

## Why

YouTube and SoundCloud keep pushing what is new. YouTube sorts a channel by newest, popular or oldest, never by year, and “13 years ago” doesn’t even tell you which year it was. If you want the music and the videos of 2012, you dig for them.

MetaGroove takes you there. Choose the years once, then browse as usual:

- **Search on YouTube** and the results come from your years, not from today.
- **Open YouTube’s home** and a card leads to the most watched music, games, comedy and movies of those years.
- **Open a channel** or a SoundCloud profile and only those years are left, even among thousands of uploads.
- **Every video on screen shows its year**, with or without a filter.
- **Only in the tab you choose.** The filters stay in that tab and in the links you open from it; every other tab is today’s YouTube.
- **Press the button on the badge** in the corner and you are back to today, press again for your years. Nothing is deleted.

## What you get

| | |
|---|---|
| **Years** | A range like 2011–2014, a five-year period in one click, or “2010–today”. Years are upload years, so they start in 2005 on YouTube and 2008 on SoundCloud. When YouTube says “13 years ago”, MetaGroove asks for the exact date and labels the card **2013**; if YouTube doesn’t answer you see both possible years, **2012–13**. |
| **Length** | Two handles from 30 seconds to 3 hours, plus *No Shorts* and *Mixes only*. |
| **Words** | *Hide if it contains* `reaction, live, cover`. *Must contain* when you only want remixes. Paste a whole comma-separated list. |
| **Live, premieres, mixes** | Hide any of the three on YouTube, whatever language it speaks. |
| **What you already watched** | A full red bar under the picture, like YouTube’s, but with no expiry: YouTube forgets, MetaGroove doesn’t. Bring in your older history from Google Takeout. Nothing gets hidden. |
| **What plays next** | When a video ends, autoplay goes on inside your filters, and stops when nothing fits. YouTube’s suggestions over the end of the video step aside. |
| **Channels you never lose** | *Always show these channels* skips every other filter. One click adds the channel you’re on. |
| **Hashtags** | On SoundCloud: keep tracks tagged `dubstep`, any of your tags or all of them. |
| **Whole-channel search** | *Scroll the whole channel* (up to about 3,500 videos) or *Read the full list* (up to about 12,000, without loading the page). Always a button, always a Stop. |
| **Nothing hidden silently** | *Show hidden items* brings everything back, faded, each with a red label: `2016 · outside your years`, `Contains “reaction”`. |
| **Suggestions** | On a video page: more by the same artist from the same years, run through your filters, each with the reason it was picked. |
| **Related videos first** | The column beside a video opens on YouTube’s own “Related videos”, in every tab, so the suggestions follow what you’re listening to. |
| **Presets and tabs** | Save filter sets and switch between them with Undo. Every tab has its own filters: 2010 in one, 2016 in the next. |
| **YouTube Music** | Experimental and off by default: it hides tracks by year, length and words in lists and playlists. |
| **Page cleanup** | Hide YouTube Shorts everywhere (they go by themselves when your years end before 2020). Hide SoundCloud reposts so a profile shows only what the artist uploaded. |

## How it looks

<p align="center">
  <img src="docs/media/popup.png" alt="The MetaGroove popup: the year range 2012–2014 on a blue pill, the page drawn as a strip of years with kept videos in blue and hidden ones in red, and the reasons they were hidden" width="300">
  &nbsp;
  <img src="docs/media/in-page.png" alt="A YouTube channel with hidden videos revealed, each with a red reason label, and the MetaGroove status badge in the corner" width="520">
</p>

The popup draws the page you are on as a strip of years: every video stacked by upload year, the ones you keep in blue, the ones MetaGroove hid in red, your years lit behind them. Under it, why things were hidden and how many for each reason. Change a filter and the answer appears where you clicked. The full system is in [DESIGN.md](DESIGN.md).

## Install

**From the stores:** [Chrome Web Store](https://chromewebstore.google.com/detail/metagroove/ijflglpnfblbpkcjilndgnnhlahfdjek) · [Firefox Add-ons](https://addons.mozilla.org/it/firefox/addon/metagroove/)

**From source** (Node.js only, no dependencies):

```bash
node scripts/build.js all
```

| Browser | Load the build |
|---|---|
| Chrome, Edge, Brave | `chrome://extensions` → Developer mode → *Load unpacked* → `dist/chrome` |
| Firefox 128+ | `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → `dist/firefox/manifest.json` |

The store-ready zips land in `dist/` as `metagroove-chrome-v3.2.0.zip` and `metagroove-firefox-v3.2.0.zip`.

On first install three short steps show what MetaGroove does, how to use it and how it should behave. It asks for no years: you pick those when you want to go back.

## Good to know

- **SoundCloud’s search takes no years**, so MetaGroove can only filter what it returns, which is mostly recent. Artist profiles work better.
- **YouTube’s home and side column recommend recent videos.** In a far-away period little of them is left; search and the home card are the way in.
- **Every new tab starts off.** Turn it on from its badge or the popup: your last filters are there.
- **The Subscriptions page stays at today**, because that is what it is for. A switch in Options → Behaviour changes it.
- **A song from 1994 uploaded in 2012 counts as 2012.** The year is when it was uploaded.

## Privacy

Your settings stay in your browser. MetaGroove only talks to YouTube and SoundCloud, and to Google if you add your own YouTube Data API key, to ask things like a video’s publish date or a channel’s upload list. While year labels are on, the date is asked for the videos on your screen, once each; with years set, your YouTube searches carry those years. Suggestions are searched with your YouTube session, so YouTube may count them as your searches. No analytics, no tracking, no server of ours. The list of videos you watched never leaves your browser, unless you save it in a backup. Backups leave the API key out unless you tick the box.

## What’s new in 3.2

- **Search inside your years.** With 2010–2012 set, a search for “minecraft” used to leave 0 of 7 videos; it now brings 20 of 20 from those years. Dates you type yourself are left alone, and pausing brings today’s results back.
- **A way in from the home**: the most watched music, games, comedy and movies of your years.
- **Filters live in one tab.** They used to follow you into every YouTube tab. Now they stay where you turned them on, and in the links you open from there. The filters you had are kept, ready to turn on.
- **The badge is a switch.** Its round button turns the filters of that tab on and off.
- **Videos you watched keep a red bar**, for as long as you want, with import from Google Takeout.
- **Hide live streams, premieres and mixes.**
- **Autoplay stays in your years**, and so does the end of the video.
- **The year on every video again.** 3.1.1 stopped asking YouTube for dates without a filter, and most cards lost their label. Dates are now asked for the videos on screen, and an unanswered one shows both possible years.
- **A welcome that teaches** what it does, how to use it and how it should behave, without asking for years.
- **The popup starts with the question that matters**: which years do you want to go back to?

## What’s new in 3.1.1

- **Closing the popup touches nothing.** It could reload the tab, or drop a running search.
- **Dates in far more YouTube languages.** The year filter read four languages; it now reads all 22 interface languages tested, and if a page’s dates can’t be read it says so instead of hiding everything.
- **Why hidden survives a reload**, with its reasons and years.
- **Suggestions follow you** from video to video, collaborations included.
- **Always show these channels** also holds on the channel’s own page, and a SoundCloud track you open is never hidden.
- **Fewer requests**: YouTube was asked for dates only while filtering by year (changed again in 3.2).
- **Settings are safer**: a storage error can’t reset them, and your API key is out of reach of web pages.

## What’s new in 3.1

- **The page, drawn.** A strip of years shows what is on the page and what was hidden, in the popup, in the badge panel on the page, in the welcome tour and in the guide.
- **Why hidden.** One line per reason, with its count: years outside your range, no date found, blocked words, length, hashtags.
- **Answers where you act.** Change the years or a filter and the count rolls to its new value, a +8 or −3 appears beside the control, and the badge on the page pulses once.
- **Warmer and softer.** Warm paper, rounded cards, one system font; blue still means your choice and red still means hidden.
- **Reads YouTube’s new short dates** (“15y ago”), which made 3.0 hide whole channels as undated.

## What was new in 3.0

- **A new look, top to bottom.** Popup, options, welcome, guide and everything drawn inside YouTube and SoundCloud now share one system: the cobalt band for your years, vermilion for what was hidden, condensed figures you can read at a glance.
- **A welcome that does something.** You pick your years on the first screen and watch an example channel react before you ever open YouTube.
- **One next step at a time.** When a search stops early, the popup says why in one line and offers the one action that helps.
- **Every word rewritten**, in English and Italian: buttons say what they do, limits are stated plainly.
- **A status badge that carries your years**, and red reason labels on revealed cards.
- The filter engine, the channel search, the message contract and your saved settings are unchanged from 2.7.

## Development

```bash
npm test                        # unit tests: engine, migration, contract, formatters, AA contrast in both themes
npm run lint                    # syntax, i18n keys and placeholders, logging, hard-coded strings
node scripts/build.js styles    # regenerate content/ui-styles.js after editing theme.css or content/*.css
node test/manual/live-paths.mjs dist/chrome popup   # a user's path in real Chrome: popup, reload, navigate, languages…
node test/manual/serve.js 8080  # serve the repo for the harness pages in test/manual/
```

Open any extension page through the harness with `?mock=1` to run it against the real background behind a `chrome.*` mock, for example `http://localhost:8080/src/popup/popup.html?mock=1&scenario=channel-partial&lang=it`.

Plain JavaScript, Manifest V3 on both browsers (a service worker on Chrome, an event page on Firefox). What you read is what ships.

```
src/
├── background/   store (one state key, migrations, presets) and the service worker
├── shared/       theme.css (the design tokens), ui.js (components), core.js (filter engine), i18n, schema
├── content/      the runtime inside YouTube, YouTube Music and SoundCloud, drawn in a Shadow DOM
├── popup/        this page, the filters, presets
├── options/      general, behaviour, presets, data, advanced
├── onboarding/   the three-step welcome
├── guide/        recipes and questions
└── _locales/     en, it
```

## In italiano

MetaGroove ti riporta indietro nel tempo su YouTube e SoundCloud. Scegli gli anni una volta: ricerche, canali e suggerimenti vengono da allora, e ogni video mostra il suo anno. Un interruttore ti riporta a oggi. Interfaccia e guida sono anche in italiano.

## Verification

What was tested, on which browsers and sites, and what is not covered yet: [docs/verification](docs/verification/README.md).

## Contributing

Bug reports and pull requests are welcome in [Issues](https://github.com/TX-Breaker/MetaGroove/issues). Run `npm test` and `npm run lint` before opening a PR.

## Licence

[MIT](LICENSE) © TX-Breaker. MetaGroove is not affiliated with YouTube, Google or SoundCloud.

The launch video uses “Happy Beats / Business Moves Vol. 12” by Sascha Ende ([ende.app](https://ende.app/en), CC BY 4.0) and CC0 sound effects by Kenney.nl and unicae_games.
