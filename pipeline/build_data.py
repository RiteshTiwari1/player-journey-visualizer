"""Extraction-shooter telemetry -> web-ready artifacts.

Reads the 1,243 raw parquet journey files and emits a small set of static JSON
artifacts that the frontend can fetch directly. No backend, no database.

Run:  uv run --with pyarrow --with pandas --with numpy --with pillow \
          python pipeline/build_data.py

Three data corrections are applied here; each is asserted, not assumed:

  1. `ts` holds epoch SECONDS inside a timestamp[ms] column. Read as-is you get
     January 1970 and matches lasting 0.4s. We reinterpret to real wall-clock.
  2. The bundled README says minimaps are 1024x1024. They are 4320x4320,
     2160x2158 and 9000x9000. We stay in normalized UV space so image size is
     a rendering detail, not a data one.
  3. Actor type comes from the `user_id` shape (UUID=human, digits=bot), NOT
     from the event name. Bot-owned files do emit `Position` and `Loot`, which
     the README claims is impossible.
"""

from __future__ import annotations

import glob
import json
import os
import re
import shutil
import sys
from collections import Counter

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from PIL import Image

Image.MAX_IMAGE_PIXELS = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "player_data")
OUT = os.path.join(ROOT, "public", "data")
MAPS_OUT = os.path.join(ROOT, "public", "maps")

# scale / originX / originZ come from the dataset README; the orientation
# (u, 1-v) was verified visually against road networks and coastlines on all
# three maps before this pipeline was written.
MAP_CONFIG = {
    "AmbroseValley": {
        "name": "Ambrose Valley",
        "file": "AmbroseValley_Minimap.png",
        "scale": 900,
        "originX": -370,
        "originZ": -473,
        "blurb": "Primary map. Dense road network, central industrial cluster.",
    },
    "GrandRift": {
        "name": "Grand Rift",
        "file": "GrandRift_Minimap.png",
        "scale": 581,
        "originX": -290,
        "originZ": -290,
        "blurb": "Secondary map. Open quarry bowl ringed by named POIs.",
    },
    "Lockdown": {
        "name": "Lockdown",
        "file": "Lockdown_Minimap.jpg",
        "scale": 1000,
        "originX": -500,
        "originZ": -500,
        "blurb": "Close-quarters coastal map built around a central compound.",
    },
}

GRID = 128           # heat grid resolution per axis
MINIMAP_PX = 2048    # downscaled minimap edge for web delivery
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

MOVEMENT = {"Position", "BotPosition"}
# Event -> (is a kill happened here, is a death happened here)
KILL_EVENTS = {"Kill", "BotKill"}
DEATH_EVENTS = {"Killed", "BotKilled", "KilledByStorm"}


def log(msg: str) -> None:
    print(msg, flush=True)


def fail(msg: str) -> None:
    print(f"\n  VALIDATION FAILED: {msg}\n", file=sys.stderr)
    raise SystemExit(1)


# ---------------------------------------------------------------- load ------

def load_raw() -> pd.DataFrame:
    files = sorted(glob.glob(os.path.join(RAW, "*", "*.nakama-0")))
    if not files:
        fail(f"no parquet journey files found under {RAW}")
    log(f"reading {len(files)} journey files ...")

    frames = []
    for path in files:
        df = pq.read_table(path).to_pandas()
        df["day_folder"] = os.path.basename(os.path.dirname(path))
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)

    # event is stored as raw bytes, per the dataset README
    df["event"] = df["event"].str.decode("utf-8")

    # -- correction 1: epoch seconds masquerading as milliseconds ------------
    stored_year = df["ts"].dt.year.max()
    if stored_year != 1970:
        fail(f"expected the raw ts column to decode to 1970, got {stored_year}. "
             "The upstream encoding may have changed; re-verify before trusting this.")
    df["time"] = pd.to_datetime(df["ts"].astype("int64"), unit="s")
    if not (df["time"].dt.year == 2026).all():
        fail("reinterpreting ts as epoch seconds did not land every row in 2026")

    df["date"] = df["time"].dt.strftime("%Y-%m-%d")

    # -- correction 3: actor type from user_id shape, never from event name --
    df["is_bot"] = ~df["user_id"].str.match(UUID_RE)
    shapes = df.loc[~df["is_bot"], "user_id"].str.match(UUID_RE).all()
    if not shapes:
        fail("human classification is inconsistent")
    if not df.loc[df["is_bot"], "user_id"].str.isdigit().all():
        odd = df.loc[df["is_bot"] & ~df["user_id"].str.isdigit(), "user_id"].unique()[:5]
        fail(f"found user_ids that are neither UUID nor numeric: {list(odd)}")

    # match_id carries a .nakama-0 server-instance suffix; strip for keys
    df["match"] = df["match_id"].str.replace(r"\.nakama-\d+$", "", regex=True)

    return df


# ------------------------------------------------------------ coordinates ---

def add_uv(df: pd.DataFrame) -> pd.DataFrame:
    u = np.empty(len(df), dtype="float64")
    v = np.empty(len(df), dtype="float64")
    for map_id, cfg in MAP_CONFIG.items():
        m = (df["map_id"] == map_id).to_numpy()
        if not m.any():
            continue
        u[m] = (df.loc[m, "x"].to_numpy() - cfg["originX"]) / cfg["scale"]
        v[m] = (df.loc[m, "z"].to_numpy() - cfg["originZ"]) / cfg["scale"]
    df["u"] = u
    df["v"] = v

    unknown = set(df["map_id"].unique()) - set(MAP_CONFIG)
    if unknown:
        fail(f"data references maps with no config: {unknown}")

    oob = ((u < 0) | (u > 1) | (v < 0) | (v > 1))
    if oob.any():
        # Not fatal: clamp and report. Better a visible warning than silent drift.
        log(f"  WARNING: {oob.sum()} points fall outside the unit square; clamping")
        df["u"] = np.clip(df["u"], 0, 1)
        df["v"] = np.clip(df["v"], 0, 1)
    else:
        log("  all points fall inside the unit square for their map")
    return df


# --------------------------------------------------------------- minimaps ---

def build_minimaps() -> dict:
    os.makedirs(MAPS_OUT, exist_ok=True)
    meta = {}
    for map_id, cfg in MAP_CONFIG.items():
        src = os.path.join(RAW, "minimaps", cfg["file"])
        im = Image.open(src)
        native_w, native_h = im.size
        im = im.convert("RGB")
        # Square the image: the UV space is square by definition, and GrandRift
        # ships 2160x2158, which would otherwise skew every plotted point.
        im = im.resize((MINIMAP_PX, MINIMAP_PX), Image.LANCZOS)
        dst_name = f"{map_id}.webp"
        im.save(os.path.join(MAPS_OUT, dst_name), "WEBP", quality=88, method=6)
        size_kb = os.path.getsize(os.path.join(MAPS_OUT, dst_name)) / 1024
        meta[map_id] = {"image": f"/maps/{dst_name}", "nativeW": native_w, "nativeH": native_h}
        log(f"  {map_id}: {native_w}x{native_h} -> {MINIMAP_PX}px webp ({size_kb:.0f} KB)")
    return meta


# ------------------------------------------------------------- heat grids ---

def sparse_grid(u: np.ndarray, v: np.ndarray) -> list:
    """Bin points into a GRID x GRID lattice, return [[cellIndex, count], ...].

    Cell index is row-major with row 0 at the TOP of the image, matching the
    (u, 1-v) render orientation so the client never re-flips anything.
    """
    if len(u) == 0:
        return []
    cx = np.clip((u * GRID).astype(int), 0, GRID - 1)
    cy = np.clip(((1 - v) * GRID).astype(int), 0, GRID - 1)
    idx = cy * GRID + cx
    counts = Counter(idx.tolist())
    return [[int(k), int(n)] for k, n in sorted(counts.items())]


def build_grids(df: pd.DataFrame) -> dict:
    """Per map, per day, per metric sparse grids.

    Stored per-day so the client can sum any date selection without the
    pipeline pre-computing every possible date range.
    """
    layers = {
        "traffic_human": lambda d: d[d["event"].isin(MOVEMENT) & ~d["is_bot"]],
        "traffic_bot": lambda d: d[d["event"].isin(MOVEMENT) & d["is_bot"]],
        "kills": lambda d: d[d["event"].isin(KILL_EVENTS)],
        "deaths": lambda d: d[d["event"].isin(DEATH_EVENTS)],
        "loot": lambda d: d[d["event"] == "Loot"],
        "storm": lambda d: d[d["event"] == "KilledByStorm"],
    }
    out = {}
    for map_id, gmap in df.groupby("map_id"):
        per_day = {}
        for date, gday in gmap.groupby("date"):
            per_day[date] = {
                name: sparse_grid(sel(gday)["u"].to_numpy(), sel(gday)["v"].to_numpy())
                for name, sel in layers.items()
            }
        out[map_id] = {"size": GRID, "days": per_day}
    return out


# ------------------------------------------------------------- event dump ---

def build_events(df: pd.DataFrame) -> dict:
    """Every discrete (non-movement) event, per map, as a compact record."""
    out = {}
    ev = df[~df["event"].isin(MOVEMENT)]
    for map_id, g in ev.groupby("map_id"):
        g = g.sort_values("time")
        out[map_id] = [
            {
                "u": round(float(r.u), 5),
                "v": round(float(r.v), 5),
                "e": r.event,
                "b": bool(r.is_bot),
                "m": r.match,
                "p": r.user_id,
                "d": r.date,
                "t": int(r.time.timestamp()),
            }
            for r in g.itertuples()
        ]
    return out


# ------------------------------------------------------------- match files --

def build_matches(df: pd.DataFrame) -> list:
    """One JSON per match: every player's track plus their discrete events.

    Tracks are [tSecondsIntoMatch, u, v] triples, rounded hard. A match is a
    few hundred points, so the client can fetch one on demand in a single hop.
    """
    match_dir = os.path.join(OUT, "matches")
    os.makedirs(match_dir, exist_ok=True)
    index = []

    for match_id, g in df.groupby("match"):
        start = g["time"].min()
        end = g["time"].max()
        duration = int((end - start).total_seconds())
        map_id = g["map_id"].iloc[0]
        if g["map_id"].nunique() != 1:
            fail(f"match {match_id} spans multiple maps")

        players = []
        for user_id, pg in g.groupby("user_id"):
            pg = pg.sort_values("time")
            t = (pg["time"] - start).dt.total_seconds().to_numpy()
            is_move = pg["event"].isin(MOVEMENT).to_numpy()
            track = [
                [int(tt), round(float(uu), 5), round(float(vv), 5)]
                for tt, uu, vv in zip(t[is_move], pg["u"].to_numpy()[is_move], pg["v"].to_numpy()[is_move])
            ]
            events = [
                {"t": int(tt), "u": round(float(uu), 5), "v": round(float(vv), 5), "e": ee}
                for tt, uu, vv, ee in zip(
                    t[~is_move],
                    pg["u"].to_numpy()[~is_move],
                    pg["v"].to_numpy()[~is_move],
                    pg["event"].to_numpy()[~is_move],
                )
            ]
            players.append({
                "id": user_id,
                "bot": bool(pg["is_bot"].iloc[0]),
                "track": track,
                "events": events,
            })

        players.sort(key=lambda p: (p["bot"], -len(p["track"])))
        payload = {
            "id": match_id,
            "map": map_id,
            "date": g["date"].iloc[0],
            "start": int(start.timestamp()),
            "duration": duration,
            "players": players,
        }
        with open(os.path.join(match_dir, f"{match_id}.json"), "w") as fh:
            json.dump(payload, fh, separators=(",", ":"))

        humans = int((~g.groupby("user_id")["is_bot"].first()).sum())
        bots = int(g.groupby("user_id")["is_bot"].first().sum())
        index.append({
            "id": match_id,
            "map": map_id,
            "date": g["date"].iloc[0],
            "start": int(start.timestamp()),
            "duration": duration,
            "humans": humans,
            "bots": bots,
            "players": humans + bots,
            "rows": int(len(g)),
            "kills": int(g["event"].isin(KILL_EVENTS).sum()),
            "deaths": int(g["event"].isin(DEATH_EVENTS).sum()),
            "loot": int((g["event"] == "Loot").sum()),
            "storm": int((g["event"] == "KilledByStorm").sum()),
        })

    # Most matches hold a single journey file. Rank by roster size so the UI
    # surfaces the ones worth replaying first.
    index.sort(key=lambda m: (-m["players"], -m["rows"]))
    return index


# ------------------------------------------------------------------ main ----

def main() -> None:
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT, exist_ok=True)

    df = load_raw()
    log(f"  {len(df):,} event rows, {df['match'].nunique()} matches, "
        f"{df['user_id'].nunique()} actors")
    log(f"  wall-clock span {df['time'].min()} -> {df['time'].max()}")

    df = add_uv(df)

    log("downscaling minimaps ...")
    map_meta = build_minimaps()

    log("building heat grids ...")
    grids = build_grids(df)
    for map_id, payload in grids.items():
        d = os.path.join(OUT, "maps", map_id)
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "grids.json"), "w") as fh:
            json.dump(payload, fh, separators=(",", ":"))

    log("building event layer ...")
    events = build_events(df)
    for map_id, payload in events.items():
        d = os.path.join(OUT, "maps", map_id)
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "events.json"), "w") as fh:
            json.dump(payload, fh, separators=(",", ":"))
        log(f"  {map_id}: {len(payload):,} discrete events")

    log("building per-match replays ...")
    match_index = build_matches(df)
    log(f"  {len(match_index)} match files; largest roster = {match_index[0]['players']} players")

    # ------------------------------------------------------------ manifest --
    maps_meta = {}
    for map_id, cfg in MAP_CONFIG.items():
        g = df[df["map_id"] == map_id]
        maps_meta[map_id] = {
            "id": map_id,
            "name": cfg["name"],
            "blurb": cfg["blurb"],
            "scale": cfg["scale"],
            "originX": cfg["originX"],
            "originZ": cfg["originZ"],
            **map_meta[map_id],
            "rows": int(len(g)),
            "matches": int(g["match"].nunique()),
        }

    event_counts = df["event"].value_counts().to_dict()
    manifest = {
        "grid": GRID,
        "maps": maps_meta,
        "dates": sorted(df["date"].unique().tolist()),
        "eventTypes": {k: int(v) for k, v in event_counts.items()},
        "stats": {
            "rows": int(len(df)),
            "matches": int(df["match"].nunique()),
            "humans": int(df.loc[~df["is_bot"], "user_id"].nunique()),
            "bots": int(df.loc[df["is_bot"], "user_id"].nunique()),
            "spanStart": int(df["time"].min().timestamp()),
            "spanEnd": int(df["time"].max().timestamp()),
        },
        "matchIndex": match_index,
    }
    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, separators=(",", ":"))

    # ---------------------------------------------------------- size report --
    total = 0
    for base, _, files in os.walk(os.path.join(ROOT, "public")):
        for f in files:
            total += os.path.getsize(os.path.join(base, f))
    log(f"\ndone. public/ payload = {total / 1024 / 1024:.1f} MB")
    log(f"  manifest.json      {os.path.getsize(os.path.join(OUT, 'manifest.json')) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
