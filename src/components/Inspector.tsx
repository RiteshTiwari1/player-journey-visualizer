import type { LayerId, MapMeta } from '../types'
import { LAYERS, rgba, COLORS } from '../lib/theme'
import { cellToWorld } from '../lib/geo'

interface Props {
  map: MapMeta
  grid: number
  hoverCell: number | null
  cellCounts: Record<LayerId, number> | null
  coverage: { visited: number; dead: number; envelope: number; deadPct: number }
  hotspots: { cell: number; count: number }[]
  totals: Record<LayerId, number>
}

export default function Inspector({
  map, grid, hoverCell, cellCounts, coverage, hotspots, totals,
}: Props) {
  const lethality =
    totals.loot > 0 ? ((totals.deaths / totals.loot) * 100).toFixed(1) : '—'

  return (
    <aside className="inspector">
      <section>
        <h3>{map.name}</h3>
        <p className="blurb">{map.blurb}</p>
        <div className="kv">
          <div><span>World span</span><b>{map.scale} u²</b></div>
          <div><span>Origin</span><b>{map.originX}, {map.originZ}</b></div>
          <div><span>Matches</span><b>{map.matches}</b></div>
          <div><span>Rows</span><b>{map.rows.toLocaleString()}</b></div>
        </div>
      </section>

      <section>
        <h3>Coverage</h3>
        <div className="coverage-bar">
          <div
            className="fill"
            style={{
              width: `${100 - coverage.deadPct}%`,
              background: rgba(COLORS.human, 0.75),
            }}
          />
        </div>
        <p className="stat-line">
          <b style={{ color: rgba(COLORS.cold, 1) }}>{coverage.deadPct.toFixed(1)}%</b> of
          reachable ground saw <b>zero</b> human footfall
        </p>
        <p className="muted small">
          {coverage.dead.toLocaleString()} dead cells of {coverage.envelope.toLocaleString()} in
          the walkable envelope. Turn on <em>Dead space</em> to see where.
        </p>
        <p className="stat-line">
          Deaths per 100 pickups: <b>{lethality}</b>
        </p>
      </section>

      <section>
        <h3>Under cursor</h3>
        {hoverCell === null || !cellCounts ? (
          <p className="muted">Hover the map to inspect a cell.</p>
        ) : (
          <>
            <p className="world-coord">
              {(() => {
                const [wx, wz] = cellToWorld(hoverCell, grid, map)
                return `X ${wx.toFixed(0)}   Z ${wz.toFixed(0)}`
              })()}
            </p>
            <ul className="cell-counts">
              {LAYERS.map((l) => (
                <li key={l.id}>
                  <span className="swatch sm" style={{ background: rgba(l.color, 0.95) }} />
                  {l.label}
                  <b>{cellCounts[l.id] ?? 0}</b>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section>
        <h3>Busiest ground</h3>
        {hotspots.length === 0 ? (
          <p className="muted">No traffic in the current selection.</p>
        ) : (
          <ol className="hotspots">
            {hotspots.map((h, i) => {
              const [wx, wz] = cellToWorld(h.cell, grid, map)
              return (
                <li key={h.cell}>
                  <span className="rank">{i + 1}</span>
                  <span className="coord">X {wx.toFixed(0)}, Z {wz.toFixed(0)}</span>
                  <b>{h.count.toLocaleString()}</b>
                </li>
              )
            })}
          </ol>
        )}
      </section>
    </aside>
  )
}
