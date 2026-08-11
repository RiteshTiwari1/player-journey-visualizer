import type { LayerId, MapGrids, SparseGrid } from '../types'
import type { RGB } from './theme'

/** Sum the sparse per-day grids for the selected dates into one dense array. */
export function accumulate(
  grids: MapGrids,
  layer: LayerId,
  dates: string[],
): Float32Array {
  const n = grids.size * grids.size
  const out = new Float32Array(n)
  for (const date of dates) {
    const day = grids.days[date]
    if (!day) continue
    const cells: SparseGrid | undefined = day[layer]
    if (!cells) continue
    for (const [idx, count] of cells) out[idx] += count
  }
  return out
}

/** Total events in a dense grid. */
export function total(dense: Float32Array): number {
  let sum = 0
  for (let i = 0; i < dense.length; i++) sum += dense[i]
  return sum
}

/**
 * Upper bound for the colour ramp.
 *
 * A handful of cells (a loot room, a chokepoint) carry counts an order of
 * magnitude above everything else. Normalising against the true max would
 * flatten the whole map to near-black, so we clip at a high percentile and let
 * the outliers saturate.
 */
function rampMax(dense: Float32Array, percentile = 0.995): number {
  const nz: number[] = []
  for (let i = 0; i < dense.length; i++) if (dense[i] > 0) nz.push(dense[i])
  if (nz.length === 0) return 1
  nz.sort((a, b) => a - b)
  return Math.max(1, nz[Math.min(nz.length - 1, Math.floor(nz.length * percentile))])
}

/**
 * Box-blur the dense grid so discrete 5-second samples read as continuous
 * pressure rather than a dot screen. Separable, two passes, radius in cells.
 */
function blur(dense: Float32Array, size: number, radius: number): Float32Array {
  if (radius <= 0) return dense
  const tmp = new Float32Array(dense.length)
  const out = new Float32Array(dense.length)
  const span = radius * 2 + 1

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k
        if (xx < 0 || xx >= size) continue
        sum += dense[y * size + xx]
      }
      tmp[y * size + x] = sum / span
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k
        if (yy < 0 || yy >= size) continue
        sum += tmp[yy * size + x]
      }
      out[y * size + x] = sum / span
    }
  }
  return out
}

/**
 * Render one dense grid into a size x size canvas as a single-hue ramp.
 * The caller scales it up over the minimap with smoothing on.
 */
export function heatCanvas(
  dense: Float32Array,
  size: number,
  color: RGB,
  opts: { radius: number; intensity: number },
): HTMLCanvasElement {
  const smoothed = blur(dense, size, opts.radius)
  const max = rampMax(smoothed)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const data = img.data

  for (let i = 0; i < smoothed.length; i++) {
    const value = smoothed[i]
    if (value <= 0) continue
    // log compression: foot traffic is heavily long-tailed. The gamma pulls
    // the mid-range down so the minimap underneath stays readable instead of
    // disappearing under a wall of saturated colour.
    const t = Math.pow(Math.min(1, Math.log1p(value) / Math.log1p(max)), 1.35)
    // capped below 1: layers composite additively, and a fully opaque base
    // layer would swallow every marker drawn on top of it
    const alpha = Math.min(0.82, t * opts.intensity)
    const o = i * 4
    // only the very top of the ramp lifts toward white, so peaks read as peaks
    const lift = t * t * t * 0.5
    data[o] = color[0] + (255 - color[0]) * lift
    data[o + 1] = color[1] + (255 - color[1]) * lift
    data[o + 2] = color[2] + (255 - color[2]) * lift
    data[o + 3] = alpha * 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

/** Grow a binary mask by a disc of the given radius. */
function dilate(mask: Uint8Array, size: number, r: number): Uint8Array {
  const out = new Uint8Array(mask.length)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!mask[y * size + x]) continue
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue
          const yy = y + dy
          const xx = x + dx
          if (yy < 0 || yy >= size || xx < 0 || xx >= size) continue
          out[yy * size + xx] = 1
        }
      }
    }
  }
  return out
}

/** Shrink a binary mask by a disc of the given radius. */
function erode(mask: Uint8Array, size: number, r: number): Uint8Array {
  const out = new Uint8Array(mask.length)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let keep = 1
      for (let dy = -r; dy <= r && keep; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue
          const yy = y + dy
          const xx = x + dx
          // outside the image counts as empty, so the mask pulls back from edges
          if (yy < 0 || yy >= size || xx < 0 || xx >= size || !mask[yy * size + xx]) {
            keep = 0
            break
          }
        }
      }
      out[y * size + x] = keep
    }
  }
  return out
}

/** Closing radius, in grid cells, shared by the overlay and the headline
 *  statistic so the two can never describe different envelopes. */
const COLD_REACH = 5

/**
 * Cells inside the playable footprint that `subject` never entered.
 *
 * The telemetry carries no map-geometry channel, so "playable" has to be
 * inferred from where anyone actually went (`envelopeSrc` — normally human +
 * bot traffic, since bots patrol the walkable set too).
 *
 * The inference is a morphological CLOSING (dilate then erode by the same
 * radius), not a plain dilation. A plain dilation pushes the envelope `reach`
 * cells past the outermost footprints, which paints a false halo of "dead
 * ground" all the way around the coastline and badly inflates the total. A
 * closing fills interior gaps between travelled ground while leaving the outer
 * boundary roughly where the players themselves left it.
 *
 * Passing human-only traffic as `subject` then answers the question a level
 * designer actually asks: which reachable ground do real players never touch?
 */
export function coldZones(
  envelopeSrc: Float32Array,
  subject: Float32Array,
  size: number,
  reach = COLD_REACH,
): Float32Array {
  const reached = new Uint8Array(envelopeSrc.length)
  for (let i = 0; i < envelopeSrc.length; i++) if (envelopeSrc[i] > 0) reached[i] = 1

  const closed = erode(dilate(reached, size, reach), size, reach)

  const cold = new Float32Array(envelopeSrc.length)
  for (let i = 0; i < cold.length; i++) {
    // union with `reached` so ground someone genuinely stood on always counts
    // as playable, even if erosion trimmed it
    const playable = closed[i] || reached[i]
    if (playable && subject[i] <= 0) cold[i] = 1
  }
  return cold
}

/** Share of the reachable envelope that `subject` never set foot in.
 *
 *  `reach` MUST match the value the overlay is drawn with, or the headline
 *  percentage will describe a different envelope than the one on screen. */
export function coverage(
  envelopeSrc: Float32Array,
  subject: Float32Array,
  size: number,
  reach = COLD_REACH,
) {
  const cold = coldZones(envelopeSrc, subject, size, reach)
  let visited = 0
  let dead = 0
  for (let i = 0; i < subject.length; i++) {
    if (subject[i] > 0) visited++
    if (cold[i] > 0) dead++
  }
  const envelope = visited + dead
  return {
    visited,
    dead,
    envelope,
    deadPct: envelope > 0 ? (dead / envelope) * 100 : 0,
  }
}
