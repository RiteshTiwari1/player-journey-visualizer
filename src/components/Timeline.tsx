import type { Replay } from '../types'
import { clock } from '../lib/format'
import { eventColor, rgba } from '../lib/theme'

interface Props {
  replay: Replay
  time: number
  playing: boolean
  speed: number
  onTime: (t: number) => void
  onPlaying: (p: boolean) => void
  onSpeed: (s: number) => void
  fullRoutes: boolean
  onFullRoutes: (v: boolean) => void
}

const SPEEDS = [1, 2, 4, 8, 16]

export default function Timeline({
  replay, time, playing, speed, onTime, onPlaying, onSpeed,
  fullRoutes, onFullRoutes,
}: Props) {
  const duration = Math.max(1, replay.duration)

  // every discrete event in the match, as a tick on the scrubber
  const ticks = replay.players.flatMap((p) =>
    p.events.map((e) => ({ t: e.t, e: e.e })),
  )

  return (
    <div className="timeline">
      <button className="play" onClick={() => onPlaying(!playing)}>
        {playing ? '❚❚' : '▶'}
      </button>
      <span className="tc">{clock(time)}</span>

      <div className="scrub">
        <div className="ticks">
          {ticks.map((tk, i) => (
            <span
              key={i}
              style={{
                left: `${(tk.t / duration) * 100}%`,
                background: rgba(eventColor(tk.e), 0.85),
              }}
            />
          ))}
        </div>
        <div className="played" style={{ width: `${(time / duration) * 100}%` }} />
        <input
          type="range" min={0} max={duration} step={1}
          value={time}
          onChange={(e) => onTime(Number(e.target.value))}
        />
      </div>

      <span className="tc dim">{clock(duration)}</span>
      <div className="speeds">
        {SPEEDS.map((s) => (
          <button key={s} className={s === speed ? 'on' : ''} onClick={() => onSpeed(s)}>
            {s}×
          </button>
        ))}
      </div>
      <button
        className={`routes ${fullRoutes ? 'on' : ''}`}
        onClick={() => onFullRoutes(!fullRoutes)}
        title="Draw every player's complete route, ignoring the playhead"
      >
        Full routes
      </button>
    </div>
  )
}
