import type { LayerId } from '../types'

/** One hue per concept, reused everywhere: heat ramp, marker, legend swatch,
 *  sidebar accent. A designer should be able to learn the colour once. */
export const COLORS = {
  human: [56, 214, 255] as RGB,
  bot: [255, 176, 46] as RGB,
  kill: [255, 71, 71] as RGB,
  death: [190, 108, 255] as RGB,
  loot: [80, 227, 148] as RGB,
  storm: [126, 178, 255] as RGB,
  cold: [255, 92, 143] as RGB,
}

export type RGB = [number, number, number]

interface LayerDef {
  id: LayerId
  label: string
  hint: string
  color: RGB
  /** which raw telemetry events feed this layer, for the legend */
  events: string[]
}

export const LAYERS: LayerDef[] = [
  {
    id: 'traffic_human',
    label: 'Human traffic',
    hint: 'Where real players actually walk',
    color: COLORS.human,
    events: ['Position'],
  },
  {
    id: 'traffic_bot',
    label: 'Bot traffic',
    hint: 'Where AI opponents patrol',
    color: COLORS.bot,
    events: ['BotPosition'],
  },
  {
    id: 'kills',
    label: 'Kill zones',
    hint: 'Where a kill was scored',
    color: COLORS.kill,
    events: ['Kill', 'BotKill'],
  },
  {
    id: 'deaths',
    label: 'Death zones',
    hint: 'Where someone went down',
    color: COLORS.death,
    events: ['Killed', 'BotKilled', 'KilledByStorm'],
  },
  {
    id: 'loot',
    label: 'Loot pickups',
    hint: 'Where items get collected',
    color: COLORS.loot,
    events: ['Loot'],
  },
  {
    id: 'storm',
    label: 'Storm deaths',
    hint: 'Caught by the closing zone',
    color: COLORS.storm,
    events: ['KilledByStorm'],
  },
]

/** Marker colour for a discrete event, by its raw telemetry name. */
export function eventColor(name: string): RGB {
  if (name === 'Kill' || name === 'BotKill') return COLORS.kill
  if (name === 'KilledByStorm') return COLORS.storm
  if (name === 'Killed' || name === 'BotKilled') return COLORS.death
  if (name === 'Loot') return COLORS.loot
  return [200, 200, 200]
}

export function rgba(c: RGB, a: number): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`
}

/** Human-readable label for a raw event name. */
export const EVENT_LABEL: Record<string, string> = {
  Position: 'Human position',
  BotPosition: 'Bot position',
  Kill: 'Killed a player',
  Killed: 'Killed by a player',
  BotKill: 'Killed a bot',
  BotKilled: 'Killed by a bot',
  KilledByStorm: 'Killed by storm',
  Loot: 'Looted an item',
}
