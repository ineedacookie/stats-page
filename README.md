# LiveStats Dashboard

Fullscreen local dashboard that runs as a scene rotator:
- A random live nature cam plays fullscreen for 20 minutes
- Then the stats scene takes over for 3 minutes: Worldometers live counters + Tyler Vigen spurious-correlation graphics
- Then a new random live cam, and the loop repeats

Live cams are curated from these sources:
- **Friends of Big Bear Valley** - nonprofit eagle cams (Cam 1 + Cam 2), published as non-monetized livestreams.
- **Hyrum Dam Cam** - local live reservoir cam feed.
- **National Park Service** - official U.S. government park livestreams.
- **Monterey Bay Aquarium** - nonprofit aquarium livestreams and educational cams.
- **Duluth Harbor Cam** - nonprofit-partnered city harbor cams in Duluth.
- **Noyo Center for Marine Science** - nonprofit harbor cam from its marine field station.
- **Coral City Camera** - nonprofit urban marine livestream in Miami.
- **NASA** - official U.S. government live space views.
- **NOAA Ocean Exploration** - official U.S. government deep-ocean livestreams.
- **USGS Hawaiian Volcano Observatory** - official U.S. government volcano livestreams.
- **Cornell Lab Bird Cams** - nonprofit ornithology and migration education cams.
- **The Whale Museum** - nonprofit lighthouse/ocean wildlife webcam feed.
- **UAF Fairbanks Aurora Cam** - educational aurora livestream source.
- **Raptor Resource Project** - nonprofit raptor and eagle nest cams.
- **explore.org** — the nonprofit live-nature-cam network (includes Katmai National Park's Brooks Falls bears). Non-monetized YouTube live streams.
- **U.S. Fish & Wildlife Service** — a federal agency wildlife cam (e.g. a bald eagle nest). Non-monetized YouTube.
- **San Diego Zoo** — direct HLS from the zoo's own CDN.
- **Snowbasin Resort** — direct HLS from Needles, the base area, Top of DeMoisy, and the snowstake.
- **Rhaetian Railway** — live video from rotating viewpoints across the railway in Graubünden, Switzerland.
- **New Zealand Department of Conservation** — Royal Cam follows a northern royal albatross nest during breeding season.
- **Jigokudani Monkey Park, Old Faithful, and Paranal Observatory** — live snapshots from their camera providers.
- **Nazaré Qualifica** — direct surf video from Praia do Norte in Portugal.
- **Utrecht Fish Doorbell** — underwater video during the spring fish migration. Use the source site to ring the bell.
- **Floating Green (Coeur d'Alene)** — Verkada-hosted golf-course live cam, resolved/proxied server-side.

Ad policy: YouTube sources are restricted to official nonprofit or government
feeds that do not monetize their live broadcasts; commercial channels are
excluded. YouTube ultimately controls embed delivery, so this is a best-effort
ad-free policy rather than an absolute technical guarantee.

YouTube cams play through YouTube's own IFrame player. The registry supports trusted source-published fixed livestream URLs (for specific requested cams) and category channels whose featured live stream is resolved from a stable `/live` URL. San Diego Zoo cams play via `hls.js` straight from the zoo's CDN. The Floating Green Verkada cam is resolved to a short-lived HLS URL server-side and played through an API proxy because direct embedding is domain-restricted. Idle, ended, or non-embeddable cams are skipped automatically.

## Fast Setup (new computer)

Prereqs:
- Node.js 20+
- npm
- git

After cloning the repo, run:

```bash
npm run bootstrap
```

This helper script will:
- install npm dependencies
- install Puppeteer Chrome runtime
- create `server-data/` if missing

For the always-on display, build and start the production kiosk:

```bash
npm run kiosk
```

Open `http://localhost:4321`.

For development with hot reload, use `npm run dev` and open
`http://localhost:5173`.

## Setup After You Pull Latest

If the repo already exists and you just pulled changes, re-run:

```bash
npm run bootstrap
```

It is safe to run repeatedly; it only ensures your local environment is ready.

If you want one command that pulls + sets up + starts everything:

```bash
npm run dev:easy
```

To skip auto-pull in that flow:

```bash
SKIP_PULL=1 npm run dev:easy
```

## Daily Commands

- `npm run bootstrap` - one-step local environment setup
- `npm run kiosk` - production build + single-server mode for long display runs
- `npm run dev:easy` - easiest daily command (update + setup + run)
- `npm run setup:easy` - setup only (no servers started)
- `npm run dev` - run the frontend + backend development servers
- `npm run dev:server` - backend only
- `npm run dev:client` - frontend only
- `npm run build` - build frontend + backend
- `npm run start` - run compiled backend from `server-dist`
- `npm run lint` - run Oxlint

## Environment Variables

All values are optional:

- `PORT` (default `4321`)
- `STATS_SCRAPE_INTERVAL_MS` (default `3600000`)
- `SPURIOUS_SCRAPE_INTERVAL_MS` (default `3600000`)
- `SPURIOUS_PAGES_PER_RUN` (default `5`)
- `SPURIOUS_MAX_STORED` (default `1500`)
- `SPURIOUS_WIDGET_CYCLE_MS` (default `45000`)
- `FRONTEND_POLL_INTERVAL_MS` (default `30000`)
- `CAM_LIVENESS_TTL_MS` (default `60000`)
- `CAM_LIVENESS_TIMEOUT_MS` (default `6000`)
- `USER_CAMS_STORE_FILE` (default `server-data/user-cams.json`)
- `STALE_AFTER_MS` (default `7200000`)
- `MAX_HISTORY_POINTS` (default `1000`)
- `REQUEST_TIMEOUT_MS` (default `45000`)
- `BROWSER_LAUNCH_TIMEOUT_MS` (default `30000`)
- `BROWSER_NAVIGATION_TIMEOUT_MS` (default `30000`)
- `BROWSER_POPULATE_TIMEOUT_MS` (default `20000`)
- `BROWSER_OPERATION_TIMEOUT_MS` (default `55000`)
- `SCRAPE_POPULATE_MAX_ATTEMPTS` (default `1`)
- `SCRAPE_POPULATE_WAIT_MS` (default `5000`)
- `POLITE_MIN_DELAY_MS` (default `15000`)
- `POLITE_JITTER_MS` (default `5000`)
- `SCRAPER_USER_AGENT` (default identifies this local dashboard bot)
- `WORLDMETERS_SOURCE_URL` (default `https://www.worldometers.info/`)
- `SPURIOUS_SOURCE_URL` (default `https://www.tylervigen.com/spurious-correlations`)
- `SPURIOUS_STORE_FILE` (default `server-data/spurious-correlations.json`)

## Notes

- The screen is a scene rotator: a live nature cam plays fullscreen for 20 minutes, then the stats + spurious-correlation view for 3 minutes, then a new random cam.
- Edit the curated cam list in `server/config/liveCams.ts`. It supports fixed YouTube videos and live channels, direct HLS, snapshots refreshed every 30 seconds, Verkada, and the seasonal Fish Doorbell player. Scene durations live in `src/config/scenes.ts`.
- On startup, saved camera lists migrate to version 2 and drop entries identified as cat or big-cat feeds.
- Specific YouTube broadcasts use fixed IDs and are checked for a current embeddable live stream before playback. Category channels resolve automatically from their `/live` page. San Diego Zoo channel slugs drift occasionally; if a cam stops loading, find its current channel on `https://zoo.sandiegozoo.org/live-cameras` and update the `channel` in the `camzone(...)` URL.
- Long-run safety: YouTube cams use standard interactive embeds without Player API automation, direct HLS players have startup/stall watchdogs, proxied HLS requests are aborted when the player disconnects, and the page renews its session at a stats boundary every two hours. Stats polling pauses while videos play and omits history the kiosk does not render. Use `npm run kiosk` so the display runs a production React build without the development server or Strict Mode's development-only double mounting.
- InternetLiveStats ingestion is removed from active dashboard sources.
- Worldometers sections are intentionally compact for fullscreen display.
- Spurious-correlation data is persisted and deduplicated in `server-data/`.
- Spurious correlation storage is bounded (`SPURIOUS_MAX_STORED`) and written as compact JSON.
- Metric history is in-memory only and bounded by `MAX_HISTORY_POINTS`.
