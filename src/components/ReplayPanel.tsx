import { useMemo, useState } from 'react'
import type { MatchSummary, Replay } from '../types'
import { COLORS, EVENT_LABEL, eventColor, rgba } from '../lib/theme'
import { clock, dayLabel, shortId } from '../lib/format'

interface Props {
  matches: MatchSummary[]
  selected: string | null
  onSelect: (id: string) => void
  replay: Replay | null
  loading: boolean
  hiddenPlayers: Set<string>
  onTogglePlayer: (id: string) => void
  onSoloPlayer: (id: string) => void
  time: number
}

export default function ReplayPanel({
  matches, selected, onSelect, replay, loading,
  hiddenPlayers, onTogglePlayer, onSoloPlayer, time,
}: Props) {
  const [query, setQuery] = useState('')

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q ? matches.filter((m) => m.id.toLowerCase().includes(q)) : matches
    return list.slice(0, 120)
  }, [matches, query])

  // events already fired, newest first — a running feed of the match
  const feed = useMemo(() => {
    if (!replay) return []
    return replay.players
      .flatMap((p) => p.events.map((e) => ({ ...e, player: p.id, bot: p.bot })))
      .filter((e) => e.t <= time)
      .sort((a, b) => b.t - a.t)
      .slice(0, 40)
  }, [replay, time])

  return (
    <aside className="inspector">
      <section>
        <h3>Match</h3>
        <input
          className="search"
          placeholder="Filter by match id…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <p className="muted small">
          {matches.length} match{matches.length === 1 ? '' : 'es'} in this
          selection, sorted by roster size. Most matches hold a single journey —
          the multi-player ones are at the top.
        </p>
        <ul className="match-list">
          {shown.map((m) => (
            <li key={m.id}>
              <button
                className={m.id === selected ? 'on' : ''}
                onClick={() => onSelect(m.id)}
              >
                <span className="mid">{shortId(m.id)}</span>
                <span className="roster">
                  <b style={{ color: rgba(COLORS.human, 1) }}>{m.humans}</b>
                  <i>/</i>
                  <b style={{ color: rgba(COLORS.bot, 1) }}>{m.bots}</b>
                </span>
                <span className="meta">
                  {dayLabel(m.date)} · {clock(m.duration)}
                </span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <p className="muted">No matches found.</p>}
        </ul>
      </section>

      {loading && <section><p className="muted">Loading replay…</p></section>}

      {replay && (
        <>
          <section>
            <h3>Roster</h3>
            <ul className="roster-list">
              {replay.players.map((p) => (
                <li key={p.id} className={hiddenPlayers.has(p.id) ? 'off' : ''}>
                  <button className="vis" onClick={() => onTogglePlayer(p.id)} title="Show / hide">
                    <span
                      className="dot"
                      style={{ background: rgba(p.bot ? COLORS.bot : COLORS.human, 1) }}
                    />
                    <span className="pid">{p.bot ? `BOT ${p.id}` : shortId(p.id)}</span>
                    <span className="pts">{p.track.length} pts</span>
                  </button>
                  <button className="solo" onClick={() => onSoloPlayer(p.id)} title="Solo">
                    solo
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3>Feed</h3>
            {feed.length === 0 ? (
              <p className="muted">Nothing has happened yet. Press play.</p>
            ) : (
              <ul className="feed">
                {feed.map((e, i) => (
                  <li key={i}>
                    <span className="t">{clock(e.t)}</span>
                    <span className="dot sm" style={{ background: rgba(eventColor(e.e), 1) }} />
                    <span className="who">{e.bot ? `BOT ${e.player}` : shortId(e.player)}</span>
                    <span className="what">{EVENT_LABEL[e.e] ?? e.e}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </aside>
  )
}
