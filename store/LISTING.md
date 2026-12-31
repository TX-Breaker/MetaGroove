# MetaGroove 3.2.0: store listings

Everything to paste into the Chrome Web Store developer dashboard and the Firefox Add-ons (AMO) developer hub, in English and Italian. Images are in [chrome/](chrome/) and [firefox/](firefox/); the packages are `dist/metagroove-chrome-v3.2.0.zip` and `dist/metagroove-firefox-v3.2.0.zip` (`node scripts/build.js all`).

Both listings update the existing items (Chrome `ijflglpnfblbpkcjilndgnnhlahfdjek`, Firefox `metagroove`), so the name, the ID and the users stay.

---

## Shared texts

### Name
MetaGroove

### Short description / summary (from the manifest, at most 132 characters)
- **en:** Go back in time on YouTube and SoundCloud: pick the years, see only what was uploaded then. Exact year on every video.
- **it:** Torna indietro nel tempo su YouTube e SoundCloud: scegli gli anni e vedi solo ciò che è stato caricato allora, con l’anno esatto.

### Detailed description: English

```
Go back to the years you pick, on YouTube and SoundCloud.

Both sites keep pushing what is new. Choose a period, say 2010–2012, and MetaGroove leaves only what was uploaded then: the music, the channels, the videos of that time. The filters stay in the tab where you turn them on, and in the links you open from it. One button brings you back to today.

BROWSE AS USUAL, IN YOUR YEARS
• Search YouTube: the results come from your years, not from today.
• Open YouTube's home: a card leads to the most watched music, games, comedy and movies of those years.
• Open a channel or a SoundCloud profile: only those years are left.
• Every video on screen shows its year: "13 years ago" becomes 2013.
• When a video ends, the next one comes from your years too.

WHAT YOU ALREADY WATCHED
A full red bar under every video you watched, with no expiry: YouTube forgets, MetaGroove doesn't. You can bring in your older history from Google Takeout. The list stays in your browser.

SEE THE PAGE, YEAR BY YEAR
The popup draws the page you are on as a strip of years: every video stacked by upload year, the ones you keep in blue, the ones MetaGroove hid in red, your years lit behind them. Under it, Why hidden counts each reason: years outside your range, no date found, blocked words, length, hashtags.

ANSWERS WHERE YOU ACT
Change the years or a filter and the count rolls to its new value, a +8 or −3 appears beside the control, and the badge on the page pulses once.

FILTERS
• Years: a range like 2011–2014, a five-year period in one click, or "2010–today". When YouTube says "13 years ago", MetaGroove finds the exact year and labels the video 2013.
• Length: from 30 seconds to 3 hours, plus No Shorts and Mixes only.
• Words: hide titles that contain "reaction", "live", "cover"… or keep only the ones that contain your words.
• Live streams, premieres and mixes: hide any of them.
• Always show these channels: your favourites skip every other filter.
• Hashtags on SoundCloud: any of your tags, or all of them.

THE WHOLE CHANNEL
Scroll the whole channel (up to about 3,500 videos) or read the full list (up to about 12,000, without loading the page). Always a button, always a Stop.

NOTHING HIDDEN SILENTLY
Show hidden items brings everything back, faded, each card with a red label saying why.

AND MORE
Suggestions from the same artist and years on video pages · presets with Undo · a different period in every tab · hide YouTube Shorts · hide SoundCloud reposts · light and dark theme · English and Italian · a pause shortcut.

GOOD TO KNOW
Years are upload years. SoundCloud's own search takes no years, so there MetaGroove filters what the site returns; artist profiles work better. YouTube Music support is experimental and off by default.

PRIVACY
Your settings stay in your browser. MetaGroove talks only to YouTube and SoundCloud (and to Google if you add your own YouTube Data API key). No analytics, no tracking, no server of ours.

Free and open source (MIT): https://github.com/TX-Breaker/MetaGroove
MetaGroove is not affiliated with YouTube, Google or SoundCloud.
```

### Descrizione dettagliata: Italiano

```
Torna negli anni che scegli tu, su YouTube e SoundCloud.

I due siti spingono sempre le novità. Scegli un periodo, per esempio 2010–2012, e MetaGroove lascia solo ciò che è stato caricato allora: la musica, i canali, i video di quel tempo. I filtri restano nella scheda dove li accendi e nei link che apri da lì. Un pulsante ti riporta a oggi.

NAVIGA COME SEMPRE, NEI TUOI ANNI
• Cerca su YouTube: i risultati vengono dai tuoi anni, non da oggi.
• Apri la home di YouTube: una scheda porta a musica, giochi, comicità e film più visti di quegli anni.
• Apri un canale o un profilo SoundCloud: restano solo quegli anni.
• Ogni video sullo schermo mostra il suo anno: "13 anni fa" diventa 2013.
• Quando un video finisce, anche il prossimo viene dai tuoi anni.

CIÒ CHE HAI GIÀ VISTO
Una barretta rossa intera sotto ogni video che hai visto, senza scadenza: YouTube dimentica, MetaGroove no. Puoi portare dentro la cronologia più vecchia da Google Takeout. L'elenco resta nel tuo browser.

LA PAGINA, ANNO PER ANNO
Il popup disegna la pagina che stai guardando come una fila di anni: ogni video impilato per anno di caricamento, in blu quelli che tieni, in rosso quelli che MetaGroove ha nascosto, dietro illuminati i tuoi anni. Sotto, Perché nascosti conta ogni motivo: anni fuori intervallo, senza data, parole escluse, durata, hashtag.

RISPONDE DOVE AGISCI
Cambia gli anni o un filtro: il conteggio scorre al nuovo valore, accanto al comando compare +8 o −3, e il badge nella pagina pulsa una volta.

FILTRI
• Anni: un intervallo come 2011–2014, un quinquennio con un clic, oppure "2010–oggi". Quando YouTube scrive "13 anni fa", MetaGroove trova l'anno esatto e lo segna: 2013.
• Durata: da 30 secondi a 3 ore, più Niente Shorts e Solo mix (30 min+).
• Parole: nascondi i titoli che contengono "reaction", "live", "cover"… oppure tieni solo quelli con le tue parole.
• Dirette, anteprime e mix: nascondi quelli che non vuoi.
• Mostra sempre questi canali: i tuoi preferiti saltano ogni altro filtro.
• Hashtag su SoundCloud: almeno uno dei tuoi tag, o tutti.

TUTTO IL CANALE
Scorri tutto il canale (fino a circa 3.500 video) o leggi l'elenco completo (fino a circa 12.000, senza caricare la pagina). Sempre un pulsante, sempre uno Stop.

NIENTE VIENE NASCOSTO IN SILENZIO
Mostra i nascosti riporta tutto, sbiadito, e ogni scheda ha un'etichetta rossa che dice perché.

E IN PIÙ
Suggerimenti dello stesso artista e degli stessi anni nelle pagine video · preset con Annulla · un periodo diverso in ogni scheda · nascondi gli Shorts di YouTube · nascondi i repost di SoundCloud · tema chiaro e scuro · italiano e inglese · scorciatoia per la pausa.

BUONO A SAPERSI
Gli anni sono quelli di caricamento. La ricerca di SoundCloud non accetta anni, quindi lì MetaGroove filtra ciò che il sito restituisce; i profili degli artisti funzionano meglio. YouTube Music è in prova e spento di default.

PRIVACY
Le impostazioni restano nel tuo browser. MetaGroove parla solo con YouTube e SoundCloud (e con Google se aggiungi la tua chiave YouTube Data API). Nessuna statistica, nessun tracciamento, nessun nostro server.

Gratuito e open source (MIT): https://github.com/TX-Breaker/MetaGroove
MetaGroove non è affiliato a YouTube, Google o SoundCloud.
```

### What's new in 3.2 (release notes)
- **en:** Filters now live in one tab: where you turn them on, and in the links you open from there. Your filters are kept, ready to turn on. The badge has an on/off button. Videos you watched keep a red bar with no expiry. Hide live streams, premieres and mixes. Autoplay stays in your years. Search YouTube inside your years. A card on YouTube's home leads to the most watched videos of the period. The year is back on every video on screen, and shows both possible years when YouTube gives no exact date. A new welcome shows how it works, without asking for years.
- **it:** I filtri ora valgono in una scheda sola: dove li accendi e nei link che apri da lì. I tuoi filtri restano, pronti da accendere. Il badge ha un pulsante acceso/spento. I video già visti hanno una barretta rossa senza scadenza. Nascondi dirette, anteprime e mix. La riproduzione automatica resta nei tuoi anni. Cerca su YouTube nei tuoi anni. Una scheda nella home di YouTube porta ai video più visti del periodo. L'anno torna su ogni video sullo schermo, e mostra i due anni possibili quando YouTube non dà la data esatta. Un nuovo benvenuto spiega come funziona, senza chiedere anni.

### What's new in 3.1 (release notes)
- **en:** The page, drawn: a strip of years shows what is on the page and what was hidden, in the popup, in the badge panel, in the welcome tour and in the guide. Why hidden: one line per reason, with its count. Every change answers where you act: the count rolls, a +N/−N appears beside the control, the badge pulses. A warmer, softer look. Reads YouTube's new short dates ("15y ago"), which made 3.0 hide whole channels as undated.
- **it:** La pagina, disegnata: una fila di anni mostra cosa c'è e cosa è stato nascosto, nel popup, nel pannello del badge, nel benvenuto e nella guida. Perché nascosti: una riga per motivo, con il conteggio. Ogni modifica risponde dove agisci: il conteggio scorre, accanto al comando compare +N/−N, il badge pulsa. Un aspetto più caldo e morbido. Legge le nuove date brevi di YouTube ("15y ago"), che nella 3.0 facevano nascondere interi canali come senza data.

### Links
- Homepage: https://github.com/TX-Breaker/MetaGroove
- Support: https://github.com/TX-Breaker/MetaGroove/issues
- Privacy policy: https://github.com/TX-Breaker/MetaGroove/blob/main/PRIVACY.md (the file is [PRIVACY.md](../PRIVACY.md); it is live once the repository is pushed)
- Promo video: upload `brag-output/brag.mp4` to YouTube and paste its URL (Chrome only; optional)

---

## Chrome Web Store

### Store listing
| Field | Value |
|---|---|
| Category | Entertainment |
| Language | English (default) + Italian (add a localized listing with the Italian texts above) |
| Store icon | [chrome/icon-128.png](chrome/icon-128.png) (128×128, 96×96 artwork on a transparent 16 px margin) |
| Screenshots (1280×800, up to 5 per language) | [chrome/screenshot-en-1…5.png](chrome/), [chrome/screenshot-it-1…5.png](chrome/) |
| Small promo tile (440×280) | [chrome/promo-small-440x280.png](chrome/promo-small-440x280.png) |
| Marquee promo tile (1400×560) | [chrome/promo-marquee-1400x560.png](chrome/promo-marquee-1400x560.png) |

### Privacy practices tab

**Single purpose**
> MetaGroove takes YouTube, SoundCloud and YouTube Music back to the years the user picks: it searches YouTube inside those years, filters the videos and tracks shown by upload year (and length, words, channels, hashtags), and shows what it hid and why.

**Permission justifications**
| Permission | Justification |
|---|---|
| `storage` | Saves the user's filters, presets, preferences, per-tab settings, the ids of the YouTube videos they watched (to mark them) and the cache of exact upload years in the browser. Nothing is sent anywhere. |
| `activeTab` | Lets the popup talk to the tab the user is looking at: read what MetaGroove did on that page (counts per year and per reason), start or stop a channel search, show hidden items, and reload the tab when the user asks. |
| Host permission `youtube.com`, `music.youtube.com` | The content scripts filter the videos YouTube and YouTube Music show, read their dates and lengths, ask YouTube for the publish date of the videos on screen, add the chosen years to the user's YouTube search, and, when the user starts a channel search or a suggestion, read a channel's upload list or a video's publish date from YouTube itself. |
| Host permission `soundcloud.com` | The content script filters the tracks SoundCloud shows and reads their dates, lengths and hashtags. |
| Host permission `www.googleapis.com` | Used only if the user adds their own YouTube Data API key in the options, to ask for exact publish dates. |

**Remote code:** No, I am not using remote code. All JavaScript ships in the package; nothing is fetched and evaluated.

**Data usage:** tick none of the data types (MetaGroove collects no user data). Certify all three statements: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used or transferred to determine creditworthiness or for lending.

**Privacy policy URL:** https://github.com/TX-Breaker/MetaGroove/blob/main/PRIVACY.md

### Distribution
Public, all regions. Free.

---

## Firefox Add-ons (AMO)

| Field | Value |
|---|---|
| Name | MetaGroove |
| Summary (≤ 250) | the short description above (en; add the Italian one as a localized summary) |
| Description | the detailed descriptions above (AMO accepts the same plain text) |
| Categories | Photos, Music & Videos |
| Tags | youtube, soundcloud, music, filter, year |
| Support site | https://github.com/TX-Breaker/MetaGroove/issues |
| Homepage | https://github.com/TX-Breaker/MetaGroove |
| License | MIT License |
| Privacy policy | paste the English part of [PRIVACY.md](../PRIVACY.md) |
| Screenshots | [firefox/screenshot-en-1…5.png](firefox/) (1280×800; the same images as Chrome) |
| Icon | from the package (`assets/icons/icon-128.png`) |
| Data collection (manifest) | none (`data_collection_permissions.required: ["none"]`) |

### Notes to reviewer
```
MetaGroove 3.2.0. Plain JavaScript, no bundler, no minification, no remote code: the package is src/ copied as is by scripts/build.js, which only writes the Firefox manifest. Source: https://github.com/TX-Breaker/MetaGroove (npm test runs the unit tests; no dependencies).

To try it: open https://www.youtube.com/@VirtualRiot/videos, click the toolbar icon and pick 2010–14. Then search YouTube for "minecraft": the search is repeated once with YouTube's own before:/after: words, so results come from those years. The popup shows the page as a strip of years and why items were hidden; "Show hidden items" brings hidden cards back with a red label.

shared/innertube.js asks YouTube's own public endpoints (the same requests the page makes) for exact upload dates and, when the user starts "Read the full list", a channel's upload list. content/yt/page-bridge.js runs in the page's world only to read the video grid data YouTube keeps as a JavaScript property, and answers over window.postMessage.
```
