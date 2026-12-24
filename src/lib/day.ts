import type { Occurrence, TaskRow } from '@/server/service'
import { breakSpan, DEFAULT_RHYTHM, eventSpan, toMinutes, toTime, type Rhythm } from './planning'

type Checked = Occurrence & { done: boolean }
export type Row =
  | { kind: 'event'; from: string; to: string; clash: boolean; item: Checked }
  | { kind: 'task'; from: string; to: string; clash: boolean; item: TaskRow }
  | { kind: 'free'; from: string; to: string }
  | { kind: 'break'; from: string; to: string }
  | { kind: 'now'; from: string }

const SHORTEST = 30
const END = 23 * 60 + 59

/** Range une journée : ce qui a une heure, la pause, les moments libres, et ce qu'il reste à caser. */
export function buildDay(day: string, occurrences: Checked[], tasks: TaskRow[], now: { date: string; time: string }, rhythm: Rhythm = DEFAULT_RHYTHM) {
  const open = toMinutes(rhythm.dayStart)
  const close = toMinutes(rhythm.dayEnd)
  const timed = (o: Checked) => o.date === day && Boolean(o.event.startTime)
  const placed = (t: TaskRow) => t.plannedOn === day && Boolean(t.plannedAt)
  const pause = breakSpan(rhythm, occurrences.flatMap((o) => eventSpan(o, day) ?? []))
  const taskBlocks = tasks.filter(placed).map((item) => {
    const start = toMinutes(item.plannedAt!)
    return { kind: 'task' as const, item, start, end: Math.min(start + (item.minutes ?? 30), END) }
  })
  const blocks = [
    ...occurrences.filter(timed).map((item) => {
      const start = toMinutes(item.event.startTime!)
      const end = item.endDate > day ? END : item.event.endTime ? toMinutes(item.event.endTime) : start + 60
      return { kind: 'event' as const, item, start, end: Math.min(end, END) }
    }),
    ...taskBlocks,
    // Placée à la main pendant la pause, une tâche la remplace.
    ...(pause && !taskBlocks.some((t) => t.start < pause.end && pause.start < t.end) ? [{ kind: 'break' as const, start: pause.start, end: pause.end }] : []),
  ].sort((a, b) => a.start - b.start || a.end - b.end)

  const clock = day === now.date ? toMinutes(now.time) : null
  const rows: Row[] = []
  // Rien de libre dans le passé ; aujourd'hui, à partir du prochain quart d'heure.
  let cursor = day < now.date ? close : Math.max(open, clock === null ? 0 : Math.ceil(clock / 15) * 15)
  let busyUntil = 0
  let marked = clock === null
  const mark = (before: number) => {
    if (!marked && clock! <= before) { rows.push({ kind: 'now', from: now.time }); marked = true }
  }
  const free = (until: number) => {
    if (until - cursor < SHORTEST) return
    mark(cursor)
    rows.push({ kind: 'free', from: toTime(cursor), to: toTime(until) })
  }
  for (const b of blocks) {
    free(Math.min(b.start, close))
    mark(b.start)
    const base = { from: toTime(b.start), to: toTime(b.end) }
    if (b.kind === 'break') rows.push({ ...base, kind: 'break' })
    else {
      const clash = b.start < busyUntil
      rows.push(b.kind === 'event' ? { ...base, clash, kind: 'event', item: b.item } : { ...base, clash, kind: 'task', item: b.item })
      busyUntil = Math.max(busyUntil, b.end)
    }
    cursor = Math.max(cursor, b.end)
  }
  free(close)
  mark(Infinity)
  return { rows, allDay: occurrences.filter((o) => !timed(o)), toPlace: tasks.filter((t) => t.status === 'open' && !placed(t)) }
}
