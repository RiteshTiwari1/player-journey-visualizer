import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  LayerId, Manifest, MapEvent, MapGrids, MapId, Replay,
} from './types'
import { LAYERS, COLORS } from './lib/theme'
import { accumulate, coldZones, coverage, heatCanvas, total } from './lib/heat'
import { topCells } from './lib/geo'
import { loadEvents, loadGrids, loadImage, loadManifest, loadReplay } from './lib/data'
import { compact } from './lib/format'
import { parseHash, writeHash } from './lib/urlState'
import MapCanvas, { type HeatLayer, type HoverInfo } from './components/MapCanvas'
import Sidebar from './components/Sidebar'
import Inspector from './components/Inspector'
import ReplayPanel from './components/ReplayPanel'
import Timeline from './components/Timeline'

type Mode = 'explore' | 'replay'

const DEFAULT_LAYERS: Record<LayerId, boolean> = {
  traffic_human: true,
  traffic_bot: false,
  kills: true,
  deaths: false,
  loot: false,
  storm: false,
}

const TRAIL_WINDOW = 30 // seconds of bright trail behind each actor

export default function App() {
  const boot = useRef(parseHash()).current

  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [mapId, setMapId] = useState<MapId>(boot.map ?? 'AmbroseValley')
  const [dates, setDates] = useState<Set<string>>(new Set(boot.dates ?? []))
  const [mode, setMode] = useState<Mode>(boot.mode ?? 'explore')

  const [layers, setLayers] = useState(boot.layers ?? DEFAULT_LAYERS)
  const [intensity, setIntensity] = useState(0.95)
  const [radius, setRadius] = useState(2)
  const [showCold, setShowCold] = useState(boot.cold ?? false)
  const [showEvents, setShowEvents] = useState(boot.pins ?? false)
  const [showBots, setShowBots] = useState(boot.bots ?? true)
  const [showRoutes, setShowRoutes] = useState(boot.routes ?? false)

  const [grids, setGrids] = useState<MapGrids | null>(null)
  const [events, setEvents] = useState<MapEvent[]>([])
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [hover, setHover] = useState<HoverInfo | null>(null)

  const [matchId, setMatchId] = useState<string | null>(boot.match ?? null)
  const [replay, setReplay] = useState<Replay | null>(null)
  const [replayLoading, setReplayLoading] = useState(false)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(4)
  const [hiddenPlayers, setHiddenPlayers] = useState<Set<string>>(new Set())
  const timeRef = useRef(0)
  const bootTimeUsed = useRef(false)

  // ---- bootstrap ----------------------------------------------------------
  useEffect(() => {
    loadManifest()
      .then((m) => {
        setManifest(m)
        // a link may pin a date subset; otherwise start with everything on
        setDates((prev) => (prev.size > 0 ? prev : new Set(m.dates)))
      })
      .catch((e) => setError(String(e)))
  }, [])

  // Keep the address bar in step so the current view is always shareable.
  const syncHash = useCallback(
    (t: number) => {
      if (!manifest) return
      writeHash({
        map: mapId,
        mode,
        match: matchId,
        t,
        dates: manifest.dates.filter((d) => dates.has(d)),
        layers,
        cold: showCold,
        pins: showEvents,
        bots: showBots,
        routes: showRoutes,
      })
    },
    [manifest, mapId, mode, matchId, dates, layers, showCold, showEvents, showBots, showRoutes],
  )

  // Structural changes always land in the URL — including mid-playback.
  // (Gating the whole writer on `playing` froze the hash: switch away from
  // Replay while a match was running and the URL kept claiming mode=replay.)
  useEffect(() => {
    syncHash(timeRef.current)
  }, [syncHash])

  // The playhead only lands when paused. Rewriting it every animation frame
  // would be 60 history entries a second for no benefit.
  useEffect(() => {
    if (!playing) syncHash(time)
  }, [playing, time, syncHash])

  // Leaving Replay stops the clock. Otherwise the animation loop keeps
  // redrawing a replay nobody is looking at.
  useEffect(() => {
    if (mode !== 'replay') setPlaying(false)
  }, [mode])

  // Adopt a hash pasted into the address bar of an already-open tab. Without
  // this, a shared link only works for people who don't have the tool open —
  // the browser treats a hash-only change as same-document and never reloads.
  // Our own writes use replaceState, which does not fire hashchange, so there
  // is no feedback loop here.
  useEffect(() => {
    const onHashChange = () => {
      const s = parseHash()
      if (s.map) setMapId(s.map)
      if (s.mode) setMode(s.mode)
      if (s.dates) setDates(new Set(s.dates))
      if (s.layers) setLayers(s.layers)
      if (s.cold !== undefined) setShowCold(s.cold)
      if (s.pins !== undefined) setShowEvents(s.pins)
      if (s.bots !== undefined) setShowBots(s.bots)
      if (s.routes !== undefined) setShowRoutes(s.routes)
      if (s.match) setMatchId(s.match)
      if (s.t !== undefined) {
        timeRef.current = s.t
        setTime(s.t)
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // ---- per-map assets -----------------------------------------------------
  useEffect(() => {
    if (!manifest) return
    let alive = true
    setGrids(null)
    setImage(null)
    Promise.all([
      loadGrids(mapId),
      loadEvents(mapId),
      loadImage(manifest.maps[mapId].image),
    ])
      .then(([g, e, img]) => {
        if (!alive) return
        setGrids(g)
        setEvents(e)
        setImage(img)
      })
      .catch((e) => setError(String(e)))
    return () => {
      alive = false
    }
  }, [manifest, mapId])

  const activeDates = useMemo(
    () => (manifest ? manifest.dates.filter((d) => dates.has(d)) : []),
    [manifest, dates],
  )

  // ---- dense grids --------------------------------------------------------
  const dense = useMemo(() => {
    if (!grids) return null
    const out = {} as Record<LayerId, Float32Array>
    for (const l of LAYERS) out[l.id] = accumulate(grids, l.id, activeDates)
    return out
  }, [grids, activeDates])

  const layerTotals = useMemo(() => {
    const out = {} as Record<LayerId, number>
    for (const l of LAYERS) out[l.id] = dense ? total(dense[l.id]) : 0
    return out
  }, [dense])

  // ---- heat rendering -----------------------------------------------------
  const heat: HeatLayer[] = useMemo(() => {
    if (!dense || !grids) return []
    const dim = mode === 'replay' ? 0.35 : 1
    const out: HeatLayer[] = []
    for (const l of LAYERS) {
      if (!layers[l.id]) continue
      if (l.id === 'traffic_bot' && !showBots) continue
      out.push({
        canvas: heatCanvas(dense[l.id], grids.size, l.color, { radius, intensity }),
        opacity: dim,
      })
    }
    if (showCold) {
      const envelopeSrc = new Float32Array(dense.traffic_human.length)
      for (let i = 0; i < envelopeSrc.length; i++) {
        envelopeSrc[i] = dense.traffic_human[i] + dense.traffic_bot[i]
      }
      const cold = coldZones(envelopeSrc, dense.traffic_human, grids.size)
      out.push({
        canvas: heatCanvas(cold, grids.size, COLORS.cold, { radius: 0, intensity: 0.5 }),
        opacity: dim * 0.85,
      })
    }
    return out
  }, [dense, grids, layers, intensity, radius, showCold, showBots, mode])

  const cov = useMemo(() => {
    if (!dense || !grids) return { visited: 0, dead: 0, envelope: 0, deadPct: 0 }
    const envelopeSrc = new Float32Array(dense.traffic_human.length)
    for (let i = 0; i < envelopeSrc.length; i++) {
      envelopeSrc[i] = dense.traffic_human[i] + dense.traffic_bot[i]
    }
    return coverage(envelopeSrc, dense.traffic_human, grids.size)
  }, [dense, grids])

  const hotspots = useMemo(
    () => (dense ? topCells(dense.traffic_human, 6) : []),
    [dense],
  )

  // ---- event pins ---------------------------------------------------------
  const enabledEventNames = useMemo(() => {
    const s = new Set<string>()
    for (const l of LAYERS) {
      if (!layers[l.id]) continue
      for (const e of l.events) {
        if (e !== 'Position' && e !== 'BotPosition') s.add(e)
      }
    }
    return s
  }, [layers])

  const visibleEvents = useMemo(() => {
    if (!showEvents) return []
    return events.filter(
      (e) => dates.has(e.d) && enabledEventNames.has(e.e) && (showBots || !e.b),
    )
  }, [events, dates, enabledEventNames, showEvents, showBots])

  // ---- match selection ----------------------------------------------------
  const matchesHere = useMemo(() => {
    if (!manifest) return []
    return manifest.matchIndex.filter((m) => m.map === mapId && dates.has(m.date))
  }, [manifest, mapId, dates])

  useEffect(() => {
    // Wait for the index. Running early would null out a deep-linked match
    // before its replay has a chance to load.
    if (!manifest || mode !== 'replay') return
    if (matchId && matchesHere.some((m) => m.id === matchId)) return
    setMatchId(matchesHere[0]?.id ?? null)
  }, [manifest, mode, matchesHere, matchId])

  useEffect(() => {
    if (!matchId || mode !== 'replay') return
    let alive = true
    setReplayLoading(true)
    setPlaying(false)
    loadReplay(matchId)
      .then((r) => {
        if (!alive) return
        setReplay(r)
        setHiddenPlayers(new Set())
        // a shared link can point at a moment; honour it once, then behave
        // normally for every match picked afterwards
        const seek = !bootTimeUsed.current && boot.t ? Math.min(boot.t, r.duration) : 0
        bootTimeUsed.current = true
        setTime(seek)
        timeRef.current = seek
        setReplayLoading(false)
        // picking a match means you want to watch it — don't make them hunt
        // for the play button. A deep link to a timestamp is the exception:
        // that person wants to look at that exact moment.
        setPlaying(seek === 0)
      })
      .catch((e) => {
        setError(String(e))
        setReplayLoading(false)
      })
    return () => {
      alive = false
    }
  }, [matchId, mode])

  // ---- playback -----------------------------------------------------------
  useEffect(() => {
    timeRef.current = time
  }, [time])

  useEffect(() => {
    if (!playing || !replay) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      // Browsers stop firing rAF in a background tab. On return the first
      // frame carries the whole elapsed wall time, which would fling the
      // playhead to the end of the match — so cap the step.
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      const next = timeRef.current + dt * speed
      if (next >= replay.duration) {
        timeRef.current = replay.duration
        setTime(replay.duration)
        setPlaying(false)
        return
      }
      timeRef.current = next
      setTime(next)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, replay, speed])

  // ---- handlers -----------------------------------------------------------
  const toggleDate = useCallback((d: string) => {
    setDates((prev) => {
      const next = new Set(prev)
      if (next.has(d)) next.delete(d)
      else next.add(d)
      return next
    })
  }, [])

  const togglePlayer = useCallback((id: string) => {
    setHiddenPlayers((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const soloPlayer = useCallback(
    (id: string) => {
      if (!replay) return
      const others = replay.players.map((p) => p.id).filter((p) => p !== id)
      setHiddenPlayers((prev) => (prev.size === others.length ? new Set() : new Set(others)))
    },
    [replay],
  )

  const cellCounts = useMemo(() => {
    if (!dense || !hover) return null
    const out = {} as Record<LayerId, number>
    for (const l of LAYERS) out[l.id] = dense[l.id][hover.cell] ?? 0
    return out
  }, [dense, hover])

  // ---- render -------------------------------------------------------------
  if (error) {
    return (
      <div className="boot error">
        <h1>Could not load telemetry</h1>
        <p>{error}</p>
        <p className="muted">
          Run <code>npm run data</code> to rebuild <code>public/data</code> from
          the raw parquet files.
        </p>
      </div>
    )
  }

  if (!manifest) {
    return (
      <div className="boot">
        <div className="spinner" />
        <p>Loading telemetry…</p>
      </div>
    )
  }

  const map = manifest.maps[mapId]

  return (
    <div className="app">
      <header>
        <div className="brand">
          <h1>PLAYER JOURNEY</h1>
          <span>Telemetry Visualizer</span>
        </div>

        <nav className="maps">
          {(Object.keys(manifest.maps) as MapId[]).map((id) => (
            <button
              key={id}
              className={id === mapId ? 'on' : ''}
              onClick={() => setMapId(id)}
            >
              {manifest.maps[id].name}
              <em>{compact(manifest.maps[id].rows)}</em>
            </button>
          ))}
        </nav>

        <div className="modes">
          <button className={mode === 'explore' ? 'on' : ''} onClick={() => setMode('explore')}>
            Explore
          </button>
          <button className={mode === 'replay' ? 'on' : ''} onClick={() => setMode('replay')}>
            Replay
          </button>
        </div>

        <div className="global-stats">
          <div><b>{compact(manifest.stats.rows)}</b><span>events</span></div>
          <div><b>{manifest.stats.matches}</b><span>matches</span></div>
          <div><b>{manifest.stats.humans}</b><span>humans</span></div>
          <div><b>{manifest.stats.bots}</b><span>bots</span></div>
        </div>
      </header>

      <main>
        <Sidebar
          manifest={manifest}
          dates={dates}
          onToggleDate={toggleDate}
          onAllDates={() => setDates(new Set(manifest.dates))}
          layers={layers}
          onToggleLayer={(id) => setLayers((p) => ({ ...p, [id]: !p[id] }))}
          intensity={intensity}
          onIntensity={setIntensity}
          radius={radius}
          onRadius={setRadius}
          showCold={showCold}
          onShowCold={setShowCold}
          showBots={showBots}
          onShowBots={setShowBots}
          showEvents={showEvents}
          onShowEvents={setShowEvents}
          layerTotals={layerTotals}
          replayMode={mode === 'replay'}
        />

        <div className="stage">
          <MapCanvas
            image={image}
            grid={manifest.grid}
            heat={heat}
            events={visibleEvents}
            showEvents={showEvents}
            replay={mode === 'replay' ? replay : null}
            replayTime={time}
            hiddenPlayers={hiddenPlayers}
            showBots={showBots}
            showFullRoutes={showRoutes}
            trailWindow={TRAIL_WINDOW}
            onHover={setHover}
          />
          {mode === 'explore' && heat.length === 0 && visibleEvents.length === 0 && (
            <div className="empty-hint">
              <strong>No data layers on</strong>
              <span>
                Pick a layer on the left, or switch on <em>Dead space</em>, to
                see something here.
              </span>
            </div>
          )}
          {mode === 'replay' && replay && (
            <Timeline
              replay={replay}
              time={time}
              playing={playing}
              speed={speed}
              onTime={(t) => {
                timeRef.current = t
                setTime(t)
              }}
              onPlaying={setPlaying}
              onSpeed={setSpeed}
              fullRoutes={showRoutes}
              onFullRoutes={setShowRoutes}
            />
          )}
        </div>

        {mode === 'explore' ? (
          <Inspector
            map={map}
            grid={manifest.grid}
            hoverCell={hover?.cell ?? null}
            cellCounts={cellCounts}
            coverage={cov}
            hotspots={hotspots}
            totals={layerTotals}
          />
        ) : (
          <ReplayPanel
            matches={matchesHere}
            selected={matchId}
            onSelect={setMatchId}
            replay={replay}
            loading={replayLoading}
            hiddenPlayers={hiddenPlayers}
            onTogglePlayer={togglePlayer}
            onSoloPlayer={soloPlayer}
            time={time}
          />
        )}
      </main>
    </div>
  )
}
