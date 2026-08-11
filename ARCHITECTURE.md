# Architecture

## Stack, and why

The whole dataset is 89,104 rows / 26 MB raw — small enough that the right
answer is **precompute everything, ship static files**. Deciding that first
removed a whole class of problems.

| Piece | Choice | Why |
|---|---|---|
| Preprocessing | Python · PyArrow · pandas | Source is parquet; parse and correct it once, offline. |
| Frontend | React 19 · TypeScript · Vite | Typed data contracts, static bundle, fast to build. |
| Rendering | Canvas 2D | ~12k pins and 16 animated trails at 60fps fit easily. WebGL would add a big dependency to solve a problem I don't have. |
| Hosting | Vercel (static) | No server, no database, no cold start. |
| State | URL hash | Every view is a shareable link — designers work by sending each other exact views. |

Runtime dependencies: React and ReactDOM. That's the list.

## Data flow

```
player_data/*/*.nakama-0            1,243 parquet journeys (one player × one match)
   │  pipeline/build_data.py  →  npm run data
   │    decode `event` bytes · fix timestamps · classify actor
   │    world (x,z) → UV · bin to 128² sparse grids per map/day/metric
   │    minimaps 4320²,2160²,9000² → 2048² WebP
   ▼
public/data/manifest.json           maps, dates, stats, index of 796 matches
public/data/maps/<Map>/grids.json   sparse [cellIndex, count] per day per layer
public/data/maps/<Map>/events.json  every discrete (non-movement) event
public/data/matches/<id>.json       per-match replay: each player's track + events
public/maps/<Map>.webp              ~240 KB each
   ▼  fetched on demand, cached immutably
React → Canvas 2D
```

Total payload **6.1 MB**; any single view loads well under 1 MB.

Aggregate views need *density*, not samples, so binning turns 73k movement rows
into a few thousand sparse pairs. Storing **per day** (not pre-summed) makes the
date filter instant without enumerating every possible range. Discrete events
ship individually — only ~16k, and designers want to inspect single kills. One
file per match means selecting a replay is a single ~50 KB fetch.

## Coordinate mapping

The dataset README gives `u = (x-origin_x)/scale`, `v = (z-origin_z)/scale`,
then `pixel = (u·1024, (1-v)·1024)`. Two things needed checking.

**Is the orientation right?** Every point landing inside `0..1` proves nothing —
a rotation or mirror stays in bounds too. So I rendered all three maps under
four candidate transforms — `(u,1-v)`, `(u,v)`, `(v,1-u)`, `(1-u,1-v)` — and
looked. Under `(u,1-v)` the points trace the road network and stop at the
coastline; the other three scatter into the ocean. The README's orientation is
correct, and now verified rather than assumed.

**Is `1024` right?** No. The images are 4320², 2160×2158 and 9000². So the
pipeline stops at UV and never computes a pixel. UV is resolution-independent:
the renderer can zoom and the minimaps can be downscaled without touching data.
The canvas maps UV→screen at draw time:

```
screenX = originX + u·side·zoom + panX
screenY = originY + (1-v)·side·zoom + panY
```

Grand Rift ships 2px off square while UV is square by definition, so all
minimaps are resampled to 2048² at build time — otherwise every plotted point
carries a small horizontal skew. Every readout runs the inverse transform and
reports **world X/Z**, the space a level designer actually works in.

## Assumptions, and where the data contradicts its own README

| # | Found | Handling |
|---|---|---|
| 1 | `ts` is typed `timestamp[ms]` but decodes to **Jan 1970**, making matches last 0.4s. The integers are epoch **seconds**. | Reinterpreted as seconds → every row lands in Feb 2026, agrees with the day-folder for 99.5% of rows (rest cross midnight), and yields 0.2–14.8 min matches at ~5s sampling. The README's "elapsed match time, not wall-clock" is wrong; it *is* wall clock. The pipeline asserts the 1970 decode and fails loudly if the encoding changes. |
| 2 | README says minimaps are 1024². | They aren't. Work in UV; resample to 2048². |
| 3 | README says bots emit only `BotPosition`/`BotKill`/`BotKilled`. Bot files contain 636 `Position` and 115 `Loot`. | Actor type comes from `user_id` shape (UUID=human, digits=bot), **never** the event name. The event names the interaction; the file owner is the actor. |
| 4 | `BotKill` appears in 183 bot-owned files, which the README's definition can't explain. | Left ambiguous. Kill/death *locations* count regardless of actor — the spatial claim holds either way. Flagged, not silently resolved. |
| 5 | `match_id` carries a `.nakama-0` suffix in the column but not the filename. | Stripped; matches grouped on the bare UUID. |
| 6 | 743 of 796 matches hold a single journey. | Match picker sorts by roster size so replayable matches surface first. |
| 7 | No map-geometry channel, so "walkable" is unknowable. | Dead space infers the envelope by **morphological closing** of all travelled ground. A plain dilation pushes past the last footprint and paints a false halo around every coastline (it inflated Lockdown from 42.9% to 54.3%); a closing fills interior gaps and leaves the boundary where players left it. One shared radius constant drives both the overlay and the headline number. It is a heuristic: it calls a walkable-but-boring courtyard dead, and cannot see a room nobody ever opened. |
| 8 | Feb 9 appears as a date. | Real: one match began 23:58:55. The tool reports wall-clock, not the folder a file was filed under. |

## Tradeoffs

| Considered | Decided | Why |
|---|---|---|
| DuckDB-WASM in browser | Precompute to JSON | Ships ~10 MB of WASM to answer questions answerable at build time. |
| Backend API with filtering | Static files | 6 MB total. A server adds cost, latency and an outage mode for no benefit. |
| deck.gl / WebGL | Canvas 2D | Workload doesn't need it; fewer dependencies. |
| Raw positions for aggregate view | 128² sparse grids | ~40× smaller, and density is what actually renders. |
| Pre-summed date ranges | Per-day grids, summed client-side | Any subset is instant, no combinatorial explosion. |
| 256² grid | 128² | 4× payload for detail invisible under the blur radius. |
| Commit raw `player_data/` | Gitignored | 26 MB of inputs; the 6 MB of derived artifacts are what the app serves. |

## Known limits

Dead space is inferred, not measured (#7). Bot telemetry exists for only 52 of
796 matches, so bot traffic isn't volume-comparable to human. Replay
interpolates nothing — positions are ~5s apart and drawn as straight segments,
so a player who rounded a corner between samples shows a chord.
