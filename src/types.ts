/** Shapes emitted by pipeline/build_data.py. Kept in sync by hand — the
 *  pipeline is the source of truth. */

export type MapId = 'AmbroseValley' | 'GrandRift' | 'Lockdown'

export type LayerId =
  | 'traffic_human'
  | 'traffic_bot'
  | 'kills'
  | 'deaths'
  | 'loot'
  | 'storm'

export interface MapMeta {
  id: MapId
  name: string
  blurb: string
  scale: number
  originX: number
  originZ: number
  image: string
  nativeW: number
  nativeH: number
  rows: number
  matches: number
}

export interface MatchSummary {
  id: string
  map: MapId
  date: string
  start: number
  duration: number
  humans: number
  bots: number
  players: number
  rows: number
  kills: number
  deaths: number
  loot: number
  storm: number
}

export interface Manifest {
  grid: number
  maps: Record<MapId, MapMeta>
  dates: string[]
  eventTypes: Record<string, number>
  stats: {
    rows: number
    matches: number
    humans: number
    bots: number
    spanStart: number
    spanEnd: number
  }
  matchIndex: MatchSummary[]
}

/** [cellIndex, count] pairs, row-major, row 0 at the top of the image. */
export type SparseGrid = [number, number][]

export interface MapGrids {
  size: number
  days: Record<string, Record<LayerId, SparseGrid>>
}

export interface MapEvent {
  u: number
  v: number
  /** raw event name straight from the telemetry */
  e: string
  /** actor is a bot */
  b: boolean
  m: string
  p: string
  d: string
  t: number
}

export interface ReplayPlayer {
  id: string
  bot: boolean
  /** [secondsIntoMatch, u, v] */
  track: [number, number, number][]
  events: { t: number; u: number; v: number; e: string }[]
}

export interface Replay {
  id: string
  map: MapId
  date: string
  start: number
  duration: number
  players: ReplayPlayer[]
}
