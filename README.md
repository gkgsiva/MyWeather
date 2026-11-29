# MyWeather

A small static web app for Chennai weather watchers. A home page and the ☰ menu in the header bar lead to:

- **Home** (`#home`): the main Wunderground station's reading now (temperature, rain today, rain rate, wind,
  humidity; the first saved station unless another is picked in the strip), Chennai's sunrise, sunset, daylight,
  moonrise, moonset and moon phase (worked out on the phone in `js/astro.js`, no network), **Favourites** (tap ☆
  on any card to pin that screen to the top) and every screen. **Near you** (off until **Use my location** is
  tapped) uses the phone's position: the strip follows the nearest saved station within 50 km, and it lists the
  nearest radar on the radar map, the nearest TN rain gauge (today's total) and gives sun and moon for that
  place. Picking a station by hand turns it off. The Android app asks for location permission the first time
  (`ACCESS_COARSE_LOCATION`/`FINE`, granted to the app's own page only).
- **Morning digest** (`#digest`): one card for the day (IMD warnings for Chennai, today's and tomorrow's
  forecast, the last rain day at the TN-SMART gauges, the monsoon so far, the lakes, sunrise and sunset, and the
  radar nowcast when it is fresh). **Share on WhatsApp** sends it as a picture with the same summary as text.
- **Forecast** (`#forecast`): Chennai's weather now, the chance of rain for each of the next 24 hours, and
  7 days ahead (high/low, rain chance, expected mm, wind). From [Open-Meteo](https://open-meteo.com/)
  (`api.open-meteo.com`, no key), which blends ECMWF, GFS and other models.
- **My places** (`#myplaces`, Now menu, `js/myplaces.js`, `js/placestore.js`): save your own places (search by name or
  pincode, your location, or a map tap; up to 12, in localStorage). Each has the last 30 days of daily rain from
  Open-Meteo and a button that opens Model charts with that place chosen (Model charts also lists them under "My places"
  and can save a map spot).
- **Model charts** (`#models`, Now menu, `js/models.js`): rain, wind and temperature over Tamil Nadu from six global
  models side by side (ECMWF, ECMWF AI, GFS, ICON, UK Met Office, GEM), read from Open-Meteo in one request on a
  0.25° grid (the 295 points within about 40 km of TN), every 3 hours for 6 days, in UTC so 24-hour rain matches
  IMD's 8:30 AM day. Tabs: 24-hour rain (next 24 h or each IMD day), rain in 3 h, wind, temperature, with a time
  slider. Six small maps with district lines (pinch / double-tap zoom, `js/zoom.js`), a Leaflet map of one model
  (tap for every model's figure there), and for a district or map spot: 3-hourly rain, wind and temperature lines
  and a 24-hour rain bar chart with a table and the models' average. Saved in IndexedDB (`misc` →
  `models.grid.v2`) for an hour. Raw model output, not IMD's forecast; shared pictures carry "© name" and the
  Open-Meteo credit line inside the picture.
- **Heat & humidity** (`#heat`): the heat index ("feels like", US weather service formula) and wet-bulb
  temperature now and for the next 48 hours, with heat stress levels hour by hour and the hottest feel of each
  day, from Open-Meteo (the phone's place when Near you is on). The home station's latest reading is shown too.
  **Last 30 days** (`js/heattrend.js`): each day's hottest feels-like and air temperature, average humidity, a
  strip of heat stress levels, and the **hot-day streak** (days in a row at or above a feels-like you pick, 38° by
  default; today counts only once hot and doesn't break the streak before 5 pm), hot days and longest run in the
  month. Model values for past hours, not measurements. Share works on it like the other blocks.
- **Radars** (`#radar`): the current India Meteorological Department (IMD) Doppler radar image.
  - Choose a **city** (36 IMD radar stations) and a **product** (MAX (Z), PPI, rainfall intensity, etc.).
  - The image loads straight from IMD, e.g. `https://mausam.imd.gov.in/Radar/caz_cni.gif` for Chennai,
    and the direct link is shown under it.
  - There is no auto-refresh; press **Refresh** for the latest image.
  - Chennai is selected by default. **Set as default** saves the current city and product on this device.
  - The choice is kept in the URL (`?city=cni&product=caz#radar`), so it can be bookmarked or shared.
  - **Play last 3 hours** swaps in IMD's radar loop (MAX (Z) and Surface Rainfall Intensity only),
    e.g. `https://mausam.imd.gov.in/Radar/animation/Converted/CNI_MAXZ.gif`; kept in the URL as `&anim=1`.
- **Radar map** (`#radarmap`): IMD radars on an OpenStreetMap map, with a **Radar** picker: Chennai (five layers),
  Karaikal, Thiruvananthapuram and Kochi (MAX (Z) loop), Sriharikota (latest MAX (Z) picture only: its loop is
  24 MB with one scan an hour). Each station draws its pictures differently, so each has its own measured plot
  area, grid and title position in `RADARS` (`js/radarmap.js`); Karaikal's title font has its own digit
  templates. `#radarmap?station=kkl` opens a station. For Chennai: **MAX (Z)** and **Rain rate (SRI)**
  come from IMD's 3-hour loops: each frame is blurred a little (IMD's GIFs are dithered) and compared with the
  per-pixel median of all frames, which is the bare base map, so only the rain is drawn, in IMD's colours. A slider
  and ▶ play the loop. The frame times are read off each picture's title with digit templates. **Storm movement**
  comes from matching the rain between frames over the last hour (best overlap of the echoes, then the median of
  the speeds); it is the app's own estimate, shown as text and an arrow to where the rain would be in an hour.
  **PPI Z** (150 and 500 km) and **radial wind (PPI V)** have no loop, so the whole picture is laid on the map
  with an opacity slider. IMD's VVP wind-by-height chart is under the map. The plots sit on a latitude/longitude
  grid (or kilometres around the radar) measured on each image, re-spaced for Mercator. GIFs are decoded
  by `js/gif.js`. Needs the Android app for the CORS header.
  **Rain nowcast**: from the storm movement, the app looks upstream of a place to say when the rain will reach it
  ("Rain likely in about 40 min, for about 25 min"), up to 2 hours ahead. The place is Chennai, the phone's
  position (Near you) or a spot tapped on the map. Home's **Rain coming?** card runs the same check on demand;
  its **📍 Spot** button picks the place on a map (tap anywhere) or by searching a place name or pincode, and
  the app remembers it.
  **Tamil Nadu (all 5 radars)** (`js/mosaic.js`) puts Chennai, Karaikal, Thiruvananthapuram, Kochi and Sriharikota
  on one map. The radars use different colour scales, so each echo's colour is read back to dBZ on that radar's own
  colour bar (sampled Nov 2026); where radars overlap the stronger reading wins, and echoes under 20 dBZ are left
  out. Frames step every 10 minutes over 3 hours; each radar gives its latest scan from the 30 minutes before,
  moved on along its storm track to the step's time, and the scans used are listed under the slider. Storm motion
  is each radar's own; the nowcast uses the nearest radar's.
- **Rain map** (`#rainmap`, `js/rainmap.js`): rain over the last 1, 3, 6, 12 or 24 hours from TN-SMART's hourly
  gauges (suspect ones left out; a gauge needs 90% of the hours), filled in on a 2 km grid by inverse-distance
  weighting from the gauges within 20 km, kept inside TN's district outlines. District figures are the mean of
  their gauges and the wettest gauge. (A radar-based version read only about 7% of the gauges' rain, so it was
  dropped.)
- **Cyclone track** on the Radar map (`js/cyclonetrack.js`): IMD's map server layer `imd:Cyclone_Track_V` (filled only
  while a system is active), coloured by stage. IMD doesn't publish the forecast cone as data.
- **Waterlogging risk** (Flood spots, `js/waterlog.js`): each GCC zone low/medium/high from its TN-SMART zone gauges
  (24 h, 3 h), radar rain due within the hour (only if the radar was just read), known flood spots and lakes
  upstream over 90% full.
- **Rain records** (`#records`): wettest days, spells (2.5 mm+ days in a row), months and hours for each district,
  from TN-SMART's daily district means (from 11 Oct 2025, kept on the phone); days and spells open Rain spell
  (`#spell?area=…&from=…&to=…`).
- **Data saver** (`js/datasaver.js`, Auto / Saver / Full on the radar screens): reads each radar's latest picture
  (about 0.8 MB) and lifts the rain out with the bare map saved from the last full loop; storm motion from that loop
  if under 2 hours old. Auto saves on mobile data or with the phone's data saver.
- **Rain nowcast** (`#nowcast`): will rain reach a place in the next 2 hours, from the Tamil Nadu mosaic. Pick a
  district, search a place name or pincode, use the phone's location or tap the map. Below, every TN district
  (at its centre) sorted by when rain arrives. **Use this place on Home** sends the place to Home's card.
  **Clouds (INSAT)** lays IMD's INSAT-3DS infrared picture (Asia sector, Mercator; grid measured Nov 2026) under
  the radar echoes, see-through where the sky is clear.
- **TN rain gauges** (`#gauges`): the Tamil Nadu government's ~1,500 automatic rain gauges (TN-SMART, with RIMES),
  hour by hour, from the JSON the public
  [hourly page](https://beta-tnsmart.rimes.int/index.php/RTDAS/Hourly_data_TNDRRA_c/public) reads
  (`https://beta-tnsmart.rimes.int/Rainfall_Python_IDW/Hourly_json/hourly_rainfall_<day>.json`, one file per rain
  day of 8:30 AM to 8:30 AM, named by the day it ends; CORS is open). Filters for district, amount of rain and a
  name search apply to three tabs: a **map** (dots for many gauges, numbered pins for up to 60 or when zoomed in; tap one for its
  hourly chart), a sortable **table** (total, last hour, wettest hour) and **charts** (average rain per hour,
  gauges per IMD rain band, gauges with rain each hour, the 10 wettest gauges and districts by average rain).
  Any past day can be picked. Under a gauge's hourly chart, **7 days** / **30 days** show its rain each day with
  its district's average and IMD's weekly district normal (`rainfallinformation.php?msg=W`; 30 days is that ×30/7).
  Past days are downloaded once (~0.7 MB each) and kept in IndexedDB (`js/gaugedays.js`, shared with Rain spell).
  `#gauges?gauge=<district>|<gauge>` opens one gauge.
- **Rainfall cards** (`#distrank`, `js/distrank.js`): ranking cards for the rain day ending 8:30 AM (the running day
  shows rain so far), shared as a picture: Tamil Nadu or KTCC top 20/30/50/100 places (source GCC for "Z nn" gauges,
  else TNDRRA; highest rainfall; districts with most places), or the districts you pick (KTCC to start; up to 8), one
  coloured panel each with rank, gauge, bar and mm. Period: the rain day, or the last 1/3/6/12/24 hours up to the
  latest hour any gauge reported (reaching into the day before when needed). One or two columns.
  The **Wunderground stations** card (`js/pwsrain.js`) ranks the saved personal weather stations over the same
  periods from their 5-minute readings (`observations/all/1day` for today, `history/all` for earlier days; the rain
  in a window is the sum of the rises in `precipTotal`, which counts from local midnight). A rain day takes two
  requests per station, spaced for the 30-a-minute limit; finished rain days are kept on the phone. From the same TN-SMART hourly file, so TNDRRA's manual taluk and IMD gauges aren't included.
- **Station health** (`#health`): Wunderground stations and TN-SMART gauges that are offline or sending readings
  that don't add up (impossible values, day totals that don't match their hours, stuck readings, or far from every
  neighbour). Suspect readings are greyed or marked **?** on the maps and left out of averages and rankings; a
  switch here (and on the gauges screen) turns that off.
- **Rain spell** (`#spell`): the latest run of rain days (at least 2.5 mm on average over the area in the last two
  weeks, plus a lighter day either side) for a district (Chennai by default) or all Tamil Nadu, or any dates up
  to 31 days: average total, rain each day, the 10 wettest gauges, a map of every gauge's total, the radar (IMD's
  3-hour loop while the spell is going; IMD keeps nothing older) and the flood spots with the most rain at the
  nearest gauge. **Share** draws it all as one picture.
- **Satellite** (`#satellite`): IMD's INSAT pictures (Asia sector, full disc) and loops, from
  `https://mausam.imd.gov.in/Satellite/`.
- **Lightning** (`#lightning`): how close the lightning of the last 30 minutes is to Chennai, from IMD's
  satellite lightning map (`https://mausam.imd.gov.in/lightning/Converted/BT.gif`, IITM's lightning network on an
  INSAT cloud-top picture, redrawn every few minutes). The app reads the marker colours off the map's last frame
  (red: last 10 min, green: 10–20 min, purple: 20–30 min) and shows the nearest lightning's distance and
  direction, the spots within 50, 100 and 200 km, and a close-up around Chennai with those rings. **All India**
  shows IMD's animation. Distances are good to about 10 km (one map pixel is about 7 km). The map's position on
  the picture was fitted to its coastline (`MAP` in `js/lightning.js`); if IMD changes the picture's size the app
  says so and shows only the map. Needs the Android app for the CORS header.
- **Warnings** (`#warnings`): IMD's district-wise nowcast (next 3 hours) and 5-day warnings for Tamil Nadu and
  Puducherry, as a map and a district list (Chennai first). Both come from IMD's GeoServer at
  `reactjs.imd.gov.in`; the list needs the Android app, which adds the missing CORS header.
- **IMD daily report** (`#imdreport`, `js/imdreport.js`): RMC Chennai's
  [Daily Weather Report](https://mausam.imd.gov.in/chennai/mcdata/daily_weather_report.pdf) for Tamil Nadu,
  Puducherry and Karaikal as charts and tables: the day's highlights (highest rain, hottest and coolest places),
  Nungambakkam and Meenambakkam with departures and the local forecast, max and min at every IMD station coloured
  by departure, the wettest places, station and district rain this season against normal, the full district and
  station tables, the 7-day forecast, the weather systems, the temperature change tables, any station **over the
  days**, and the report's maps (opened on tap, shared with IMD's credit). The PDF is about 6 MB, so the phone
  doesn't read it: the **IMD daily report** workflow (`.github/workflows/imd-daily-report.yml`) runs at 14:15, 16:15
  and 19:00 IST, reads it with `scripts/imd_daily_report.py` (pdfplumber reads the tables cell by cell, found by
  their headings) and puts `latest.json`, a file per date, `history.json` and the map pictures on the `data` branch
  under `daily-report/`. The app reads them from `raw.githubusercontent.com`. The `data` branch is rewritten as one
  commit each run, so the repository doesn't grow; the history is in `history.json`. A run with the same PDF does
  nothing. If the PDF can't be downloaded or read, the 14:15 and 16:15 runs only leave a note and the next run tries
  again; the 19:00 run (or one started by hand) fails, so GitHub emails you, and it warns when the newest report isn't
  today's. A failure overwrites nothing, so the app keeps the last report; the screen says **Not updated today yet**
  when the newest report is older than today (India time); run it by hand from **Actions → IMD daily report → Run workflow**. Locally:
  `pip install pdfplumber`, then `python3 scripts/imd_daily_report.py report.pdf out/` (needs `pdfimages` from
  poppler-utils).
- **Wind & storms** (`#wind`): moving wind particles over the Bay of Bengal (5–21°N, 78–94°E), coloured by IMD's
  depression and cyclone categories, with a slider through the next 2 days in 3-hour steps, the wind at Chennai,
  the strongest wind and the lowest pressure on the map (marked L below 1004 hPa). From Open-Meteo's forecast on a
  1° grid in one request (`temporal_resolution=hourly_3`); the last forecast is kept on the phone. **Windy map**
  shows Windy's embeddable map (`embed.windy.com`) under the menu for more layers.
- **Cyclones** (`#cyclone`): IMD's current cyclone bulletins (Tropical Weather Outlook, National and Hourly
  bulletins, as PDFs) and the track, wind and storm-surge maps, read from IMD's
  [Cyclone Information](https://mausam.imd.gov.in/responsive/cycloneinformation.php) page. The app adds the
  missing CORS header.
- **Cyclone watch** (`#cyclonewatch`, `js/cyclonewatch.js`): the current depression or cyclone on one dark,
  infographic-style screen. The headline and IMD's own landfall sentence, a Leaflet track map (observed track,
  IMD's forecast track coloured by stage, IMD's landfall zone drawn along the shore between the places the bulletin
  names, model tracks, earlier IMD forecasts and past storms), then numbered panels: at a glance, IMD's forecast
  table with the landfall row, Tamil Nadu & Chennai warnings, model guidance, steering flow & ridge, MJO, how IMD's
  forecast changed, past storms near the landfall zone, and IMD's track-and-cone picture. When nothing is active it
  says so and keeps the MJO and the past storms near Chennai. Data:
  - IMD's newest **National Bulletin** (a 3–4 MB PDF) is read every hour by `.github/workflows/imd-cyclone.yml`
    (`scripts/imd_cyclone.py`, pdftotext) into `cyclone/latest.json` and `history.json` on the `data` branch:
    number, issue time, name, stage, alert, position and distances, movement, the landfall sentence (coast,
    "between A and B", when, stage, wind), the forecast table and the warnings by region (rain, wind, sea, surge).
    IMD's track picture is saved as `cyclone/track.jpg` (1100 px). The daily report workflow keeps `cyclone/` when
    it rewrites the branch (both use the `data-branch` concurrency group).
  - The **MJO** index (`cyclone/mjo.json`, last 60 days of the Bureau of Meteorology's RMM index, read twice a day
    by the same workflow).
  - **Model tracks** (`js/cyclonemodels.js`): ECMWF, GFS, ECMWF AIFS, UK Met Office and ICON sea-level pressure
    from Open-Meteo on a 1° grid, every 6 h, followed from IMD's position (lowest pressure within 300 km, fitted
    between grid points, stops when the low fades below 1 hPa). Where each meets the coast uses `js/coast.js`
    (the east and west coasts and Sri Lanka as lines through the places IMD names). Kept 3 h per bulletin.
  - **Storms around the world**: `scripts/world_cyclones.py` (same workflow, every hour) writes
    `cyclone/world.json` with every active storm: NHC's `CurrentStorms.json` plus each forecast advisory (position,
    winds, pressure, forecast points, watches and warnings, the cone picture), JTWC's warnings (position, forecast,
    remarks) and GDACS alerts (colour and countries). It is rewritten only when the storms change. The screen shows a
    world map and a picker (`#cw-pick`, the choice kept in `myweather.cyclonewatch.pick`; IMD's storm first, and
    JTWC's copy of it is folded into IMD's view as a cyan line and a row in the models table). For another storm the
    same panels show its agency's track, table, warnings and outlook; model tracks use Open-Meteo's elevation as the
    land mask, steering looks for the ridge on the poleward side in either hemisphere, and the MJO note names the
    phases that favour that sea. Shared pictures credit the agency (`data-share-credit`).
  - **Steering**: GFS 850–200 hPa mean wind at IMD's forecast positions every 24 h, and the 500 hPa ridge latitude
    (easterly to westerly turn) along the storm's longitude.
  - **Past storms**: a fixed list of where 17 storms since 2010 crossed the coast (`PAST` in `js/cyclonewatch.js`).
  The Radar map's cyclone track now uses the map server's `/ows` path, which is the one the Android app adds the
  CORS header to.
- **Monsoon** (`#monsoon`): rain against normal for Chennai, Tamil Nadu, the Tamil Nadu–Puducherry
  subdivision, the districts around Chennai and every Tamil Nadu district, for the season so far (from
  1 October, IMD's cumulative figure), this month, the last week or yesterday. Read from IMD's
  [rainfall information](https://mausam.imd.gov.in/responsive/rainfallinformation.php) pages (district, state
  and subdivision, `?msg=C|M|W|D`), whose map data carries actual, normal and departure for each area. The app
  adds the missing CORS header.
- **Year on year** (`#yoy`): this northeast monsoon (from 1 October) against every season since 2000 to the same
  day, for Chennai, every Tamil Nadu district and the state: running totals, each season's bar and a table of all
  districts. From the ERA5 reanalysis via Open-Meteo's archive (one source for every year), with IMD's measured
  figure alongside. Past seasons are kept on the phone.
- **Rain history** (`#rain`): every saved station's rain for the last 7 days side by side, and per station
  (`#rain?id=ICHENN47&month=2026-11`) a daily chart for a month and a monthly chart for the last 12 months.
  The data is Wunderground's (`api.weather.com` `dailysummary/7day` and `history/daily`, with the same key as
  the dashboard). History comes one day per request, so each finished day is kept on the phone and only
  today is fetched again; requests are spaced about 2 seconds apart to stay inside the key's limits.
- **Rain season** (`#season`): every saved station's total rain since 1 October (the northeast monsoon season;
  from January to September, the last season), wettest first, with rainy days (2.5 mm or more) and the wettest
  day. Uses the daily totals Rain history keeps on the phone; opening it asks only for the last 7 days, and
  **Load the whole season** fetches the missing days one request at a time (about 2 seconds apart).
- **Compare stations** (`#compare?ids=ICHENN47,ICHENNAI1&day=2026-11-05` or `&month=2026-10`): two or three
  stations' rain as running totals through a day (every reading of the day, `history/all` or
  `observations/all/1day`, one request per station) or a month (the daily totals Rain history keeps on the
  phone, fetching only missing days).
- **Station map** (`#map`): every saved station on an OpenStreetMap map, marked and coloured by rain today
  (IMD's daily bands), rain rate or temperature; tap one for its readings and links. Positions come with the
  readings and are kept on the phone. [Leaflet](https://leafletjs.com/) 1.9.4 is bundled in `js/vendor/leaflet`
  (BSD-2 licence). The Android app fetches the tiles with its own User-Agent, as OpenStreetMap's tile policy asks.
- **Flood spots** (`#floods`): Chennai's known waterlogging spots (low-lying areas and road subways that
  flooded in 2015, 2021 and 2023, listed with rough positions in `js/flood-spots.js`) on the map with today's rain
  at the stations. Each spot takes the rain at the nearest station within 6 km: **Watch** from 30 mm a day or
  15 mm/h, **Likely flooded** from 64.5 mm a day or 30 mm/h. Your own spots can be added (kept on the phone). The
  Chennai radar links here.
- **Lakes** (`#lakes`): storage in Chennai's reservoirs, read from Chennai Metro Water's
  [lake-level page](https://cmwssb.tn.gov.in/lakelevel) (percent full when the table has capacity and
  storage columns). **Open Metro Water page** shows the page itself under the menu. **Storage over time** charts
  the five lakes (or one) over 30 or 90 days against the same days last year, from TN-SMART's daily reservoir
  report (`https://beta-tnsmart.rimes.int/DATA/Rainfall/daily_reservoir/reservoir_<DD-MM-YYYY>.pdf`, ~30 KB,
  CORS open), read by a small PDF text reader in `js/laketrend.js`; days read are kept in localStorage.
- **Air quality** (`#air`): Chennai's AQI on India's National AQI scale (CPCB bands and breakpoints), now and
  every 3 hours for the next few days, with each pollutant's sub-index. Worked out from the Copernicus (CAMS)
  pollution forecast via Open-Meteo (`air-quality-api.open-meteo.com`): 24-hour means for PM2.5, PM10, NO₂ and
  SO₂, 8-hour means for CO and ozone. CAMS is a ~40 km model, so it is one figure for the city; **CPCB readings
  by area** opens CPCB's own [AQI page](https://airquality.cpcb.gov.in/AQI_India/) under the menu for the
  measured values at each Chennai station (CPCB has no public feed for apps).
- **Sea & tides** (`#sea`): high and low tide times and heights, the sea level curve, waves, swell and sea
  temperature off Marina Beach for 3 days, from Open-Meteo's marine forecast (`marine-api.open-meteo.com`). Tide
  times are the turning points of the forecast sea level (which includes the tide), so they are a guide
  (about ±30 minutes), not for navigation.
- **Wunderground** (`#wunderground`): a dashboard of current temperature, rain and wind for all saved
  stations, from `api.weather.com`. Picking a station shows its Wunderground page under the menu
  (`#wunderground?id=ICHENN47`). Stations are added and removed under **Manage stations** (saved on the phone).
  The default list is in [`js/pws-stations.js`](js/pws-stations.js).
  The readings need a Wunderground API key: set the `WEATHER_API_KEY` repository secret to build it into the
  APK, or enter one under **Manage stations**. Never commit the key.
- **Kea Blog** (`#blog`): the latest posts from [kwschennai.com/blog](https://kwschennai.com/blog/)
  (read from the site's WordPress feed); a post opens under the menu.
- **Info** (`#info`): the installed version (the APK workflow writes it into `js/version.js`), where each
  screen's data comes from, and the version history below, newest first (kept in `HISTORY` in `js/info.js`).

**Share:** Radars, Satellite and Lightning have a **Share** button that sends the picture on screen, with a
one-line caption, to WhatsApp or any other app through Android's share sheet (the Lightning close-up is shared
with its distance rings). The page hands the picture to the app over a message channel that only the app's own
page can use; the app saves it in its cache and shares it through a `FileProvider`. In a browser it uses the Web
Share API, or downloads the picture.

Every map, table, chart and list (Station map, TN rain gauges, Radar map, Flood spots, Wind, Rain history,
Rain season, Compare, Forecast, Monsoon, Warnings, Lakes, Air quality, Sea & tides, Wunderground) also has a
small **Share** button. It turns that block, as it is on screen, into a PNG with a MyWeather band naming it
(with the chosen layer, district or day) and the time, and shares it the same way. Maps keep their place, zoom
and markers; tables are shared whole. `js/snap.js` does this with
[html-to-image](https://github.com/bubkoo/html-to-image) (MIT, bundled in `js/vendor/html-to-image`); a block
gets the button by having `data-share="Title"` in `index.html`.

**Pull to refresh:** at the top of any screen, pull down and let go to reload it (the screen's own **Refresh**,
or the page shown under the menu). It works on Wunderground and blog pages too: the app adds a few lines to
those pages that pass the gesture to MyWeather. The station map is left out, since dragging it moves the map.

**Offline:** the last radar image for each city and product, the lightning map, the station readings and positions, the cyclone
list, the lake table, and the last forecast, monsoon figures, air quality and sea forecast are kept on the phone and shown, with the time they were saved, when the network drops.

**Dark mode:** the theme follows the phone; the **Theme** button at the bottom of the menu (☰), or **Settings**, switches between Auto, Dark and Light.

**Settings** (menu → Stations & tools): home district, units (°C/°F; km/h, knots, mph, m/s), default radar, data saver, theme, which screens the menu shows ("Choose screens…" at the bottom of the menu), and backup and restore of your favourites, stations and places as a small JSON file (the API key is left out).

The app is meant for the Android app on a phone. Wunderground pages can only be shown in a frame there:
the app drops Wunderground's no-framing headers and blocks requests to common ad servers.

## Data source check

`.github/workflows/data-sources.yml` runs `scripts/check-sources.mjs` every morning at 07:00 IST. It fetches each
source the app reads (IMD radar, satellite, lightning, rainfall and cyclone pages and map server; TN-SMART gauges
and district files; Chennai Metro Water lake levels; Wunderground; Open-Meteo; the Kea blog) and checks the answer
looks as the app expects. (Chennai Metro Water's page often refuses servers outside India, so it is only reported; TN-SMART's reservoir report is
checked for the lakes instead.) If any fail, it opens an issue **Data source check failed** (or adds the day's report to
it), and closes the issue once everything answers again. Run it any time from **Actions → Data sources → Run
workflow**, or locally with `node scripts/check-sources.mjs`. The Wunderground check uses the `WEATHER_API_KEY`
secret and is skipped without it.

## Version history

The same list is on the app's **Info** screen (`js/info.js`); keep the two in step.

### v1.31 (29 Nov 2026)
- **TN temperature** (`#tntemp`, `js/tntemp.js`): hourly temperature at 54 places across Tamil Nadu (every district headquarters plus hill stations and towns, `js/tnplaces.json`) with a map on OpenStreetMap, a sortable table, charts (highest/average/lowest each hour, today against yesterday, places by temperature, hottest, coolest, districts), a Compare tab and past days per place. Filters: district, source (stations, model, headquarters), what to show (now, high, low, average, feels like), day and search. Share on every map, table and chart.
- **Temperature cards** (`#tempcards`, `js/tempcards.js`): hottest and coolest places, a panel for each district you pick, and a month-so-far card (against last month), as pictures to share.
- Data: TN-SMART publishes no temperature, so the values are Open-Meteo model readings (marked as modelled), kept hourly on the `data` branch (`temperature/` via `scripts/tn_temperature.py` and the "TN temperature" workflow; the first run fills 31 days), with Weather Union's real stations mixed in (purple). If the stored file is old the phone asks Open-Meteo itself. Shared code is in `js/tempdata.js`.

### v1.30 (29 Nov 2026)
- **Model rain scores** (`#modelscore`, Now menu, `js/modelscore.js`, `js/scorecalc.js`): scores the six Model charts models against the TN-SMART gauges. `scripts/model_score.py` (workflow `model-score.yml`, daily 09:05 IST) saves each day's forecast of the next three rain days at Chennai and 26 spots across Tamil Nadu (`modelscore/snap/` on the `data` branch), and once a rain day has ended writes the gauge means (within 15 km of Chennai, 25 km elsewhere) beside the forecasts in `modelscore/scores.json` (75 days kept). The app scores it: per point and day 100% less |forecast − rain| against max(forecast, rain) + 2.5 mm, plus mean miss in mm and "rain (≥ 2.5 mm) or dry" hit rate; Chennai or Tamil Nadu, forecast 1/2/3 days ahead or all, all days or only days it rained. "Collecting data" until 3 rain days are scored (early look), a full ranking at 7. The other data workflows now keep every folder of the `data` branch, not a fixed list.

### v1.29 (29 Nov 2026)
- **Web version refreshes its own data** (`feeds.js`, `server.js`, `js/webproxy.js`): GitHub runs the scheduled data workflows only every 6-8 hours, so on the Heroku site Weather Union and the TN-SMART rain gauges went stale. The server now reads both itself every `REFRESH_MINUTES` (default 120 = 2 hours) and serves them at `/data/weatherunion/` and `/data/tnsmart/`. If the server has no `WEATHER_UNION_KEY`, hasn't read yet or its reading is over 3 hours old, the data branch's copy is served; if the server has no TN-SMART file the page asks TN-SMART itself. The Android app is unchanged.

### v1.28 (29 Nov 2026)
- **Rain alerts on the web version** (`push.js`, `js/pushalerts.js`, `sw.js`, Settings → Rain alerts): Web Push notifications when rain is on or within 90 minutes at a place saved in My places. `push.js` (no dependencies; VAPID and RFC 8291 encryption with `node:crypto`) stores each phone's push address and a copy of its places, and every 10 minutes asks Open-Meteo for the next 90 minutes of 15-minute rain (0.2 mm or more counts), then notifies once per place until it has been dry again (or 3 hours). Quiet from 10 pm to 6 am IST by default. Needs the Heroku config vars `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (make them with `node scripts/vapid.mjs`); without them the Settings card says so and nothing is sent. `REDIS_URL` (Heroku Key-Value Store) is optional and keeps the phones across restarts. Tests: `node scripts/test-push.mjs`.

### v1.27 (29 Nov 2026)
- **Web version as a proper home-screen app** (`js/webapp.js`, `sw.js`, `server.js`): install hint (Android Chrome's `beforeinstallprompt` Install button; on iPhone a Share → Add to Home Screen note; both put off for 30 days with "Not now", hidden once installed; Info has an **Add to home screen** button), manifest `id`, maskable icons and shortcuts, and `apple-mobile-web-app-status-bar-style`.
- **Offline**: the service worker now precaches every file of the app (the server fills `__FILES__` in `sw.js`), cache-first, one cache per deploy. Data requests (`/p/...`) are network first; the last good answer (≤120 kept, ≤4 MB each, cache `myweather-data`) is used when offline, on a 5xx, or after 6 s, and the page shows an "offline / data saved at …" strip.
- **Update notice**: the new worker waits (no `skipWaiting`); a strip offers **Reload**, which switches and reloads. The worker is re-checked when the app returns to the foreground and hourly.

### v1.26 (29 Nov 2026)
- **Clearer Weather Union list** (`js/wulist.js`): "Rain gauge" / "Not reporting" instead of a blank temperature, each row's age ("3 h ago"), and a note when the file is over 3 hours old (GitHub runs the scheduled workflow late). `scripts/weather_union.py` now stores `at` on every reading, kept for the carried-over Tamil Nadu ones.

### v1.25 (29 Nov 2026)
- **Weather Union stations list** (`#wulist`, Radar & sky menu, `js/wulist.js`): one plain list of every Weather Union station and rain gauge from `latest.json`, with Chennai / Whole Tamil Nadu, a kind filter (all, weather stations, rain gauges, raining now), a name search and Share.

### v1.24 (29 Nov 2026)
- **Map tiles on the web version**: the page sets `Referrer-Policy: no-referrer`, so tile.openstreetmap.org got no Referer and answered "403 Access blocked" (its tile usage policy). Every OSM `L.tileLayer` now sets `referrerPolicy: "origin"` (per-tile, overrides the page policy); everything else stays `no-referrer`.

### v1.23 (26 Nov 2026)
- **Web version for Heroku** (`server.js`, `Procfile`, `js/webproxy.js`, `sw.js`, `manifest.webmanifest`): a dependency-free Node server hosts the app and proxies what a browser can't read (see *Web version (Heroku)* below). Works as an iPhone/Android home-screen app (manifest, icons, service worker). The Android app is unchanged.

### v1.22 (24 Nov 2026)
- **Full-size shared pictures** (`js/share.js`, `MainActivity.shareImage`): the picture (lossless PNG, up to 3x) is sent as a plain file (`application/octet-stream`) so WhatsApp and similar apps no longer shrink it as a photo (about 1600 px on the longest side). Settings → Shared pictures → *Send pictures at full size* (on by default) turns it off; then very tall tables are also split into parts by shape (`js/snap.js`).

### v1.21 (24 Nov 2026)
- **Sharper shared pictures** (`js/snap.js`): pictures are drawn at up to 3x the screen's detail (was 2x) and, when a long table would be too tall for the phone's canvas at 2x, it is split into parts ("part 1 of 3"), each sharp, instead of being shrunk blurry.

### v1.20 (23 Nov 2026)
- **Neighbourhood weather** (`#weatherunion`, Radar & sky menu, `js/weatherunion.js`): temperature, humidity, wind and rain
  for Weather Union's localities in Chennai (28: 12 weather stations, 16 rain gauges) and other Tamil Nadu cities (Coimbatore, Salem), with hottest/coolest/rain
  tiles, sorting, a 24-hour temperature chart, Share and an offline copy. The key is the repository secret
  `WEATHER_UNION_KEY`, used only by `.github/workflows/weather-union.yml` (every 30 min, `scripts/weather_union.py`),
  which writes `weatherunion/latest.json` and `history.json` (48 readings per locality, plus daily rain for 62 days) to the `data` branch.
  The **Station map** (`js/stationmap.js`) draws the areas as purple-edged square pins, and Home has a purple strip (`js/wustrip.js`).
  **Compare stations** (`js/compare.js`) can add one Weather Union area (`#compare?...&wu=Adyar`) as a purple dashed line and a table row.
  The locality list (ids, names, positions) is read from weatherunion.com's page each run and kept in `localities.json`; API: `/gw/weather/external/v0/get_locality_weather_data`, header `X-Zomato-API-Key`; Chennai hourly, other TN cities every third hour (about 880 of the 1000 daily calls).
  Wunderground → Manage stations can **find stations near a place** (`js/pwsfind.js`: `js/places.js` geocoding, then api.weather.com `v3/location/near?product=pws`) and **rename** saved stations. `js/scope.js` holds the Chennai / Whole Tamil Nadu choice used by the Station map, Neighbourhood weather and Compare (Chennai = within ~65 km of the city).

### v1.19 (23 Nov 2026)
- **Heat trend** (Heat & humidity → Last 30 days): hottest feels-like and air temperature and average humidity of
  each of the last 30 days for Chennai (or the place chosen), a strip of heat stress levels, and a **hot-day
  streak** (days in a row at or above a feels-like you choose), hot days in the month and the longest run.
- **Rain notice for My places on Home.** *Check radar* now also runs the rain nowcast (`js/nowcast.js`) for every saved
  place (`runPlacesNowcast` in `js/radarmap.js`; each nearby radar's loop is downloaded once and shared with the
  Home spot's check for 3 minutes). Places with rain now or due within 2 hours are listed under the card
  (`#home-places-rain`, linking to My places) for 20 minutes. In-app only; no push notifications.
- **My places works offline.** With no connection the weather, forecast, rain history and nearest-gauge reading come
  from the copy saved on the phone (IndexedDB), each with a "No connection. Showing … saved at …" note. A gauge
  reading is kept if the running day fails to load, rather than replaced by older days.
- **Cyclone dot in the menu** (`js/cyclonebadge.js`): a red dot on the Cyclone watch item and the menu button while a
  storm is active near India. It reads `cyclone/latest.json` and `world.json` from the data branch (at start and when the
  menu opens, at most every 30 minutes) and uses the screen's rules: IMD's bulletin under 24 h old and not "weakened /
  dissipated", or a world storm inside 0–30°N, 40–100°E with an advisory under 24 h old.
- **Compare two rain gauges.** TN rain gauges has a **Compare** tab: pick two gauges (typing a name, or "Use gauge from
  map") and chart their daily rain for 7 or 30 rain days together, with totals, rainy days and wettest day side by
  side (`js/gaugecompare.js`, days from `js/gaugedays.js`). Shareable.
- **Month card** (`#monthcard`, Rain menu, `js/monthcard.js`): this month's rain vs normal. IMD's monthly rainfall
  figures (`figuresFor("M")` in `js/monsoon.js`: Chennai, KTCC districts, Tamil Nadu, the TN–Puducherry subdivision)
  and TN-SMART's Chennai district mean from the 1st (running total, wettest days; shares Rain records' saved days)
  set against IMD's Chennai normal. Shared through `data-share`, so it follows Settings → Shared pictures.

### v1.18 (22 Nov 2026)
- **Cyclone watch drops finished storms.** The IMD storm is active only when its newest bulletin is under 24 h old
  and doesn't say it weakened into a low pressure area / dissipated; IMD's track layer (which keeps a finished storm
  for days) now bridges a gap in bulletins for at most 48 h. `scripts/world_cyclones.py` leaves out NHC/JTWC/GDACS
  storms with no advisory for 24 h, a JTWC "final warning"/dissipated text, or winds under 20 kt, logging why; the app
  also ignores a world storm older than 24 h. GDACS falls back to its other feeds when the first returns nothing.
- **My places** now shows weather for the chosen place (`js/placeweather.js`): the current conditions, a
  temperature chart (highest and lowest, 7 days back and 7 ahead), a 7-day forecast and a last-7-days list, all from
  one Open-Meteo call (cached 15 minutes in IndexedDB, shown with its age when offline). The **nearest TN-SMART rain
  gauge** within 15 km (by great-circle distance over gauges that reported on any of the last 7 rain days; 2 days with
  the data saver on) is named with its distance, the rain since 8:30 AM and a 7-rain-day chart; past rain days come
  from the saved days in `js/gaugedays.js`. Wunderground stations have no positions in the app, so they are not used.

### v1.17 (17 Nov 2026)
- **My places** (`#myplaces`): see the screen list above. Model charts' place list gained a "My places" group and a
  "Save this spot" button.
- **Model agreement** on Model charts: one line for the chosen place saying how closely the six models agree on the
  rain for the next 3 rain days. Per day: 100% when even the wettest model is under 2.5 mm, otherwise 100% less the
  gap between wettest and driest model measured against the wettest total + 2.5 mm; at least 3 models needed. High
  from 75%, Moderate from 50%. New `js/agree.js`.
- **Model charts offline**: no signal skips the fetch and shows the last saved run, with a yellow line giving when
  it was read and its age (also when an update fails); shared pictures are tagged "saved run".
- **Radar timeline slider** (`#radar`): "Play last 3 hours" decodes IMD's loop with `js/gif.js` and shows it on a
  canvas with a slider and play/pause. IMD gives the time of the newest frame only, so older frames are labelled
  "about" N min ago (spaced evenly over 3 hours). Share sends the frame on screen as a picture (IMD watermark rules).
- **Cyclone track history**: Cyclone watch has a "Forecast vs what happened" panel. The hourly cyclone workflow
  now also runs `scripts/cyclone_archive.py`, which keeps every forecast IMD, NHC and JTWC issued for a storm and
  the storm's recorded positions in `cyclone/archive.json` on the `data` branch (kept after the storm ends).
  `js/cyclonecheck.js` compares each forecast point with the position at that time (error in km, average by how
  far ahead), `js/cyclonetrackhistory.js` and `js/cyclonetrackmap.js` draw the panel. Shared pictures carry the
  agency's Courtesy line.

### v1.16 (17 Nov 2026)
- **Model charts** (`#models`): see the screen list above. New `js/zoom.js` (pinch, double-tap and +/− zoom for
  non-map blocks); `js/rainmap.js` now exports its district raster and colour bands.

### v1.15 (16 Nov 2026)
- **Cyclone watch** (`#cyclonewatch`, Radar & sky menu): see the screen list above. New hourly workflow
  `IMD cyclone bulletin` writes `cyclone/` on the `data` branch, including `world.json` with every active storm
  worldwide (NHC, JTWC, GDACS) and a storm picker on the screen.
- **Offline-first Home** (`js/home.js`): the saved radar picture (`js/offline.js`, the default radar from Radar's
  "Set as default") shows at once, then is refreshed if over 10 minutes old, online and the data saver isn't "On".
  The station strip says "Reading at … · updating…" instead of a blank "Loading…", the nearest-gauge row is kept
  in `myweather.home.gauge`, and a **No connection** line (`#home-net`) appears offline; the `online` event
  refreshes the strip, radar and gauge row.
- **Daily summary** (`#digest`, was Morning digest): a **Summary** select, "Morning outlook" (last rain day) or
  "Today so far" (the running rain day since 8:30 AM plus IMD's Chennai top/bottom temperature from the daily
  report JSON; from noon it is the default). The saved choice is `myweather.digest.when`.

### v1.14 (15 Nov 2026)
- **Season card** (`#seasoncard`, Rain menu, `js/seasoncard.js`): Chennai NE monsoon so far vs normal from the IMD
  daily report JSON (Nungambakkam, Meenambakkam, Chennai/KTCC districts, Tamil Nadu) and TN-SMART's Chennai district
  mean (running total, wettest days; shares Rain records' saved days). Shared through `data-share`, so it follows
  Settings → Shared pictures.
- **Update notice** (`js/update.js`): release builds ask GitHub's releases API for the latest release at most every
  12 h and show a strip with its APK; "Later" hides it until the next version. Info has **Check for updates**.
- **Problem log** (`#errors`, not in the menu; Info → Problem log, or tap the version line 5 times; `js/errlog.js`,
  `js/errorsview.js`): wraps `fetch` and listens for picture and script errors; last 200 entries / 7 days in
  localStorage; keys and tokens in links are blanked. Sent as a .txt file (Android share accepts `text/plain` now).
- **Signing**: `android-apk.yml` signs with a fixed release key when the `SIGNING_PASSWORD` secret is set (see
  "Signing with your own key"). Users must uninstall once when moving from a debug-signed APK.
- `check-sources.mjs` retries failing sources once more after 3 minutes (Open-Meteo's forecast host timed out on
  15 Nov and opened issue #33).

### v1.13 (15 Nov 2026, PR #32)
- **IMD daily report**: a **Not updated today yet** note when the newest report is older than today (India time).
- The `imd-daily-report.yml` workflow: if the PDF can't be downloaded or read, the 14:15 and 16:15 IST runs only
  leave a notice and the next run tries again; the 19:00 run (or a run started by hand) fails and emails, and warns
  when the newest report isn't today's. A failure overwrites nothing.

### v1.12 (15 Nov 2026, PR #34)
- Settings: **Shared pictures**. The watermark name (`myweather.settings.watermark`, `js/prefs.js` `watermarkName()`),
  "gkgsiva" by default: the app's own pictures get "© name"; IMD's pictures keep "Courtesy: India Meteorological
  Department" with the plain name, never ©. Empty hides the name (IMD's credit stays).
- Also there (`myweather.settings.share`, `shareLook()`): the mark's corner, size and strength with a live preview;
  switches for the date and time and the MyWeather name in the band over shared maps, tables and charts
  (`js/snap.js`); and text added to every share's message. All included in backup and restore.

### v1.11 (15 Nov 2026, PR #31)
- **IMD daily report** (Now menu): RMC Chennai's daily weather report as charts and tables (highlights, Chennai,
  station max/min, wettest places, station and district rain against normal, forecast, weather systems, the
  report's maps) and each station over the days. A workflow reads the PDF every afternoon into small JSON files on
  the `data` branch.

### v1.10 (9 Nov 2026, PR #28)
- **Rainfall cards** (Rain menu), to share as a picture for the 24 hours ending 8:30 AM: Tamil Nadu or KTCC top
  places (with the highest rainfall and the districts with most places), a coloured panel per district you pick, or
  your Wunderground stations; for the rain day or the last 1 to 24 hours.
- Shared pictures carry a **© gkgsiva** watermark (`js/share.js` `watermark()`). IMD's pictures (radar, satellite,
  lightning, warnings, Radar map, Rain nowcast, Rain spell; `imd: true` or `data-share-imd`) get "Courtesy: India
  Meteorological Department" and a plain "gkgsiva" instead. Animated GIF loops are sent unchanged, credit in the caption.

### v1.9 (8 Nov 2026, PRs #25–#27)
- **Rain nowcast** screen: will rain reach any place in Tamil Nadu in the next 2 hours? Pick a district, a place
  name, a pincode, your location or a spot on the map; every district is listed by when rain arrives.
- Radar map: **Tamil Nadu (all 5 radars)** combines Chennai, Karaikal, Thiruvananthapuram, Kochi and Sriharikota
  into one map and loop, lining up their scan times.
- **Rain map** (1 to 24 h of rain filled in between the TN-SMART gauges, by district and spot); **Cyclone track** on the Radar map; **Waterlogging risk** by Chennai zone on Flood spots;
  **Rain records** by district; **Data saver** for the radar screens.
- **Simpler menu** in sections (Now, Radar & sky, Rain, Lakes & floods, Stations & tools); **Settings** screen
  (home district, units, default radar, data saver, theme, choose the menu's screens, backup and restore);
  **faster start** (screens load on first use); a daily **data source check** (see below).

### v1.8 (8 Nov 2026, PRs #22–#23)
- **Info** screen in the menu: the installed version and this version history.
- Home's **Rain coming?** card: **📍 Spot** picks the place to check, by name, pincode or a tap on a map.

### v1.7 (8 Nov 2026, PRs #16–#21)
- New screens: **Morning digest** (warnings, forecast, last day's rain, monsoon so far, lakes and sun times in one
  card, for any TN district or all of KTCC; share on WhatsApp), **Heat & humidity** (heat index, wet bulb, heat
  stress for 48 hours, any district, place or pincode), **Year on year** (this NE monsoon against every season since
  2000), **Station health** (offline or odd stations and gauges left out) and **Rain spell**.
- Radar map: **Rain nowcast** (when rain reaches Chennai, your location or a tapped spot; Home's **Rain coming?**
  card), **Clouds (INSAT)** under the echoes, and Karaikal, Sriharikota, Thiruvananthapuram and Kochi radars.
- **Rain & temperature** home-screen widget; **Share** on every map, table, chart and list; 7- and 30-day history
  per TN gauge; lake storage over 30 or 90 days against last year; Home **Near you**; the menu stays above maps.

### v1.6 (7 Nov 2026, PRs #14–#15)
- Home: favourites, live station strip, sun and moon.
- **Rain season**, **Flood spots**, **Wind & storms**.
- **Radar map**: Chennai radar echoes on a map with the 3-hour loop and storm movement.
- **TN rain gauges**: Tamil Nadu's ~1,500 gauges hour by hour (map, table, charts).

### v1.5 (7 Nov 2026, PR #13)
- **Lightning** near Chennai, **Share** buttons on Radars, Satellite and Lightning, and **pull to refresh**.

### v1.4 (6 Nov 2026, PRs #11–#12)
- **Forecast**, **Monsoon**, **Compare stations**, **Station map**, **Air quality** and **Sea & tides**.
- The header and menu button sit below the status bar; the menu button is bigger.

### v1.3 (6 Nov 2026, PRs #8–#10)
- **Rain history**, **Cyclones**, **Lakes** (Metro Water's lake-level page), **offline** view and **dark mode**.
- Coloured header bar with the ☰ menu.

### v1.2 (6 Nov 2026, PRs #6–#7)
- Chennai **radar widget** for the home screen, and signing APKs with your own key.
- Radar **loop**, **Satellite**, Tamil Nadu **Warnings** and the Wunderground station **dashboard**.

### v1.1 (6 Nov 2026, PRs #2–#5)
- **Home** page with a menu, **Wunderground** stations and the **Kea Blog**.
- Radar: no auto-refresh, **Set as default**. Wunderground ads hidden in the app.
- An Android APK attached to every release.

### v1.0 (6 Nov 2026, PR #1)
- Current IMD Doppler radar image by city (36 stations, 7 products), straight from mausam.imd.gov.in, with the
  choice kept in the link.

## Web version (Heroku)

The same app can run in a phone's browser, mainly for iPhone (Safari → Share → **Add to Home Screen**). `server.js` (Node 20+, no dependencies) serves the files and does in the cloud what the Android app's `FrameProxy` does on the phone:

| Path | What it does |
| --- | --- |
| `/p/<host>/<path>` | Same-origin copy of IMD (`mausam.imd.gov.in`, `reactjs.imd.gov.in`), Chennai Metro Water, `api.weather.com` and `api.waqi.info`, which send no CORS header or need a secret. Only these hosts (and, for IMD and Wunderground, only the paths the app uses) are allowed. |
| `/frame?url=` | Wunderground, the Kea blog, Chennai Metro Water and CPCB pages for the app's frames, without the headers that forbid framing, ads hidden, run in a sandbox so they can't read the app's own data. Best effort: a big site may still not work, so the "Open on…" links stay. |
| `/data/weatherunion/*.json`, `/data/tnsmart/hourly_rainfall_<day>.json` | Weather Union readings and TN-SMART gauge files the server refreshes itself every `REFRESH_MINUTES` (see below), falling back to the `data` branch / TN-SMART. |
| `/js/config.js` | Generated: tells the page the proxy exists, and that a Wunderground key is built in when `WEATHER_API_KEY` is set. |
| `/sw.js`, `/manifest.webmanifest` | Offline shell (every app file kept on the phone), last-answer cache for `/p/` data, home-screen app. `sw.js` gets `__BUILD__` and `__FILES__` filled in. |

`js/webproxy.js` (loaded first by `js/app.js`) sends the app's requests to those paths; it does nothing in the Android app or when `config.js` has no `WEB_PROXY`. Android-only parts are left out on the web (home-screen widgets, the APK update check); sharing uses the phone's share sheet (`navigator.share`) or a download.

### Deploy

```sh
heroku create my-weather-app              # or use the repo's app.json: heroku button / "New → Import from GitHub"
heroku config:set WEATHER_API_KEY=...     # optional: Wunderground key, kept on the server only
heroku config:set WAQI_TOKEN=...          # optional: WAQI token (not used by a screen yet)
heroku config:set WEATHER_UNION_KEY=...   # optional: lets the server read Weather Union itself (stays on the server)
heroku config:set REFRESH_MINUTES=120     # optional: how often the server refreshes data (default 120 = 2 hours)
git push heroku main                      # or connect the GitHub repo in the Heroku dashboard
heroku open
```

The keys are Heroku config vars; they are never committed or sent to the page (the proxy adds them to the request). Without `WEATHER_API_KEY`, paste a key on the Wunderground screen as in the app. With `WEATHER_UNION_KEY` set, the server reads Weather Union's stations itself and keeps the TN-SMART rain gauge files fresh, every `REFRESH_MINUTES` (default 120 minutes, minimum 5); without it Weather Union comes from the `data` branch (written by the GitHub workflow, which also uses the key). Weather Union allows 1,000 calls a day; the server stays under `WEATHER_UNION_DAILY_CALLS` (default 800) by spacing readings out, and one Chennai reading is about 28 calls. To change the interval: Heroku dashboard → your app → **Settings → Config Vars → Reveal Config Vars**, edit `REFRESH_MINUTES` (or `heroku config:set REFRESH_MINUTES=60`); the app restarts and uses it. On an iPhone open the Heroku address in Safari, tap Share → **Add to Home Screen**. A free dyno sleeps when idle, so the first open can take several seconds; use a Basic dyno to avoid that. Each deploy gets a new offline cache automatically.

### Rain alerts (web push)

Settings → **Rain alerts** sends a notification when rain is on, or coming within about 90 minutes, at a place saved in My places. Set up once:

```sh
node scripts/vapid.mjs                   # prints the heroku config:set line with a fresh key pair
heroku config:set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=...       # from that output; the private key stays secret
heroku config:set VAPID_SUBJECT=mailto:you@example.com             # optional contact address for push services
heroku addons:create heroku-redis:mini                              # optional: sets REDIS_URL so phones survive restarts
```

- Without the two VAPID vars the server answers "not set up" and sends nothing. Never commit them.
- Without `REDIS_URL` the phones' push addresses live in a temp file, which Heroku wipes at least once a day when it restarts the dyno; each phone sends its address and places again whenever MyWeather opens, but alerts stop until then. With `REDIS_URL` (Heroku Key-Value Store, any plan) they persist.
- The check runs inside the web dyno every 10 minutes, so the dyno must be awake: a free/Eco dyno sleeps after 30 minutes without visits and sends nothing meanwhile. Use a Basic dyno (or ping `/healthz` from an uptime monitor).
- iPhone: only works once MyWeather is added to the Home Screen (iOS 16.4+); the toggle asks for notification permission.
- The server holds each phone's saved places (names and coordinates) for the check; turning the toggle off removes them. Quiet hours are 10 pm to 6 am IST.

## Run locally

No build step. Serve the folder with any static server (ES modules need http, not `file://`):

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

`npm start` runs the web version instead (http://localhost:3000, with the IMD proxy; see above). Hosted as-is on GitHub Pages, the app has no proxy, so IMD data and framed sites are unavailable there.

## Adding a station

Station codes come from `https://mausam.imd.gov.in/responsive/radar.php?id=<City>`
and live in [`js/stations.js`](js/stations.js). The image URL pattern is
`https://mausam.imd.gov.in/Radar/<product>_<code>.gif`.

## Android app

[`android/`](android) is a small Android app that shows the same page in a WebView
(the web files are copied into the APK at build time). Each GitHub release gets a
`MyWeather-<version>.apk` attached by the [Android APK workflow](.github/workflows/android-apk.yml):

- Publishing a release, or pushing a version tag such as `v1.1` (which creates the release), builds and attaches the APK automatically.
- For a release that already exists, open **Actions → Android APK → Run workflow**
  and enter its tag (e.g. `v1.0`).

To install, download the APK on the phone and allow installs from that source.
Build locally with `cd android && ./gradlew assembleRelease` (needs the Android SDK).

### Radar widget

The app adds a **MyWeather** home-screen widget with the latest IMD Chennai radar image
(MAX (Z), `caz_cni.gif`) and the time IMD updated it. Long-press the home screen →
**Widgets** → **MyWeather** to add it; it can be resized. Android refreshes it about every
30 minutes, **↻** fetches it right away, and tapping the image opens the Chennai radar in the app.

### Rain & temperature widget

A second widget, **Rain & temperature**, shows the main Wunderground station from the Home
screen: temperature, rain so far today, rain rate now, wind, humidity and the reading time.
It uses the same station and API key as the app, so open MyWeather once after adding it
(and again after picking another station on Home). It refreshes about every 30 minutes,
**↻** reads it right away, and tapping it opens Home.

### Signing with your own key

**Easiest (no computer needed):** add one repository secret, `SIGNING_PASSWORD`, under **Settings → Secrets and
variables → Actions → New repository secret**, with a long passphrase of your own (16 characters or more, e.g. five
random words). Save the passphrase in your password manager too. The next APK build on main or a release makes a
release key once, locks it with that passphrase (AES-256, PBKDF2 600,000 rounds) and keeps the locked file on the
`signing` branch; every later build unlocks the same key. The locked file is useless without the passphrase, which
only lives in the secret. Don't delete the `signing` branch or change the secret, or later versions can't update
the installed app. Each build's summary shows the signing certificate's SHA-256.

**Or with a keystore of your own** (takes priority over `SIGNING_PASSWORD` when set):

Without signing secrets the APK is signed with a throwaway debug key, so a newer APK
needs the old one uninstalled first. Signing every release with the same key of your
own lets new versions install over old ones. One-time setup:

1. **Make a keystore** on your computer. `keytool` comes with Java or Android Studio
   (on Windows it is in `C:\Program Files\Android\Android Studio\jbr\bin`):

   ```sh
   keytool -genkeypair -v -keystore myweather.jks -alias myweather \
     -keyalg RSA -keysize 2048 -validity 10000
   ```

   Pick a password, and press Enter at "key password" to reuse it. Name and
   organisation can be anything.
   **Back up `myweather.jks` and the password** (e.g. in a password manager). If either
   is lost, future versions can't update the installed app. Never commit the file.

2. **Turn it into base64 text:**
   - Linux: `base64 -w0 myweather.jks > myweather.jks.b64`
   - macOS: `base64 -i myweather.jks -o myweather.jks.b64`
   - Windows (PowerShell):
     `[Convert]::ToBase64String([IO.File]::ReadAllBytes("myweather.jks")) | Set-Content myweather.jks.b64`

3. **Add four repository secrets** under **Settings → Secrets and variables → Actions →
   New repository secret**:

   | Name | Value |
   | --- | --- |
   | `ANDROID_KEYSTORE_BASE64` | the whole contents of `myweather.jks.b64` |
   | `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
   | `ANDROID_KEY_ALIAS` | `myweather` |
   | `ANDROID_KEY_PASSWORD` | the key password (same as the keystore password if you pressed Enter) |

   Then delete `myweather.jks.b64`.

4. **Check it:** open **Actions → Android APK → Run workflow** on `main` and leave the tag empty.
   The run fails with a clear message if a secret is missing or the password is wrong,
   and its summary shows the signing certificate. It should no longer say `CN=Android Debug`.

The first APK signed with your key can't install over one signed with the debug key:
uninstall MyWeather once and install the new APK. From then on updates install in place.
