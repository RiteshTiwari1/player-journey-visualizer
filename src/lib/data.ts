import type { Manifest, MapEvent, MapGrids, MapId, Replay } from '../types'

const cache = new Map<string, Promise<unknown>>()

function fetchJSON<T>(url: string): Promise<T> {
  let hit = cache.get(url) as Promise<T> | undefined
  if (!hit) {
    hit = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${r.status} while loading ${url}`)
      return r.json() as Promise<T>
    })
    cache.set(url, hit)
  }
  return hit
}

export const loadManifest = () => fetchJSON<Manifest>('/data/manifest.json')

export const loadGrids = (map: MapId) =>
  fetchJSON<MapGrids>(`/data/maps/${map}/grids.json`)

export const loadEvents = (map: MapId) =>
  fetchJSON<MapEvent[]>(`/data/maps/${map}/events.json`)

export const loadReplay = (matchId: string) =>
  fetchJSON<Replay>(`/data/matches/${matchId}.json`)

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`could not load ${src}`))
    img.src = src
  })
}
