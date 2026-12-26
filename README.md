# Nazaré · Praia do Norte surf dashboard

**Live: https://mfloreswa.github.io/nazare-surf-dashboard/**

A throwaway tool for one trip (Lisbon 25 Dec 2026 → 8 Jan 2027): it ranks every 3–4 day stay at Nazaré by expected big-wave conditions, gives each day a tier (NO-GO / BIG / XXL), a tow-in likelihood and the hours to be at the Forte de São Miguel Arcanjo, and sends phone alerts through ntfy. A GitHub Actions job is scheduled twice an hour and in practice runs about every four (`.github/workflows/hourly.yml`): it pulls three wave models (ECMWF WAM, NOAA GFS-Wave, Météo-France MFWAM) and wind from Open-Meteo, reads the Nazaré Costeira buoy from the Instituto Hidrográfico's MONICAN viewer (NOAA's GTS relay is the backup), computes the tide offline from published harmonic constants and the light with SunCalc, scores everything with the thresholds in `config.yaml`, deploys the static page in `site/` to GitHub Pages and publishes any due alert to the topic in the `NTFY_TOPIC` repository secret. The page opens in an Overview that takes one decision at a time: whether to book and which stay, with every day of the window as a bar chart, then the hours to be at the Fort on the day you pick, with that day hour by hour. An "All data" switch shows every model, chart and number; labels explain themselves on hover or tap. The page fetches the newest waves and wind itself when opened and every 15 minutes while open; the buoy reading and alerts come from the scheduled job. All times are Lisbon time; heights are in m (ft), wind in km/h (kt). Thresholds and their sources are in `RESEARCH.md`, build choices in `DECISIONS.md`. To send a test alert, run the **hourly** workflow by hand from the Actions tab with "Send a test ntfy notification" ticked. To run the checks locally: `npm ci && npm test && npm run bundle`.

## Source status (20 Dec 2026)

| Source | Status |
|---|---|
| Waves: ECMWF WAM, GFS-Wave, MFWAM (Open-Meteo Marine) | working; reach 14, 15 and 9 days ahead today |
| Wind, visibility (Open-Meteo Forecast, sea cell) | working, 15 days |
| Tide (TICON-4 constants, Nazaré gauge, computed offline) | working, whole trip; within 7 min / 0.13 m of two published tables |
| Sun and golden hour (SunCalc at the Fort) | working |
| Live buoy: Instituto Hidrográfico MONICAN viewer | primary since 25 Dec: `monican.hidrografico.pt/json/boia.graph.php`, the undocumented feed behind the public [buoy page](https://monican.hidrografico.pt/boias.nazare); hourly height, tallest wave, period, direction |
| Live buoy: NOAA NDBC relay | **no data**: no station off Iberia reports wave height there |
| Live buoy: NOAA OSMC relay of GTS reports | backup: Nazaré Costeira (WMO 6200199), wave height only; drops out for days, and buoys more than 40 km away are ignored |
| ERA5 reanalysis (calibration only) | working; ends about 5 days before today |

Not verified from the build sandbox: the live URL itself (the sandbox cannot reach `github.io`; the deploy job reports success and the same files were rendered locally at 390 px and 1360 px), and the Instagram handles and webcam links (taken from search results, not opened).

## Alerts

Install the ntfy app (iOS / Android), tap **+**, and subscribe to the topic stored in the `NTFY_TOPIC` secret on the default server `ntfy.sh`. ntfy topic names accept only letters, digits, `-` and `_`; if the secret holds anything else, alerts go to the same string with those characters removed. Triggers: a BIG or XXL day 24–72 h out (trip dates), conditions on now, a morning brief (first run after 07:00), and a meaningful forecast change: the booking call changing, a new top block while the call is LEAN or BOOK, or a trip day moving inside the reliable range.
