# DECISIONS

Calls made during the one-shot build, with the reason for each. Newest thinking wins where two entries touch.

## Architecture

1. **GitHub Actions does all the fetching; the page only renders.** The hourly job writes `site/data/latest.json` and deploys it with the site. The browser makes no third-party calls, so the page works whatever those services' CORS policies are, and alerts and the page always agree because one code path scores both.
2. **Run state lives on a `data` branch**, not on `main`: alert dedupe state, the last raw payloads (reused if a source is down), buoy history and the calibration output. `main` stays code-only and hourly commits never collide with code pushes.
3. **No build step, no framework, no chart library.** Plain ES modules and hand-drawn SVG: about 500 lines for six charts on one shared timeline. Runtime dependencies are three small npm packages on the Actions side (`js-yaml`, `suncalc`, `@neaps/tide-predictor`).
4. **Deployed with the official Pages actions** from the same workflow. A push to `main` also triggers a run, so code changes go live without waiting for the hour.
5. **All times are epoch seconds internally and formatted in `Europe/Lisbon`**, in Node and in the browser. Nothing depends on the viewer's time zone or on WET happening to equal UTC.

## Data sources

6. **Three wave models: ECMWF WAM (15 d), NOAA GFS-Wave (16 d), Météo-France MFWAM (10 d).** One request per model, so one failing does not lose the others. Config lists two spare models that are tried if a primary returns nothing.
7. **Sampled 27 km offshore (39.60 N, 9.40 W), not at the beach.** None of these models resolves the canyon, the published thresholds refer to offshore swell, and the nearest 0.25° node to the beach is land.
8. **Scored on total sea state, not the swell partition.** ECMWF publishes no partition, and GFS's primary partition flips identity hour to hour (it read 0 m at the height of Storm Diane). Using the same quantity for all three keeps "model disagreement" about the forecast, not about definitions. The cost: a strong local wind sea inflates Hs. The wind term handles that case.
9. **"Peak period" means three different variables.** ECMWF: true peak period. GFS: its `wave_period` is already peak-like (measured ratio to ECMWF 1.00). MFWAM publishes only mean periods, so its peak is estimated as mean × 1.17, a ratio measured on live data (median over 315 h) and labelled "est." on the page.
10. **Wind from one model (Open-Meteo best match), sea cell.** The default land cell under-reads wind over the line-up. Multi-model wind would sharpen the agreement measure; left out to keep this small.
11. **Tide is computed offline from published harmonic constants** (TICON-4, Nazaré harbour gauge, 50 constituents) with `@neaps/tide-predictor`. Open-Meteo's sea-level variable reaches only about 10 days, short of 8 Jan; the harmonic prediction covers the whole trip, needs no network, and matches two third-party tables within 7 min and 0.13 m. Heights are above LAT. The constants are CC-BY-NC, fine for a personal tool.
12. **Live buoy: three candidates tried in order.** Instituto Hidrográfico's own API host does not resolve from GitHub's runners, and its records list both Nazaré buoys as inactive. NOAA's NDBC relay carries no station off Iberia. The third, NOAA's OSMC relay of GTS reports, does carry the **Nazaré Costeira buoy (WMO 6200199)**, so that is the live source. It gives wave height only and arrives one to three hours late. So the page compares each reading with the models at the reading's own hour, and the "sea now" figure is the models' current hour scaled by that observed/forecast ratio (clamped to 0.6–1.5); period and direction stay model values. Each run appends the latest readings to a history kept on the `data` branch, which is what the charts overlay.
13. **If every buoy candidate fails, the "on now" signal falls back to the models' current hour** and the page says "not observed".
14. **A source that fails keeps its last good payload**, flagged stale in the banner, instead of blanking the page.

## Scoring

15. **One size index, `Hs × Tp × direction weight × period weight`.** Linear rather than energy-style (`Hs² × Tp`) because it maps to metres of face directly and the anchors suggest amplification saturates at large Hs.
16. **Tiers were moved after checking them against 21 documented days** (BIG 45 → 50, XXL 90 → 80, north side of the direction window relaxed, NNE wind reclassified as offshore). Details in RESEARCH.md. The literature alone would have called the 2017 world-record day a NO-GO.
17. **Tow-in likelihood is multiplicative**: size × wind × daylight × visibility × a mild tide term. The research agent proposed a weighted sum (60% wind, 25% daylight, 15% tide); a sum lets a blown-out day keep 40% of its score, which is wrong for a spectator deciding whether to climb to the Fort. With the product, a flat clean day and a giant blown-out day both score near zero.
18. **A day's tier needs two daylight hours at that tier** from a model, and the day's consensus is the lower median across models. One model spiking for one hour does not make a BIG day.
19. **Day score = best contiguous 3 hours of "spectacle"** (tow-in likelihood, scaled up to 100 only as size approaches XXL). A perfect minimum-BIG day scores 60.
20. **Best window = contiguous daylight hours within 80% of the day's peak tow-in score**, at least 2 h, clipped to sunrise and sunset. The Fort's opening hours do not gate it: the clifftop beside the Fort is free and open, and the page says when the Fort itself opens.
21. **Light is reported, not scored.** Golden hour is shaded on every chart and the verdict says how the scene is lit, but the window follows the surfing. From the Fort you never shoot into the sun in late December, so there is no bad-light hour to avoid.

21a. **The page opens in an Overview; "All data" is one tap away.** The first version was a dense two-column terminal view and the owner found it cluttered, twice: first for the amount shown, then for how it looked. The Overview is a single 800 px column read top to bottom: the answer as a headline, the three best stays as a list, a day picker, that day's verdict as plain rows, three charts, right now, webcams. It uses no nested boxes or uppercase micro-labels, hairline dividers between rows, sans numerals and larger type. "All data" is the original view: every model, period, direction, tide, the hourly table and the full ranking. The choice is remembered on the device.
21b. **Explanations sit behind small "i" buttons** next to the terms that need them (hover, tap or keyboard focus). An earlier pass put a dotted underline under every explainable term, which added to the clutter it was meant to relieve. The wording lives in one list (`TIPS` in `site/app.js`).
21d. **Overview charts answer one question each.** Wave height is one averaged line with the spread between forecasts; the wind chart marks in green the hours when the wind is good (calm or offshore) instead of drawing direction arrows; night and golden-hour bands appear only when a day is wide enough to read them; each chart carries its own key, so there is no shared legend.
21c. **Under HOLD the page opens on the next day of the trip**, not on the "best day" of a top block that is ranked on climatology. A day below BIG that still has a window is labelled "Best bet, if you go anyway".
21e. **Third pass on the layout, 22 Dec: one decision at a time.** The owner still found the Overview cluttered, so it was rebuilt around the two questions the page exists for, using the Taste Skill's "spotlight" dashboard layout (the answer, then the evidence beside it, then the choice). First: should I book, and which stay. The headline is the call in words, the evidence is one bar per day of the window (the chance surfers are out, all on one 0 to 100% scale, tap or slide to pick a day), and the three best stays sit beside it on one 0 to 100 track with the booking line marked. Second: which hours on the day picked. The window is the big number, and one chart shows that day from first light to dusk with the best hours as a band through chance, wave height and wind. A third block says what is happening now and has the page's one coloured button, the Fort webcam. The five boxed cards, the pill badges, the range buttons and the multi-day line charts are gone from the Overview; all of them are still in All data.
21f. **One accent colour.** The pink of the tow-in rating now marks only the finding (a big-wave day, the hours to be there, the main action). Wave and wind lines in the Overview are neutral; the purple wind line became slate. The three model colours survive only in All data, where three lines have to be told apart.
21g. **Fewer "i" buttons.** Four remain, on the terms a newcomer cannot guess. The fact labels (Waves, Wind, Forecasts, Daylight, Tides, The Fort) explain themselves on hover, tap or keyboard focus, and one line under them says so.
21h. **Typeface: Figtree**, embedded in `site/font.css` (27 KB, SIL Open Font License, licence in `site/OFL.txt`), so the page still loads nothing from a third party. Labels are sentence case throughout; the letter-spaced capitals and the warning glyphs were removed.
21i. **The stay scale's landmarks come from `config.yaml`.** The page data now carries `bookMin`, `leanMin` and `typicalDay` so the "40: worth booking" mark and "about 10 is typical" are not hard-coded in the front end. No scoring changed.
21j. **Phone columns are narrow (about 17 px for 18 days) on purpose**: the whole window stays visible at once. To make up for the small targets a finger can slide along the chart, the day has previous and next buttons, and the arrow keys work.
21k. **Design checks used for this pass**: the Taste Skill's browser check at 1440, 390, 1024, 768 and 320 px (the last with doubled text size), and the avoid-ai-design linter, which runs on every edit. The linter's first report on the old page flagged the letter-spaced capitals, the warning glyphs, an accented headline word and coloured side stripes; all four are gone. Its "no keyboard focus" finding on `index.html` is a false positive (focus styles are in `style.css`) and is silenced in that file with a comment.

## Block picker

22. **Rank by expected score, not by score minus a risk penalty.** The first version ranked by `mean − 0.5 × band` and put a near-certain flat block first. For someone choosing when to go, a known dud is worse than an open question. `risk_aversion` is still in config, set to 0.
23. **"Weighted by model agreement" is implemented as shrinkage.** Each day's forecast score is pulled toward the climatological prior by `skill(lead time) × agreement`, where agreement halves at a 20-point spread between models. Disagreement and distance both move a day toward "we don't know", and the band widens to match.
24. **Days beyond every model's horizon score on the prior alone** (10 ± 19, from ten winters of reanalysis) and are drawn hatched. Today that covers 5–8 Jan.
25. **A block's score weights its best three days 0.6 / 0.3 / 0.1.** The point of the trip is to catch one great session; a second good day is a bonus. Four-day stays naturally score a little higher than three-day ones.
26. **Top-3 cards must differ by more than two days**, otherwise they would be three slices of the same swell. The full ranking of all 25 stays is one tap away.
27. **A one-line call sits above the cards: BOOK (score ≥ 40), LEAN (≥ 22) or HOLD.** With hindsight only about 15% of stays in late December reach 40 and 25% reach 22, so BOOK is a strong signal by construction.

## Alerts

28. **Dedupe by key in the state file**: `swell|date|tier` (an upgrade from BIG to XXL alerts again), `live|date` with a 12 h floor, `brief|date`. Keys are written only after ntfy accepts the message, so a failed send retries next hour.
29. **Swell-ahead alerts cover trip dates only.** A BIG day before you land is noise. Live alerts are not restricted, so a real one can confirm the pipeline before the trip.
30. **Forecast-change alerts compare against the last forecast you were alerted about**, not the previous hour. Slow drift still trips the wire once it adds up; hour-to-hour jitter does not. Change alerts are at most one per 6 h.
30a. **Change alerts were tightened on 22 Dec after three noisy ones in two days** (approved by the owner). They now fire only when (a) the booking call changes level (HOLD / LEAN / BOOK), (b) the top block changes while the call is LEAN or BOOK, by at least 4 points, or (c) a trip day's *lead-discounted* score moves 20 points, or its tier flips inside 7 days. The earlier rule compared raw day scores, so days 13–14 out flickering between 0 and 49 on one or two models set it off, and under HOLD the "top block" is a climatology ranking that reshuffles whenever a day enters the horizon. Replaying 20–22 Dec through the new rule gives zero change alerts.
31. **Morning brief goes out on the first run between 07:00 and 12:00 Lisbon.** GitHub fires this schedule roughly every 4 hours in practice (gaps of 0.5–9 h observed), so a 07:00–10:00 window could be skipped entirely.
32. **The ntfy topic secret contained characters ntfy rejects.** Rather than leave every alert failing until the secret is re-entered, the sender publishes to the same string with everything except letters, digits, `-` and `_` removed. The topic is never logged. Replacing the secret with a clean value removes the guesswork.

33a. **The schedule has two slots an hour (:23 and :53), not one.** GitHub documents that scheduled runs are delayed, and can be dropped, under load. The first scheduled run arrived five hours after the workflow was created; since then about one slot in seven actually runs. Two slots mean more chances per hour; dedupe keeps alerts from doubling. (An earlier guess that the schedule was blocked by the commit identity was wrong: scheduled runs execute under the repository owner's account.)

## Things the build environment forced

33. **The repository, its visibility, the Pages source and the secret were set by hand.** The session's GitHub access can push code and run workflows but cannot create repositories or touch Pages settings or secrets.
34. **Research was done from search-result summaries.** The sandbox cannot open web pages, so quotes are unverified at page level. The numeric check in Actions is what the thresholds actually rest on.
35. **The live URL could not be opened from the sandbox** (`github.io` is outside its network allowlist). Layout was verified by rendering the same files locally against the pipeline's real data at 390 px and 1360 px, in both themes; deployment was verified from the workflow's deploy job.

## Left out on purpose

- Ensemble forecasts for a true probability band (Open-Meteo has no keyless wave ensemble on the marine endpoint).
- Per-peak logic (First Peak vs Big Mama) and wave set-up on the tide: no source supports numbers for either.
- Scraping webcams or Instagram for a "surfers are out" signal: ruled out in the brief. The signal is the tow-in score plus one-tap links.
- Automatic detection of WSL Yellow/Green alerts: it would need scraping. The alert page is linked.
