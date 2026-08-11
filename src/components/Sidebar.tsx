import type { LayerId, Manifest } from '../types'
import { LAYERS, rgba } from '../lib/theme'
import { dayLabel } from '../lib/format'

interface Props {
  manifest: Manifest
  dates: Set<string>
  onToggleDate: (d: string) => void
  onAllDates: () => void
  layers: Record<LayerId, boolean>
  onToggleLayer: (id: LayerId) => void
  intensity: number
  onIntensity: (v: number) => void
  radius: number
  onRadius: (v: number) => void
  showCold: boolean
  onShowCold: (v: boolean) => void
  showBots: boolean
  onShowBots: (v: boolean) => void
  showEvents: boolean
  onShowEvents: (v: boolean) => void
  layerTotals: Record<LayerId, number>
  replayMode: boolean
}

export default function Sidebar(props: Props) {
  const {
    manifest, dates, onToggleDate, onAllDates, layers, onToggleLayer,
    intensity, onIntensity, radius, onRadius, showCold, onShowCold,
    showBots, onShowBots, showEvents, onShowEvents, layerTotals, replayMode,
  } = props

  return (
    <aside className="sidebar">
      <section>
        <h3>Dates</h3>
        <div className="chips">
          {manifest.dates.map((d) => (
            <button
              key={d}
              className={`chip ${dates.has(d) ? 'on' : ''}`}
              onClick={() => onToggleDate(d)}
            >
              {dayLabel(d)}
            </button>
          ))}
          <button className="chip ghost" onClick={onAllDates}>
            All
          </button>
        </div>
        {dates.size === 0 && <p className="warn">No dates selected — nothing to draw.</p>}
      </section>

      <section>
        <h3>Layers</h3>
        <ul className="layers">
          {LAYERS.map((l) => (
            <li key={l.id}>
              <label className={layers[l.id] ? 'on' : ''}>
                <input
                  type="checkbox"
                  checked={layers[l.id]}
                  onChange={() => onToggleLayer(l.id)}
                />
                <span className="swatch" style={{ background: rgba(l.color, 0.95) }} />
                <span className="layer-text">
                  <strong>{l.label}</strong>
                  <em>{l.hint}</em>
                </span>
                <span className="count">{layerTotals[l.id]?.toLocaleString() ?? 0}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>Heatmap</h3>
        <label className="slider">
          <span>Intensity</span>
          <input
            type="range" min={0.2} max={3} step={0.05}
            value={intensity}
            onChange={(e) => onIntensity(Number(e.target.value))}
          />
        </label>
        <label className="slider">
          <span>Smoothing</span>
          <input
            type="range" min={0} max={5} step={1}
            value={radius}
            onChange={(e) => onRadius(Number(e.target.value))}
          />
        </label>
      </section>

      <section>
        <h3>Overlays</h3>
        <label className="toggle">
          <input type="checkbox" checked={showCold} onChange={(e) => onShowCold(e.target.checked)} />
          <span>Dead space</span>
          <em>Reachable ground no human ever entered</em>
        </label>
        <label className="toggle">
          <input
            type="checkbox" checked={showEvents} disabled={replayMode}
            onChange={(e) => onShowEvents(e.target.checked)}
          />
          <span>Event pins</span>
          <em>Individual kills, deaths and pickups</em>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={showBots} onChange={(e) => onShowBots(e.target.checked)} />
          <span>Include bots</span>
          <em>Hide to see human behaviour alone</em>
        </label>
      </section>
    </aside>
  )
}
