'use client'

import Link from 'next/link'
import { useOptimistic, useState, useTransition } from 'react'
import { formatTime } from '@/lib/dates'
import type { Row } from '@/lib/day'
import { checkEvent, planTask } from '@/server/actions'
import type { Member, TaskRow } from '@/server/service'
import { ScopeTag } from './scope'
import { Avatar, TaskItem } from './tasks'

type EventItem = Extract<Row, { kind: 'event' }>['item']

export function EventCard({ item, people, day, today, clash }: { item: EventItem; people: Member[]; day: string; today: string; clash?: boolean }) {
  const { event } = item
  const [, start] = useTransition()
  const [done, setDone] = useOptimistic(item.done)
  return (
    <ul className={`card fixed scope-${event.scope}`}>
      <li className={`task ${done ? 'done' : ''}`}><div className="task-line">
        <input type="checkbox" checked={done} disabled={day > today} aria-label={`Fait : ${event.title}`}
          onChange={(e) => { const next = e.target.checked; start(async () => { setDone(next); await checkEvent(event.id, day, next) }) }} />
        <Link className="task-body" href={`/evenements/${event.id}${event.recurrence ? `?date=${item.date}` : ''}`}>
          <span className="task-title">{event.title}</span>
          <span className="task-meta"><ScopeTag scope={event.scope} />{event.endTime && event.endDate === event.startDate && <span>Jusqu’à {formatTime(event.endTime)}</span>}{event.location && <span>{event.location}</span>}{clash && <span className="late">En même temps qu’autre chose</span>}</span>
        </Link>
        <span className="who">{people.filter((p) => event.memberIds.includes(p.id)).map((p) => <Avatar key={p.id} person={p} />)}</span>
      </div></li>
    </ul>
  )
}

function Gap({ from, to, day, choices }: { from: string; to: string; day: string; choices: TaskRow[] }) {
  const [busy, start] = useTransition()
  const [error, setError] = useState('')
  return (
    <div className="gap">
      <span>Libre jusqu’à {formatTime(to)}</span>
      {choices.length > 0 && (
        <select value="" disabled={busy} aria-label={`Placer une tâche à ${formatTime(from)}`}
          onChange={(e) => { const id = e.target.value; start(async () => { const r = await planTask(id, { plannedOn: day, plannedAt: from }); setError(r?.error ?? '') }) }}>
          <option value="" disabled>Placer une tâche…</option>
          {choices.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      )}
      {error && <span className="late" role="alert">{error}</span>}
    </div>
  )
}

export function Timeline({ rows, people, day, today, toPlace }: { rows: Row[]; people: Member[]; day: string; today: string; toPlace: TaskRow[] }) {
  return (
    <ol className="day">
      {rows.map((r) => {
        if (r.kind === 'now') return <li key="now" className="now-line">{formatTime(r.from)}</li>
        if (r.kind === 'break') return <li key="pause" className="slot free"><time>{formatTime(r.from)}</time><span className="muted">Pause jusqu’à {formatTime(r.to)}</span></li>
        if (r.kind === 'free') return <li key={`libre-${r.from}`} className="slot free"><time>{formatTime(r.from)}</time><Gap from={r.from} to={r.to} day={day} choices={toPlace} /></li>
        return (
          <li key={r.kind + (r.kind === 'event' ? r.item.event.id : r.item.id)} className="slot"><time>{formatTime(r.from)}</time>
            {r.kind === 'event' ? <EventCard item={r.item} people={people} day={day} today={today} clash={r.clash} />
              : <ul className="card"><TaskItem task={r.item} people={people} today={today} day={day} />{r.clash && <li className="late clash">En même temps qu’autre chose</li>}</ul>}
          </li>
        )
      })}
    </ol>
  )
}
