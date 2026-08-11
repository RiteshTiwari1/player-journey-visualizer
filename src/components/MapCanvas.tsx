import { useCallback, useEffect, useRef, useState } from 'react'
import type { MapEvent, Replay } from '../types'
import { COLORS, eventColor, rgba } from '../lib/theme'

export interface HeatLayer {
  canvas: HTMLCanvasElement
  opacity: number
}

export interface HoverInfo {
  /** index into the heat grid, row-major, row 0 at the top of the image */
  cell: number
}

interface Props {
  image: HTMLImageElement | null
  grid: number
  heat: HeatLayer[]
  events: MapEvent[]
  showEvents: boolean
  replay: Replay | null
  replayTime: number
  hiddenPlayers: Set<string>
  showBots: boolean
  /** draw each player's complete route, not just the part already played */
  showFullRoutes: boolean
  trailWindow: number
  onHover: (info: HoverInfo | null) => void
}

interface View {
  zoom: number
  x: number
  y: number
}

const MIN_ZOOM = 1
const MAX_ZOOM = 14

export default function MapCanvas({
  image,
  grid,
  heat,
  events,
  showEvents,
  replay,
  replayTime,
  hiddenPlayers,
  showBots,
  showFullRoutes,
  trailWindow,
  onHover,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)

  // ---- sizing -------------------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight })
    })
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  /** Side length in CSS px of the unit square at zoom 1, centred in the box. */
  const fit = Math.min(size.w, size.h)
  const baseX = (size.w - fit) / 2
  const baseY = (size.h - fit) / 2

  const toScreen = useCallback(
    (u: number, v: number): [number, number] => [
      baseX + (u * fit) * view.zoom + view.x,
      baseY + ((1 - v) * fit) * view.zoom + view.y,
    ],
    [baseX, baseY, fit, view],
  )

  // ---- interaction --------------------------------------------------------
  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      const rect = canvasRef.current!.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      setView((prev) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * (e.deltaY < 0 ? 1.16 : 1 / 1.16)))
        const k = next / prev.zoom
        // keep the point under the cursor pinned
        return {
          zoom: next,
          x: mx - k * (mx - prev.x),
          y: my - k * (my - prev.y),
        }
      })
    },
    [],
  )

  const onPointerDown = (e: React.PointerEvent) => {
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect()
    if (drag.current) {
      const d = drag.current
      setView((prev) => ({ ...prev, x: d.vx + (e.clientX - d.x), y: d.vy + (e.clientY - d.y) }))
      return
    }
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const u = (mx - view.x - baseX) / (fit * view.zoom)
    const v = 1 - (my - view.y - baseY) / (fit * view.zoom)
    if (u < 0 || u > 1 || v < 0 || v > 1) {
      onHover(null)
      return
    }
    const cx = Math.min(grid - 1, Math.floor(u * grid))
    const cy = Math.min(grid - 1, Math.floor((1 - v) * grid))
    onHover({ cell: cy * grid + cx })
  }

  const endDrag = (e: React.PointerEvent) => {
    if (drag.current) (e.target as Element).releasePointerCapture(e.pointerId)
    drag.current = null
  }

  const resetView = () => setView({ zoom: 1, x: 0, y: 0 })

  // ---- draw ---------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || size.w === 0) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = size.w * dpr
    canvas.height = size.h * dpr
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)

    const side = fit * view.zoom
    const ox = baseX + view.x
    const oy = baseY + view.y

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, size.w, size.h)
    ctx.clip()

    if (image) {
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(image, ox, oy, side, side)
      // knock the minimap back so data layers read as data, not as terrain
      ctx.fillStyle = 'rgba(6,8,12,0.38)'
      ctx.fillRect(ox, oy, side, side)
    }

    // heat layers, drawn with smoothing so 128px grids read as soft pressure
    ctx.globalCompositeOperation = 'lighter'
    for (const layer of heat) {
      ctx.globalAlpha = layer.opacity
      ctx.drawImage(layer.canvas, ox, oy, side, side)
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'

    // discrete event markers
    if (showEvents && !replay) {
      const r = Math.max(1.6, 2.1 * Math.sqrt(view.zoom))
      for (const ev of events) {
        if (ev.b && !showBots) continue
        const [sx, sy] = toScreen(ev.u, ev.v)
        if (sx < -20 || sy < -20 || sx > size.w + 20 || sy > size.h + 20) continue
        const c = eventColor(ev.e)
        ctx.beginPath()
        ctx.arc(sx, sy, r, 0, Math.PI * 2)
        ctx.fillStyle = rgba(c, 0.75)
        ctx.fill()
        if (view.zoom > 3) {
          ctx.lineWidth = 0.6
          ctx.strokeStyle = rgba([10, 12, 18], 0.8)
          ctx.stroke()
        }
      }
    }

    // replay: trails and live actors
    if (replay) {
      for (const p of replay.players) {
        if (hiddenPlayers.has(p.id)) continue
        if (p.bot && !showBots) continue
        const color = p.bot ? COLORS.bot : COLORS.human
        const pts = p.track
        if (pts.length === 0) continue

        // The route, faint. Normally only the part already played is drawn, so
        // the journey reveals itself as the match runs. With full routes on,
        // the whole path is laid down up front — the view a designer wants
        // when the question is "where did this player actually go?".
        ctx.beginPath()
        let started = false
        let lastIdx = -1
        for (let i = 0; i < pts.length; i++) {
          const played = pts[i][0] <= replayTime
          if (played) lastIdx = i
          else if (!showFullRoutes) break
          const [sx, sy] = toScreen(pts[i][1], pts[i][2])
          if (!started) {
            ctx.moveTo(sx, sy)
            started = true
          } else ctx.lineTo(sx, sy)
        }
        if (started) {
          const faint = showFullRoutes ? (p.bot ? 0.22 : 0.4) : p.bot ? 0.16 : 0.26
          ctx.strokeStyle = rgba(color, faint)
          ctx.lineWidth = p.bot ? 1 : 1.4
          ctx.lineJoin = 'round'
          ctx.stroke()
        }

        // recent segment, bright — this is what reads as "movement"
        ctx.beginPath()
        started = false
        for (let i = 0; i <= lastIdx; i++) {
          if (pts[i][0] < replayTime - trailWindow) continue
          const [sx, sy] = toScreen(pts[i][1], pts[i][2])
          if (!started) {
            ctx.moveTo(sx, sy)
            started = true
          } else ctx.lineTo(sx, sy)
        }
        if (started) {
          ctx.strokeStyle = rgba(color, p.bot ? 0.5 : 0.9)
          ctx.lineWidth = p.bot ? 1.4 : 2.2
          ctx.lineCap = 'round'
          ctx.stroke()
        }

        // current position
        if (lastIdx >= 0) {
          const [sx, sy] = toScreen(pts[lastIdx][1], pts[lastIdx][2])
          const rr = p.bot ? 3 : 4.6
          ctx.beginPath()
          ctx.arc(sx, sy, rr, 0, Math.PI * 2)
          ctx.fillStyle = rgba(color, 1)
          ctx.fill()
          if (!p.bot) {
            ctx.beginPath()
            ctx.arc(sx, sy, rr + 3, 0, Math.PI * 2)
            ctx.strokeStyle = rgba(color, 0.55)
            ctx.lineWidth = 1.4
            ctx.stroke()
          }
        }

        // events that have already fired, with a brief flash as they land
        for (const ev of p.events) {
          if (ev.t > replayTime) continue
          const age = replayTime - ev.t
          const [sx, sy] = toScreen(ev.u, ev.v)
          const c = eventColor(ev.e)
          const fresh = Math.max(0, 1 - age / 6)
          ctx.beginPath()
          ctx.arc(sx, sy, 3 + fresh * 9, 0, Math.PI * 2)
          ctx.fillStyle = rgba(c, 0.28 + fresh * 0.5)
          ctx.fill()
          if (fresh > 0) {
            ctx.beginPath()
            ctx.arc(sx, sy, 4 + fresh * 16, 0, Math.PI * 2)
            ctx.strokeStyle = rgba(c, fresh * 0.7)
            ctx.lineWidth = 1.6
            ctx.stroke()
          }
        }
      }
    }

    // map border
    ctx.strokeStyle = 'rgba(255,255,255,0.09)'
    ctx.lineWidth = 1
    ctx.strokeRect(ox, oy, side, side)
    ctx.restore()
  }, [
    image, size, view, heat, events, showEvents, replay, replayTime,
    hiddenPlayers, showBots, showFullRoutes, trailWindow, fit, baseX, baseY, toScreen,
  ])

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        style={{ width: size.w, height: size.h, cursor: drag.current ? 'grabbing' : 'crosshair' }}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={(e) => {
          endDrag(e)
          onHover(null)
        }}
        onDoubleClick={resetView}
      />
      <div className="canvas-controls">
        <button onClick={() => setView((v) => ({ ...v, zoom: Math.min(MAX_ZOOM, v.zoom * 1.4) }))}>+</button>
        <button onClick={() => setView((v) => ({ ...v, zoom: Math.max(MIN_ZOOM, v.zoom / 1.4) }))}>−</button>
        <button onClick={resetView} title="Reset view">⤢</button>
      </div>
      <div className="canvas-zoom">{view.zoom.toFixed(1)}×</div>
    </div>
  )
}
