import type { MapMeta } from '../types'

/** Centre of a heat-grid cell in UV space. */
function cellToUV(cell: number, grid: number): [number, number] {
  const cx = cell % grid
  const cy = Math.floor(cell / grid)
  return [(cx + 0.5) / grid, 1 - (cy + 0.5) / grid]
}

/**
 * UV back to game-world coordinates — the inverse of the pipeline's mapping.
 * Level designers work in world units, so every readout in the UI reports
 * world X/Z rather than pixels.
 */
function uvToWorld(u: number, v: number, map: MapMeta): [number, number] {
  return [u * map.scale + map.originX, v * map.scale + map.originZ]
}

export function cellToWorld(cell: number, grid: number, map: MapMeta): [number, number] {
  const [u, v] = cellToUV(cell, grid)
  return uvToWorld(u, v, map)
}

/** The N highest-count cells in a dense grid. */
export function topCells(dense: Float32Array, n: number): { cell: number; count: number }[] {
  const out: { cell: number; count: number }[] = []
  for (let i = 0; i < dense.length; i++) {
    if (dense[i] > 0) out.push({ cell: i, count: dense[i] })
  }
  out.sort((a, b) => b.count - a.count)
  return out.slice(0, n)
}
