import type { Occurrence, TaskRow } from '@/server/service'

type Checked = Occurrence & { done: boolean }
export type Row =
  | { kind: 'event'; from: string; to: string; clash: boolean; item: Checked }
  | { kind: 'task'; from: string; to: string; clash: boolean; item: TaskRow }
  | { kind: 'free'; from: string; to: string }
  | { kind: 'now'; from: string }

const OPEN = 8 * 60
const CLOSE = 21 * 60
const SHORTEST = 30
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const END = 23 * 60 + 59

/** Range une journée : ce qui a une heure, les moments libres entre 8 h et 21 h, et ce qu'il reste à caser. */
export function buildDay(day: string, occurrences: Checked[], tasks: TaskRow[], now: { date: string; time: string }) {
  const timed = (o: Checked) => o.date === day && Boolean(o.event.startTime)
  const placed = (t: TaskRow) => t.plannedOn === day && Boolean(t.plannedAt)
  const blocks = [
    ...occurrences.filter(timed).map((item) => {
      const start = toMinutes(item.event.startTime!)
      const end = item.endDate > day ? END : item.event.endTime ? toMinutes(item.event.endTime) : start + 60
      return { kind: 'event' as const, item, start, end: Math.min(end, END) }
    }),
    ...tasks.filter(placed).map((item) => {
      const start = toMinutes(item.plannedAt!)
      return { kind: 'task' as const, item, start, end: Math.min(start + (item.minutes ?? 30), END) }
    }),
  ].sort((a, b) => a.start - b.start || a.end - b.end)

  const clock = day === now.date ? toMinutes(now.time) : null
  const rows: Row[] = []
  // Rien de libre dans le passé ; aujourd'hui, à partir du prochain quart d'heure.
  let cursor = day < now.date ? CLOSE : Math.max(OPEN, clock === null ? 0 : Math.ceil(clock / 15) * 15)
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
    free(Math.min(b.start, CLOSE))
    mark(b.start)
    const base = { from: toTime(b.start), to: toTime(b.end), clash: b.start < busyUntil }
    rows.push(b.kind === 'event' ? { ...base, kind: 'event', item: b.item } : { ...base, kind: 'task', item: b.item })
    busyUntil = Math.max(busyUntil, b.end)
    cursor = Math.max(cursor, b.end)
  }
  free(CLOSE)
  mark(Infinity)
  return { rows, allDay: occurrences.filter((o) => !timed(o)), toPlace: tasks.filter((t) => t.status === 'open' && !placed(t)) }
}
