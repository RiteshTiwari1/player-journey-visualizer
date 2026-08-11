import type { LayerId, MapId } from '../types'
import { LAYERS } from './theme'

/**
 * The whole UI state lives in the URL hash, so any view a designer lands on is
 * a link they can paste to a teammate. Kept terse on purpose — these URLs get
 * shared in Slack.
 */
interface UrlState {
  map?: MapId
  mode?: 'explore' | 'replay'
  match?: string
  /** playhead position, seconds into the match */
  t?: number
  dates?: string[]
  layers?: Record<LayerId, boolean>
  cold?: boolean
  pins?: boolean
  bots?: boolean
  routes?: boolean
}

const LAYER_KEYS = LAYERS.map((l) => l.id)

export function parseHash(): UrlState {
  const raw = window.location.hash.replace(/^#/, '')
  if (!raw) return {}
  const q = new URLSearchParams(raw)
  const out: UrlState = {}

  const map = q.get('map')
  if (map === 'AmbroseValley' || map === 'GrandRift' || map === 'Lockdown') out.map = map

  const mode = q.get('mode')
  if (mode === 'explore' || mode === 'replay') out.mode = mode

  const match = q.get('match')
  if (match) out.match = match

  const t = Number(q.get('t'))
  if (Number.isFinite(t) && t > 0) out.t = t

  const dates = q.get('dates')
  if (dates) out.dates = dates.split(',').filter(Boolean)

  const layers = q.get('layers')
  if (layers !== null) {
    const on = new Set(layers.split(',').filter(Boolean))
    out.layers = Object.fromEntries(
      LAYER_KEYS.map((k) => [k, on.has(k)]),
    ) as Record<LayerId, boolean>
  }

  if (q.has('cold')) out.cold = q.get('cold') === '1'
  if (q.has('pins')) out.pins = q.get('pins') === '1'
  if (q.has('bots')) out.bots = q.get('bots') === '1'
  if (q.has('routes')) out.routes = q.get('routes') === '1'
  return out
}

export function writeHash(
  s: Required<Omit<UrlState, 'match' | 't'>> & { match: string | null; t: number },
) {
  const q = new URLSearchParams()
  q.set('map', s.map)
  q.set('mode', s.mode)
  if (s.mode === 'replay' && s.match) {
    q.set('match', s.match)
    if (s.t > 0) q.set('t', String(Math.round(s.t)))
    q.set('routes', s.routes ? '1' : '0')
  }
  q.set('dates', s.dates.join(','))
  q.set('layers', LAYER_KEYS.filter((k) => s.layers[k]).join(','))
  q.set('cold', s.cold ? '1' : '0')
  q.set('pins', s.pins ? '1' : '0')
  q.set('bots', s.bots ? '1' : '0')
  const next = `#${q.toString()}`
  if (next !== window.location.hash) {
    window.history.replaceState(null, '', next)
  }
}
