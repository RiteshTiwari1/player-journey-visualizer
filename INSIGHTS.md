# Three things the data says about the game

Every figure below was produced by the tool in this repo, over all five days
(Feb 9–14, 2026 wall-clock), 89,104 event rows, 796 matches.

---

## 1. This is a single-player game against bots. PvP is a rounding error.

**What caught my eye.** I built the replay view, sorted matches by roster size
to find a good one to watch, and the biggest match in five days of production
data was **1 human and 15 bots**.

**The evidence.**

| | |
|---|---|
| Matches with exactly 1 human | **779 of 796** (97.9%) |
| Matches with 2 humans | **1** |
| Matches with 0 humans (bot-only journeys) | 16 |
| `Kill` + `Killed` (human vs human), 5 days | **6 events** |
| `BotKill` + `BotKilled` (human vs bot) | **3,115 events** |
| PvP as a share of all combat | **0.19%** |
| Deaths by cause | bots 700 · storm 39 · **players 3** |

**Is this an export artifact?** It was my first thought — perhaps the dataset
just sampled one journey per match. I don't think so: 52 matches contain full
bot rosters of up to 15 journeys, so the export plainly isn't capped at one
file per match. It captures whole lobbies; those lobbies just contain one human.
The most likely reading is that matchmaking is filling with bots. I'd want a
matchmaker log to confirm before betting the roadmap on it.

**Why a level designer should care.** Maps are presumably being designed for
multi-player encounters — contested loot, third-party fights, chokepoints that
matter because another squad is coming. None of that is happening. Every
chokepoint is currently being evaluated by exactly one human and a pack of AI.
A map that plays beautifully in playtest with 10 humans is, in production, a
solo PvE corridor.

**Actionable.**
- Confirm with the matchmaker whether bot-fill is intentional. This is the
  single highest-leverage question in the dataset.
- If intentional: bots cause **94% of all player deaths** (700 of 742), so bot
  encounter design *is* the difficulty curve. It deserves the tuning attention
  currently going to PvP balance.
- If unintentional: it's a population/fill problem, and no amount of level
  design fixes it.
- Until it's resolved, evaluate map changes against solo-vs-bot pathing, not
  the multi-squad scenarios in playtest.

**Metrics affected.** PvP engagement rate, matchmaking fill time and bot-fill
ratio, session length, D1/D7 retention, encounter-per-match rate.

---

## 2. The storm doesn't create pressure. It only punishes the stragglers.

**What caught my eye.** I turned on the storm-death layer expecting a rim of
deaths around the map edge. I got 39 pins across five days and three maps.

**The evidence.**

| | |
|---|---|
| Matches with any storm death | **39 of 796** (4.9%) |
| Storm share of all deaths | **5.3%** (39 of 742) |
| Mean duration, matches with a storm death | **752 s** |
| Mean duration, all matches | **408 s** |
| Median duration, all matches | **382 s** |
| Storm deaths occurring in the longest 10% of matches (≥720 s) | **27 of 39 (69%)** |
| Storm-death rate, longest 10% of matches | **33.8%** |
| Storm-death rate, the other 90% | **1.7%** |

A player in the top duration decile is **20× more likely** to die to the storm
than everyone else. For the median 382-second run, the storm is not a mechanic
that exists — the match is decided by bots or by extraction long before the
zone becomes relevant.

**Why a level designer should care.** A one-directional storm is a *pacing and
routing* tool: it's supposed to push players across the map, force rotations
through contested ground, and make extraction timing a decision. Right now it
does none of that for 95% of runs. Rotations are voluntary, so players settle
into the few high-value pockets (see insight 3) instead of being swept through
the map. The storm is functioning as a match timeout, not as pressure.

**Actionable.**
- Start the first phase earlier, or shorten it, so the zone becomes a live
  constraint inside the median 382 s rather than after it. Target: storm
  influencing routing in the majority of matches, not 5%.
- Instrument *rotations forced by the zone* rather than storm deaths — deaths
  are the failure tail, not the design intent. Low storm deaths with high forced
  rotation would be a healthy outcome.
- Sequence this carefully: bots already produce 94% of deaths. Tightening the
  storm on top of current bot lethality risks compounding difficulty. I'd test
  storm timing on Ambrose Valley alone and hold the other maps as a control.

**Metrics affected.** Median match duration, extraction rate, rotations per
match, storm-death share, map traversal distance per run.

---

## 3. Players use about 8% of each map, and Grand Rift is effectively abandoned.

**What caught my eye.** The traffic heatmap on every map is a handful of bright
islands in a large dark field. The dead-space overlay makes it stark.

**The evidence.** Cells are 128×128 over the map; "envelope" is the inferred
walkable area (see ARCHITECTURE.md).

| Map | Matches | Share of play | Dead ground (no human, ever) | Cells holding 50% of all movement |
|---|---|---|---|---|
| Ambrose Valley | 566 | **71.1%** | **23.3%** | 521 cells = **8.1%** of the map |
| Lockdown | 171 | **21.5%** | **42.9%** | 435 cells = **9.1%** |
| Grand Rift | 59 | **7.4%** | **64.9%** | 431 cells = **7.9%** |

Two separate problems sit in that table.

**Concentration.** On all three maps, ~8% of the walkable area absorbs half of
all human movement. That consistency across three very differently shaped maps
suggests it's driven by systems — loot placement, spawn points, extraction
locations — rather than by any individual map's layout.

**Grand Rift specifically.** It takes 7.4% of matches and **65% of its ground
has never had a human stand on it in five days**. Turning on event pins shows
why: kills pile into the central **Mine Pit** while the labelled ring of POIs —
Burnt Zone, Gas Station, Engineer's Quarters, Maintenance Bay — sits nearly
empty. The map is a bowl with one destination.

**Lockdown is also the most punishing map**, at 9.0 deaths per 100 loot pickups
versus 5.1 on Ambrose, and 2.3 kills per death versus 3.6. Players are dying
faster there while covering less ground.

**Why a level designer should care.** 65% dead ground is content that was built,
art-passed, and shipped, and that nobody sees. It's also a difficulty and
pacing lever going unused: the periphery could be absorbing rotations that
currently all collide in the Mine Pit.

**Actionable.**
- Grand Rift needs a decision: rework or retire. If reworking, move loot density
  and at least one extraction point out to the dead quadrants so the ring has a
  reason to exist. If retiring, its 7.4% redistributes to maps that work.
- Use the dead-space overlay as an acceptance check on map changes — measure
  coverage before and after, and treat "dead ground %" as a shipping metric.
- On Lockdown, investigate whether 42.9% dead ground and the elevated death rate
  share a cause: if players are funnelled into a few compounds, they meet bots
  in bulk. Widening viable routes may fix both.
- On Ambrose, the same 8% concentration exists with only 23.3% dead ground —
  it's the healthiest of the three and a reasonable reference target.

**Metrics affected.** Map coverage %, per-map selection share and completion
rate, deaths per pickup, average traversal distance, loot-per-minute by zone.

---

### How to reproduce any of this

Every number here is visible in the tool. Coverage and dead-ground percentages
are in the Explore panel per map with all dates selected; per-map match counts
and event totals are in the layer list and header; match composition is in the
Replay match list (human/bot split per match). The scripted derivations live in
`pipeline/build_data.py`, and the tool's own coverage routine is
`src/lib/heat.ts`.
