# RESEARCH: what makes a big, surfable day at Praia do Norte

Researched 20 Dec 2026 for a trip of 25 Dec 2026 → 8 Jan 2027. Every number below lives in `config.yaml`; this file says where it came from and how far to trust it.

## How the research was done, and its limits

1. **Literature pass (four parallel agents).** The build sandbox could not open web pages (its network allows only package registries and GitHub), so every quote here comes from **web-search result text, not from pages read in full**. Wording may be slightly off. Nothing single-sourced is rated high.
2. **Quantitative check (the part that carries the weight).** `scripts/calibrate.mjs` ran on GitHub Actions and scored 21 documented days plus ten winters of reanalysis with the deployed scoring code. Results: [`research/calibration.md`](research/calibration.md). The thresholds were then moved to fit that record (see "What the check changed").

Confidence scale: **high** = confirmed by the reanalysis check or by two independent sources; **medium** = one credible source, or consistent with the check; **low** = rule of thumb, blog-level, or my interpolation.

## Thresholds at a glance

Size index: `SI = Hs [m] × Tp [s] × w_dir × w_period`, applied to each model's total sea state at a deep-water point 27 km offshore (39.60 N, 9.40 W). Estimated largest set faces ≈ `0.22 × SI` metres.

| Threshold | Value | Basis | Confidence |
|---|---|---|---|
| **BIG** | SI ≥ 50, Hs ≥ 3.0 m, Tp ≥ 12 s (≈ 11 m / 36 ft faces) | Every WSL tow-contest day with operational-model data reads SI 52–73 (2021-12-13, 2022-02-10, 2024-01-22, 2025-02-18). WSL's own criterion is "consistent waves with a minimum of 25 feet on the face" | **medium-high** |
| **XXL** | SI ≥ 80, Hs ≥ 4.5 m, Tp ≥ 16 s, direction 280–335° (≈ 18 m / 58 ft faces) | Gap between ordinary contest days (52–73) and giant days: 2025-12-13 "sets to 75 ft" 82–84; 2024-02-24 119; record day 2020-10-29 ERA5 94 | **medium** as a line; **low** as a predictor of a record wave (see below) |
| **NO-GO** | anything else | — | — |
| Direction weight | 1.0 for 287–320°; 0.75 at 277° and 0.85 at 330°; 0.25–0.3 beyond 250° / 350° | West side: EGUsphere 2026 preprint (best focusing 275–315°), Surfline (WNW–NW best). North side relaxed by the check | **medium** |
| Period weight | 0 below 12 s; 0.6 → 1.0 from 12 → 14 s | Surf-guide rule of thumb (≥ 14 s meaningful, 16–20 s "supercharged"); physics from Instituto Hidrográfico | **low** on the exact numbers |
| Face factor | 0.22 m per SI unit (0.18–0.27) | Three press-quoted days; describes typical largest sets, not the one record wave | **low** |
| Storm flag | Hs ≥ 7.5 m | Storm Diane (19–20 Dec 2026): 7–9.5 m, one tow wave reported | **medium** |
| Wind | offshore 20–150°: ideal ≤ 20 km/h (11 kt), blown ≥ 60 (32 kt); onshore 200–340°: ideal ≤ 8 (4 kt), blown ≥ 32 (17 kt); gusts ≥ 60 = blown | Three sourced anchors, then checked against ERA5 wind on the documented days | **medium** for direction sectors, **low** for exact speeds |
| Tide | mid tide rising best (factor 1.0), extremes 0.6–0.75; moves the hourly score by at most 25% | Guides disagree; none quantifies it | **low** |
| Daylight | 0 at night; full from 45 min after sunrise to 13:00; 0.85 to 15:30; 0.6 after | WSL first calls 08:00–09:00; morning is the repeatedly named window | **medium** |
| Fog | visibility < 5 km halves the score, < 1 km = 0.1 | Fog delayed four WSL runs | **medium** that it matters, **low** on values |
| Tow-in "likely" | score ≥ 60 | 13 of 16 documented sessions score ≥ 60 (the other three: a paddle contest, a 30–40 ft contest at 53, and a storm day with two surfers out); storm days score < 35 | **medium-high** |
| Forecast skill | weight 0.95 at 3 d, 0.55 at 7 d, 0.25 at 10 d, 0.06 at 16 d | NOAA wave-ensemble verification; ECMWF 10-day ensemble study | **medium** on shape, **low** on values |
| Block prior | day score 10 ± 19 | Ten winters of ERA5, 20 Dec – 10 Jan | **medium** |

## The reanalysis check

Scored with the deployed code. ERA5-Ocean is a 0.5° reanalysis; on the days where operational models are archived it reads about 10% lower in height (range 0–19%), so treat its tiers as a lower bound.

| Date | Record | ERA5 at best daylight hour | Tier | Wind (ERA5) | Tow-in |
|---|---|---|---|---|---|
| 2011-11-01 | McNamara 23.8 m record | 3.5 m @ 15 s WNW · SI 53 | BIG | NE 9 km/h | 76% |
| 2013-01-28 | McNamara "100 ft" claim | 4.7 m @ 16 s NW · SI 78 | XXL | SSW 15 | 92% |
| 2013-10-28 | St Jude: Burle, Gabeira | 4.5 m @ 17 s NW · SI 76 | BIG | WSW 13 | 74% |
| 2014-02-02 | Cotton, Storm Brigid | 6.2 m @ 18 s NW · SI 109 | XXL | SSE 4 | 93% |
| 2014-12-11 | XXL Awards session | 4.9 m @ 20 s NNW · SI 84 | XXL | NNE 21 | 91% |
| 2017-11-08 | Koxa 24.4 m record | 4.2 m @ 17 s NNW · SI 56 | BIG | NNE 28, gust 37 | 71% |
| 2018-01-18 | Vau "Big Mama" | 5.4 m @ 18 s NNW · SI 83 | XXL | NNE 15 | 93% |
| 2018-11-16 | WSL paddle contest | 3.0 m @ 14 s WNW · SI 44 | NO-GO | SE 16 | 44% |
| 2020-02-11 | First Tow Challenge; Gabeira 22.4 m | 4.3 m @ 16 s NW · SI 68 | BIG | NNE 12 | 93% |
| 2020-10-29 | Steudtner 26.2 m, current record | 5.3 m @ 18 s NW · SI 94 | XXL | calm | 100% |
| 2021-12-13 | Tow Challenge | 3.2 m @ 15 s NW · SI 49 (MFWAM 60) | NO-GO (MFWAM BIG) | SE 20 | 62% |
| 2022-02-10 | Tow Challenge | 3.8 m @ 17 s NW · SI 63 (MFWAM 73) | BIG | SSE 20 | 94% |
| 2024-01-22 | Big Wave Challenge, 30–40 ft | 3.2 m @ 15 s WNW · SI 50 (MFWAM 66) | BIG | SSW 13 | 53% |
| 2024-02-24 | Steudtner 28.6 m claim, stormy, two surfers out | 5.7 m @ 16 s NW · SI 91 (MFWAM 119, XXL) | BIG | NW 28, gust 40 | 14% |
| 2025-02-18 | Big Wave Challenge, 25–35 ft, lowest contest day | 4.3 m @ 17 s W · SI 58 (ECMWF 66, GFS 63, MFWAM 62) | BIG | SE 20 | 90% |
| 2025-12-13 | Big Wave Challenge, sets to 75 ft | 4.5 m @ 17 s NW · SI 75 (ECMWF 84, MFWAM 82, GFS 69) | XXL | NE 14 | 96% |
| *2014-01-06* | *Hercules: 10 m, onshore* | 7.0 m @ 20 s WNW · SI 142 | XXL | SW 21, gust 43 | 29% |
| *2021-12-12* | *Contest day lost to fog* | 3.5 m @ 18 s NW · SI 64 | BIG | calm | 96% |
| *2026-01-28* | *Storm Kristin: tow-in called off* | 6.1 m @ 16 s WNW · SI 97 | XXL | WSW 18, gust 30 | 33% |
| *2026-12-20* | *Storm Diane: one tow wave* | operational: 7.3 m @ 16 s NW · SI 112 | XXL | NNW 32, gust 59 | 9% (live build) |

What this shows:

- **The tiers separate "tow day" from "not".** 14 of 16 documented sessions come out BIG or XXL in ERA5; all six with operational-model data do. The two ERA5 misses are a paddle contest and a day ERA5 under-reads by 9%.
- **The tow-in score separates clean days from storm days.** The 16 documented sessions score a median of 90%, and 13 of them score ≥ 60%. The exceptions are the paddle contest (44%), the 30–40 ft contest of 2024-01-22 (53%) and the stormy 2024-02-24, when only two surfers went out (14%). Called-off and storm days score 9–33%.
- **Fog is invisible to reanalysis.** The 12 Dec 2021 fog day scores 96%. The live build uses forecast visibility, which reanalysis lacks.
- **XXL is a soft line.** The 2011 and 2017 world records were ridden on days the index puts mid-BIG (SI 53–56). Offshore height × period predicts the typical largest sets, not the single freak wave. Read XXL as "exceptional day", not "record or no record".

### What the check changed

| Setting | Before (literature only) | After | Why |
|---|---|---|---|
| BIG line | SI 45 | SI 50 | Operational models read 52–73 on real contest days; 45 let paddle-size days in |
| XXL line | SI 90, Hs ≥ 5.0 m | SI 80, Hs ≥ 4.5 m | 90 excluded 2025-12-13 and 2018-01-18, both described as giant |
| Direction, north side | weight 0.45 at 332° | 0.85 at 330°, 0.6 at 340° | Three giant days read 328–332° in ERA5, including the 2017 record |
| Offshore wind sector | 45–150° | 20–150° | Sessions ran in NNE 12–28 km/h (2014-12-11, 2017-11-08, 2020-02-11) |
| MFWAM peak period | swell-partition period × 1.12 | mean period × 1.17 | Measured on live data: ECMWF peak / MFWAM mean, median 1.17 over 315 h |
| Block prior | 12 ± 22 (guess) | 10 ± 19 | Ten winters of ERA5 |

## Base rates for the trip's time of year

ERA5, 20 Dec – 10 Jan, winters 2015/16 – 2025/26, 242 days:

- 19% of days reach BIG; 1% reach XXL. 12% score tow-in ≥ 60%.
- Daily maximum Hs: median 2.7 m (9 ft), 90th percentile 4.3 m (14 ft).
- A blind 3-day stay contains a BIG+ day 31% of the time; a 4-day stay 34%.
- Year to year it swings from zero BIG days (2018/19) to eleven (2015/16).
- With hindsight, only 13–16% of stays score ≥ 40 and 23–27% score ≥ 22. Those are the "book" and "lean" lines.

## Literature findings

### Swell direction
- Best canyon focusing for swell from about 275–315° (Hope, Rainville et al., "Focusing of Swell at the Nazaré Submarine Canyon", EGUsphere preprint, 2026). *medium-high*
- Surfers and forecasters name 290–315° as the biggest window (Surfer Today; Nacionale). *medium*
- "Strongest swells from WNW to NW"; "North-northwest to N swells are not a favorable direction" (Surfline, "Mechanics of Nazaré"). *medium*. The reanalysis check softens the second half: model directions near 330° still produced giant days.
- A 2024 Surfline event forecast called a WNW swell "more west than we ideally like". *medium*

### Period
- Long period matters because the swell must feel the depth contrast between the canyon and the shelf: refraction over the canyon, convergence with the wave crossing the northern shelf, then abrupt shoaling (Instituto Hidrográfico, "Onda da Nazaré, como se forma"). *medium-high on mechanism*
- No source gives a hard period cut-off. "≥ 14 s meaningful, 16–20 s supercharged" is a surf-guide rule of thumb. *low*
- Record-class days ran at 17–20 s (reanalysis check). *high*

### Size
- WSL runs the Nazaré event on "consistent waves with a minimum of 25 feet on the face" (WSL; Red Bull). *high*
- The canyon roughly doubles wave height, e.g. 10 m offshore → about 20 m at Praia do Norte (Instituto Hidrográfico, via Observador and Surftotal). *medium*
- Record day 2020-10-29: 5.4 m @ 18 s NW (Surf-Forecast hindcast, via Surfer) and "> 6 m, 17 s" (NASA Earth Observatory). ERA5 reads 5.3 m @ 18 s. *high*
- Works at "all sizes, no limit on max size" (Surfline); the limit on giant days is the wind that comes with them. *medium*

### Wind
- Offshore is NE–SE; "handles onshore up to 12 km/h" (portugalsurfspots.com; windy.app spot statistics). *medium / low*
- WSL green lights cite "very large swell and light winds" (Feb 2020) and "light offshore wind" (Dec 2021). *medium-high*
- Strong offshore "made it more challenging" (WSL report, 18 Feb 2025). *medium*
- Storm Diane, 20 Dec 2026: W–NW gusts near 70 km/h "kept most surfers away" (Nacionale). The live build read NNW 32 km/h gusting 59 that day. *medium*
- Mornings are lighter: "offshore wind is expected, especially during the morning" (nazarewaves.com). *medium*

### Tide
- "Mid incoming tide preferred, works across a wide range" (Surfline spot guide, second-hand); "around mid tide" (surfinginportugal.com); one guide says low, one says mid-to-high. No surfer or forecaster quote was found. *low*. Hence the small weight.

### Session timing and the Fort
- WSL first calls at 08:00 (11 Feb 2020) and 09:00 (10 Feb 2022); free-surf reports come in "at first light". *medium-high*
- Fog pushed starts to 14:30 (12 Dec 2021) and 10:40 (13 Dec 2025), when round two was abandoned in "fading evening light". *medium-high*
- The WSL window for 2026/27 is 1 Nov – 31 Mar; Yellow Alert up to 72 h out, Green Alert within 24 h. The whole trip sits inside it. *high*
- Fort: daily 10:00–18:00, last entry 17:30 (Câmara Municipal, schedule published to 31 Dec 2026); €1–2. Closed all day on a WSL contest day, with Sítio traffic restricted (organiser notice via Executive Digest). *medium-high*
- The Fort opens about two hours after sunrise, so first-light sessions are shot from the free clifftop beside it.
- From the Fort you look N to NNW at First Peak. In late December the sun stays behind or beside you all day (rises near 120°, sets near 240°, peaks 27° up), so you never shoot into it. *Geometry computed with SunCalc; the 345° view bearing is from the map, not a source.*

### Forecast skill
- NOAA wave-ensemble verification: Hs correlation about 0.95 on day 1, 0.87 within week 1, below 0.70 after day 10; most of the loss falls between days 4 and 10.
- ECMWF ensemble study at +240 h: anomaly correlation about 0.2, and peak events (> 97th percentile) uncorrelated.
- So a big day seen 10+ days out is a hint. The dashboard marks everything past 7 days as low skill.

## Known weaknesses

1. **Quotes are from search summaries.** A page-level read could change the wording, though the numbers that matter were re-derived from data.
2. **Tide rule is weakly sourced.** It could be wrong in sign; its weight is capped so it cannot flip a verdict.
3. **Wind speed tiers are interpolated** between three sourced anchors and the reanalysis days. The sector boundaries are better supported than the speeds.
4. **MFWAM has no peak period.** It is estimated from mean period (× 1.17) and labelled "est." on the page.
5. **ECMWF and MFWAM publish mean direction**, which a local north wind sea drags northward by 10–20°. The relaxed north side of the direction weight absorbs this.
6. **ERA5 is coarse.** The base rates and the prior are lower bounds.
7. **Non-meteorological stops** (municipal recommendations after storm damage, harbour closures, a contest day closing the Fort) are outside the model. Check the links panel.

## Sources

Reanalysis and models: Open-Meteo Marine API (ERA5-Ocean, ECMWF WAM, NOAA GFS-Wave, Météo-France MFWAM) and Open-Meteo archive (ERA5 wind). Variable mapping per model read from the Open-Meteo server source, commit 564ec0c.

- Hope, Rainville et al. (2026), EGUsphere preprint: https://egusphere.copernicus.org/preprints/2026/egusphere-2026-2778/
- Instituto Hidrográfico, "Onda da Nazaré, como se forma": https://www.hidrografico.pt/infoteca/areas-tecnico-cientificas/oceanografia/onda-da-nazare-como-se-forma1/
- Surfline, "Mechanics of Nazaré": https://www.surfline.com/surf-news/mechanics-nazare-portugual-biggest-waves-xl-surf/38658
- Surfer Today: https://www.surfertoday.com/surfing/nazare-canyon-focuses-waves
- NASA Earth Observatory, "Monster Waves of Nazaré": https://science.nasa.gov/earth/earth-observatory/monster-waves-of-nazare-149486
- Surfer (Storm Diane, hindcasts): https://www.surfer.com/news/monster-nazare-swell-100-foot-waves-this-weekend
- Nacionale (Storm Diane outcome): https://www.nacionale.com/en/articles/did-anyone-surf-nazare-storm-diane-nic-von-rupp-tow-in-wave
- WSL, 2026/27 event: https://www.worldsurfleague.com/posts/562043/the-2026-2027-tudor-nazar-big-wave-challenge-is-back
- WSL, green light Feb 2020: https://www.worldsurfleague.com/posts/446097/breaking-news-nazar-goes-green
- WSL, green alert Dec 2021: https://www.worldsurfleague.com/posts/493991/tudor-green-alert-countdown-called-on-for-tudor-nazar-tow-surfing-challenge-presented-by-jogos-santa-casa
- WSL, 18 Feb 2025 report: https://origin.worldsurfleague.com/posts/539463/justine-dupont-clement-roseyro-nic-von-rupp-win-big-at-tudor-nazar-big-wave-challenge
- Red Bull explainer: https://www.redbull.com/gb-en/big-wave-surfing-explainer
- Observador (IH amplification): https://observador.pt/2020/02/11/ondas-como-a-que-atingiu-alex-botelho-tem-energia-suficiente-para-carregar-30-milhoes-de-telemoveis-a-ciencia-explica-o-canhao-da-nazare/
- nazarewaves.com (local forecasts, fog delay): https://nazarewaves.com/ · https://nazarewaves.com/en/news/209
- Surfer, 13 Dec 2025 results: https://www.surfer.com/news/2025-26-tudor-nazare-challenge-resutlts
- portugalsurfspots.com (wind tolerance, period rule): https://portugalsurfspots.com/surf-spots/nazare/praia-do-norte/
- windy.app spot statistics: https://windy.app/forecast2/spot/27657/Praia+do+Norte+-+Nazaré/statistics
- surfinginportugal.com (tide): https://www.surfinginportugal.com/surf-spots/nazare
- Câmara Municipal da Nazaré, Fort hours: https://www.cm-nazare.pt/visitar/todos-os-eventos/evento/forte-de-sao-miguel
- Executive Digest (contest-day closures): https://executivedigest.sapo.pt/ondas-gigantes-estao-hoje-de-regresso-a-nazare-saiba-as-recomendacoes-da-organizacao/
- NOAA wave-ensemble verification: https://repository.library.noaa.gov/view/noaa/66621
- ECMWF ensemble wave extremes study: https://arxiv.org/abs/1304.1354
- Fanti et al. 2023, ERA5 coastal wave bias: https://www.nature.com/articles/s43247-023-00819-0
- TICON-4 tidal constants (CC-BY-NC-4.0): https://www.seanoe.org/data/00980/109129/
- Dates of documented sessions: Guinness World Records, WSL, Surfer, Swellnet, Red Bull, National Geographic. Per-date links are in [`research/dated_sessions.md`](research/dated_sessions.md).
