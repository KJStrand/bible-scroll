# Scroll: Bible in a Year

A swipeable, installable (PWA) Bible-in-a-Year reader that follows the day-by-day plan of
Ascension's *The Bible in a Year*, which is built on Jeff Cavins's **Great Adventure Bible Timeline**
(12 color-coded periods plus "Messianic Checkpoint" Gospel stretches).

Unofficial personal project, not affiliated with Ascension.

## Features
- **365 days, exactly as the plan lists them**: 2–3 readings a day, tagged by period.
- **Card feed**: each day is a vertical stack of full-screen cards (cover → text → finish).
  Text is measured into cards so it fits any screen and text size. A "Scroll" layout is available too.
- **After each day**: *Next day*, *Surprise me* (random unread day), *Previous day*, or *Progress*.
  The back button retraces your path.
- **Progress**: a timeline ribbon, per-period progress with 🏅, a 365-day map, and a 12-month heatmap.
  A day counts as read for 365 days, then it's fresh again for next year's pass.
- **Staying engaged**: a streak with rest-day 🛡️ shields (earn one every 7 days; each covers a missed day),
  milestone toasts, confetti, and **Flashbacks**: spaced-repetition recall cards
  (1 → 3 → 7 → 16 → 35 → 90 days) that ask what happened on a day you've read, then reveal its section headings.
- **Private**: no accounts and no analytics. Everything is stored in `localStorage` on the device,
  with export/import backup.
- **Offline**: the service worker caches the app plus each day you open, and Settings can save all 365 days (~6 MB).

## Text sources (public domain)
- **Berean Standard Bible (BSB)** for the 66 books it contains.
- **World English Bible (WEB)** for Tobit, Judith, Wisdom, Sirach, Baruch (incl. ch. 6, the Letter of Jeremiah),
  1–2 Maccabees, and the Greek portions of Esther (mapped to chapters 10–16) and Daniel (3:24–90, 13, 14).

Both come from [seven1m/open-bibles](https://github.com/seven1m/open-bibles).

## Rebuilding the data
```sh
# 1. plan: PDF -> tools/plan-source.json (only needed if the plan changes)
pdftotext -layout Bible-in-a-Year-Reading-Plan.pdf /tmp/plan.txt
python3 tools/parse_plan.py /tmp/plan.txt tools/plan-source.json

# 2. text: plan + USFX Bibles -> data/plan.json + data/days/NNN.json
curl -LO https://raw.githubusercontent.com/seven1m/open-bibles/master/eng-bsb.usfx.xml
curl -LO https://raw.githubusercontent.com/seven1m/open-bibles/master/eng-web.usfx.xml
python3 tools/build_days.py tools/plan-source.json eng-bsb.usfx.xml eng-web.usfx.xml data
```
After changing app files, bump `VERSION` in `sw.js` so installed copies update.

## Run locally
```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Deploy (GitHub Pages)
Push to `main`, then go to **Settings → Pages → Deploy from a branch → `main` / root**.
The site will be at `https://<user>.github.io/bible-scroll/`.

## Install on iPhone
Open the site in **Safari** → **Share** → **Add to Home Screen**.
