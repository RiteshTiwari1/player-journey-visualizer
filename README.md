# Player Journey Visualizer

A browser tool for the Level Design team: five days of production telemetry
turned into maps of where players go, where they die, and what they ignore —
plus match-by-match playback.

**Live:** **https://player-journey-visualizer-ochre.vercel.app**

![Explore view](docs/explore.png)

---

## What it does

**Explore** — aggregate behaviour across any set of days.

- Heat layers for human traffic, bot traffic, kills, deaths, loot and storm
  deaths, toggled independently and composited together
- **Dead space** overlay — reachable ground no human has ever entered
- Event pins for individual kills, deaths and pickups
- Hover anywhere for that cell's **world X/Z** and a per-layer breakdown
- Busiest-ground ranking, in world coordinates you can paste into the editor

**Replay** — watch a single match unfold.

- Play/pause, scrub, 1×–16×, event ticks marked on the scrubber
- **Full routes** — every player's complete path at once, without scrubbing
- Humans and bots visually distinct; per-player show/hide and solo
- Running event feed as kills, deaths and pickups fire

**Every view is a link.** Map, mode, dates, layers, overlays, selected match and
playhead all live in the URL hash — copy the address bar and a teammate opens
exactly what you're looking at.

---

## Tech stack

| | |
|---|---|
| Preprocessing | Python 3 · PyArrow · pandas · NumPy · Pillow |
| Frontend | React 19 · TypeScript · Vite 7 |
| Rendering | Canvas 2D |
| Hosting | Vercel (static) |

No backend, no database, no environment variables — see
[ARCHITECTURE.md](ARCHITECTURE.md) for why.

---

## Setup

Requires Node 20+ and [uv](https://docs.astral.sh/uv/) (runs the Python
pipeline without managing a virtualenv).

```bash
npm install
npm run dev            # http://localhost:5173
```

Processed data is committed to `public/`, so this works straight after install.

**Rebuilding from raw parquet** — only needed with a new `player_data.zip`:

```bash
unzip player_data.zip          # → player_data/  (gitignored, ~26 MB)
npm run data                   # → public/data/ + public/maps/
```

`pipeline/build_data.py` reads all 1,243 journeys, applies the corrections
documented in ARCHITECTURE.md, and writes ~6 MB of static artifacts in about a
minute. It asserts its assumptions and fails loudly rather than emitting
quietly-wrong output.

**Environment variables:** none.

---

## Deploying

`vercel.json` sets the framework, build command, output directory and cache
headers, so importing the repo at [vercel.com/new](https://vercel.com/new)
needs no configuration. Any static host works — `npm run build` produces a
self-contained `dist/`.

---

## Walkthrough

1. **Ambrose Valley, Explore.** Human traffic and kill zones are on by default;
   the bright ridges are the road network — that's the coordinate mapping being
   correct.
2. **Tick "Dead space"** to see reachable ground nobody has entered.
3. **Switch to Grand Rift.** Dead space jumps sharply. Turn off traffic, turn on
   kill zones and loot with "Event pins": the Mine Pit is the whole map and the
   labelled POIs around the ring sit empty.
4. **Hover anywhere** for world X/Z and per-layer counts.
5. **Deselect all dates but one**, then re-add them — filtering is instant.
6. **Switch to Replay.** Sorted by roster size; the top match is 1 human and 15
   bots. It autoplays.
7. **Hit "Full routes"** for every player's complete path at once.
8. **Scrub to a coloured tick** to jump to an event, then **solo** a player to
   isolate their journey.
9. **Copy the URL** — it encodes everything above.

---

## Layout

```
pipeline/build_data.py     parquet → static JSON + WebP minimaps
public/data/               manifest, per-map grids & events, 796 match replays
src/components/            MapCanvas (all rendering), Sidebar, Inspector,
                           ReplayPanel, Timeline
src/lib/                   heat (grids, ramp, dead-space morphology), geo
                           (UV ↔ world), data, urlState, theme
```

- **[ARCHITECTURE.md](ARCHITECTURE.md)** — data flow, the coordinate mapping and
  how it was verified, assumptions, tradeoffs. Includes three places where the
  bundled dataset README is wrong.
- **[INSIGHTS.md](INSIGHTS.md)** — three findings about the game, with evidence.
