---
name: MetaGroove
description: A listening card for YouTube and SoundCloud – your years in cobalt, what was hidden in vermilion, the page drawn as a strip of years.
colors:
  brand: "#2141b5"
  brand-strong: "#172f88"
  brand-soft: "#e6e9f5"
  brand-text: "#1d3aa6"
  on-brand: "#ffffff"
  cut-vermilion: "#c8361b"
  cut-text: "#ad2d15"
  cut-soft: "#f8e2d9"
  paper: "#f3eee6"
  surface: "#fbf8f3"
  card: "#fffdf9"
  surface-2: "#f6f1e9"
  sunken: "#ece5da"
  ink: "#231e19"
  ink-muted: "#6e655c"
  hairline: "#e2d9cc"
  rule-strong: "#857a6e"
  success: "#1b7140"
  warning: "#7f4d08"
  danger: "#a1222b"
  dark-paper: "#1a1714"
  dark-surface: "#24201c"
  dark-card: "#2a2520"
  dark-ink: "#f1ebe3"
  dark-ink-muted: "#b3a99e"
  dark-hairline: "#3a332c"
  dark-brand: "#4a69e2"
  dark-brand-text: "#aebdff"
  dark-cut: "#ff6a4d"
  scrim: "rgba(0, 0, 0, 0.8)"
  thumb-pine: "#2b5d4f"
  thumb-rust: "#8a4a26"
  thumb-indigo: "#3b3f6b"
  thumb-olive: "#6f6330"
  thumb-plum: "#5a2f4a"
  thumb-teal: "#1f6274"
  thumb-brick: "#7d3528"
typography:
  display:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "40px"
    fontWeight: 700
    lineHeight: 1.05
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.1
  figure:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "tnum"
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  sm: "6px"
  md: "8px"
  card: "12px"
  pill: "999px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "20px"
  s6: "24px"
  s7: "32px"
  s8: "40px"
components:
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "14px 16px"
  range-pill:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    typography: "{typography.figure}"
    rounded: "{rounded.pill}"
    padding: "4px 14px"
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    rounded: "{rounded.md}"
    height: "34px"
    padding: "0 14px"
  button-primary-hover:
    backgroundColor: "{colors.brand-strong}"
  button-secondary:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "34px"
    padding: "0 14px"
  reason-label:
    backgroundColor: "{colors.cut-vermilion}"
    textColor: "{colors.on-brand}"
    rounded: "{rounded.pill}"
    padding: "3px 9px"
  status-badge:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "36px"
  delta-chip:
    backgroundColor: "{colors.cut-soft}"
    textColor: "{colors.cut-text}"
    rounded: "{rounded.pill}"
    padding: "1px 7px"
---

# Design System: MetaGroove

## Overview

**Creative North Star: "The Listening Card"**

MetaGroove 3.1 reads like the cards in a record shop's listening corner: warm paper, soft rounded cards, handwritten-plain labels, and one honest picture of what is in the crate. That picture is the **year strip**: every video or track on the page, stacked by upload year, kept in cobalt, hidden in vermilion, with the years you asked for lit behind them. It answers the three questions the 3.0 interface left open: what is on this page, what MetaGroove hid, and why.

The interface is a working tool (popup, options, in-page badge) and one reading page (guide). It speaks through figures and short labels, not paragraphs, and it answers every action where the hand is: the count rolls to its new value, the strip's bars grow or shrink, a small "−8" appears beside the filter that did it.

Rejected on purpose: the cold industrial wallbox of 3.0 (cobalt slabs, printed double rules, condensed DIN), the purple-SaaS card stack of 2.x, dark-neon waveform looks, walls of explanatory text.

The logo is the original MetaGroove mark (a note whose flag is a play button) in cobalt and ink (`design/icon/recolor.js`), shown at the left of every header on a white rounded square.

**Key Characteristics:**
- Warm paper ground, soft cards with 12px corners and a warm shadow; no rules between groups.
- Cobalt means *your choice*: the range, "on", the primary action. Vermilion means *hidden by MetaGroove* and nothing else.
- The year strip is the signature and appears in the popup, the badge panel, the welcome tour and the guide.
- Every figure in tabular numerals; one system face everywhere.
- Motion answers actions, never decorates: ≤ 400 ms, ease-out, gone under reduced motion.

## Colors

### Primary
- **Brand Cobalt** (#2141b5, dark #4a69e2): the range pill, kept bars in the strip, switches that are on, primary buttons.
- **Brand Strong** (#172f88): hover and pressed.
- **Brand Soft** (#e6e9f5, dark #262b45): the range band behind the strip, selected chips.
- **Brand Text** (#1d3aa6, dark #aebdff): links, active counts.

### Secondary
- **Cut Vermilion** (#c8361b, dark #ff6a4d): hidden bars, the hidden count, reason labels, delta chips for hidden items, the toolbar badge.

### Neutral
- **Paper** (#f3eee6, dark #1a1714): page ground and popup body.
- **Surface** (#fbf8f3, dark #24201c) and **Card** (#fffdf9, dark #2a2520): headers, cards, panels.
- **Ink** (#231e19, dark #f1ebe3) and **Ink Muted** (#6e655c, dark #b3a99e): AA on every ground (`test/contrast.test.js`).
- **Hairline** (#e2d9cc) inside cards only; **Rule Strong** (#857a6e) for control borders (3:1).

### Named Rules
**The One Ink Rule.** Vermilion is never decoration, never an error colour, never emphasis. If it is red-orange on screen, MetaGroove hid something.
**The Choice Rule.** Cobalt marks what the user chose or can act on; a cobalt slab with nothing to choose is not allowed.

## Typography

One face: the system UI font. Hierarchy comes from size and weight; numbers use tabular figures (`font-variant-numeric: tabular-nums`) so counts do not jump while they roll. The condensed DIN face of 3.0 is retired (`--mg-font-strip` is now an alias of `--mg-font`).

- **Display** (700, 40px): welcome step titles.
- **Headline** (700, 26px): options section titles, the popup's hidden count.
- **Figure** (700, 28px, tnum): the range pill and counts.
- **Title** (650, 14px): card titles, filter names.
- **Body** (13–16px, 1.45–1.6): descriptions and guide text, measure ≤ 70ch.
- **Label** (600, 12px): buttons, chips, strip labels.

## Layout

The popup is a fixed 380px column (≤ 600px tall): header (logo, page context, master switch), then cards in the order of the task – This page (range pill, year strip, counts, show hidden), Why hidden, Filters, Whole channel – and a pinned presets footer. Options, guide and welcome use one centred column of cards (780–1080px); the guide adds a sticky index; the welcome page sets its three teaching steps beside an example list whose periods can be tried without saving anything, topped by the year strip and stacks below 900px. Spacing is the 4px scale; 12px between cards in the popup, 24px on pages.

## Elevation & Depth

Cards sit on the paper with a warm two-layer shadow (`--mg-shadow-card`); floating things (menus, toasts, the in-page badge and its panel) use `--mg-shadow-2`. No printed rules, no inner borders between groups; rows inside a card are separated by space or a hairline.

## Shapes

6px for chips and small controls, 8px for buttons and inputs, 12px for cards and panels, pill for the range, the badge, reason labels and delta chips.

## Motion

- **Roll**: counts animate from the old to the new value in 320ms (`--mg-dur-roll`).
- **Morph**: opening a filter row, editing the range and switching page states run inside `document.startViewTransition` where available (240ms, `--mg-dur-morph`); otherwise the view swaps.
- **Delta**: "−8" / "+3" chip beside the control that caused the change, 2s.
- **Pulse**: the in-page badge scales 1 → 1.06 → 1 once (240ms) when a filter change moves its count.
- **Fade**: cards hidden by a filter change fade out (160ms) before collapsing; cards hidden while browsing hide at once.
- Under `prefers-reduced-motion` every duration is 0: values still update, chips still appear.

## Components

### Year strip
One bar per upload year from the earliest present (never before 2005) to this year; kept part cobalt, hidden part vermilion, stacked; a soft cobalt band behind the years in range; a hatched top on bars whose years are approximate; "No date" as a separate bar. Labels: first year, the range ends, last year. One focusable element, arrow keys move between years and announce "2016 · 0 shown, 6 hidden".

### Why hidden
One line per rule that hid something: label, count, proportional vermilion bar. With nothing hidden, one line says what the page holds ("All 36 videos are inside 2012–2014").

### Range pill
The active range in reversed figures on cobalt, the size of a figure; tapping it opens the year editor in place (inputs, five-year periods, keep undated).

### Status badge (in page)
A pill in the chosen corner, in two parts: the round lamp button turns the filters of that tab on and off (cobalt when on, muted when off); the rest shows the hidden count and the range and opens the panel. Off, the last range stays, muted. Its panel: mini year strip, why hidden, Show hidden / Open filters.

### Reason label (in page)
A vermilion pill on each revealed card, year first: "2016 · outside your years", "Contains “reaction”".

### Buttons, switches, notes
Primary cobalt fill, secondary card with a strong-rule border, ghost in brand text; 1px press. Switch track cobalt when on. One tinted note at a time with at most one action.

## Do's and Don'ts

### Do:
- **Do** show what the page holds as a figure or a bar before saying it in a sentence.
- **Do** answer every change where it was made (roll, delta, strip).
- **Do** keep vermilion for hidden items and their counts.
- **Do** give every action a verb and an object.

### Don't:
- **Don't** put a cobalt slab where nothing can be chosen.
- **Don't** separate groups with rules; use cards and space.
- **Don't** explain with a paragraph what a figure already shows.
- **Don't** animate on first paint beyond the strip growing once, or longer than 400ms.
- **Don't** use purple, gradients, glass or glowing edges.
