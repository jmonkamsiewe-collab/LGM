import type { Occurrence, TaskRow } from '@/server/service'
import { formatTime, weekday } from './dates'

/** Façon de vivre ses journées, propre à chaque adulte. Heures au format HH:MM. */
export type Rhythm = {
  dayStart: string
  dayEnd: string
  /** Moment où la concentration est la meilleure. */
  peak: 'morning' | 'afternoon' | 'evening'
  breakStart: string
  breakMinutes: number
  /** Horaires de travail ; aucun jour = pas d'horaires. 1 = lundi. */
  workDays: number[]
  workStart: string
  workEnd: string
  /** Part du temps libre que l'on accepte de remplir, en %. Le reste absorbe les imprévus. */
  fill: number
  /** Marge entre deux choses, en minutes. */
  margin: number
}
export const DEFAULT_RHYTHM: Rhythm = {
  dayStart: '08:00', dayEnd: '21:00', peak: 'morning', breakStart: '12:30', breakMinutes: 60,
  workDays: [], workStart: '09:00', workEnd: '18:00', fill: 60, margin: 10,
}
export const PEAKS = { morning: 'Le matin', afternoon: 'L’après-midi', evening: 'En fin de journée' } as const

/** Au-delà, l'attention baisse : on coupe en plusieurs blocs. */
export const MAX_BLOCK = 90
/** Petites tâches : elles s'enchaînent sans marge. */
const SMALL = 15
/** À partir de là, une priorité mérite les heures de forme. */
const DEEP = 45
const DEFAULT_MINUTES = 30

export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`)

type Now = { date: string; time: string }
type Span = { start: number; end: number; title: string }

export function eventSpan(o: Occurrence, day: string): Span | null {
  if (!o.event.startTime || o.date > day || o.endDate < day) return null
  const start = o.date === day ? toMinutes(o.event.startTime) : 0
  const end = o.endDate > day ? 1439 : o.event.endTime ? toMinutes(o.event.endTime) : o.date === day ? start + 60 : 0
  return end > start ? { start, end: Math.min(end, 1439), title: o.event.title } : null
}
const taskSpan = (t: TaskRow): Span => {
  const start = toMinutes(t.plannedAt!)
  return { start, end: Math.min(start + (t.minutes ?? DEFAULT_MINUTES), 1439), title: t.title }
}
const overlap = (a: Span, b: Span) => a.start < b.end && b.start < a.end

/** Pause du midi, sauf si un rendez-vous tombe dessus. */
export function breakSpan(r: Rhythm, events: Span[]): Span | null {
  const start = toMinutes(r.breakStart)
  const span = { start, end: start + r.breakMinutes, title: 'la pause' }
  return r.breakMinutes && !events.some((e) => overlap(e, span)) ? span : null
}

/** Ce que la journée peut raisonnablement contenir, à partir de maintenant. */
export function dayLoad(day: string, occurrences: Occurrence[], tasks: TaskRow[], r: Rhythm, now: Now) {
  const events = occurrences.flatMap((o) => eventSpan(o, day) ?? [])
  const pause = breakSpan(r, events)
  const from = day < now.date ? 1440 : Math.max(toMinutes(r.dayStart), day === now.date ? toMinutes(now.time) : 0)
  const busy = [...events, ...(pause ? [pause] : [])]
  let free = 0
  for (let m = from; m < toMinutes(r.dayEnd); m++) if (!busy.some((s) => m >= s.start && m < s.end)) free++
  const planned = tasks.filter((t) => t.status === 'open' && t.plannedOn === day && (!t.plannedAt || taskSpan(t).end > from)).reduce((sum, t) => sum + (t.minutes ?? DEFAULT_MINUTES), 0)
  return { free, budget: Math.floor((free * r.fill) / 100), planned }
}

const isWork = (r: Rhythm, day: string, s: Span) => r.workDays.includes(weekday(day)) && s.start < toMinutes(r.workEnd) && s.end > toMinutes(r.workStart)
const insideWork = (r: Rhythm, day: string, s: Span) => r.workDays.includes(weekday(day)) && s.start >= toMinutes(r.workStart) && s.end <= toMinutes(r.workEnd)
const scopeFits = (r: Rhythm, day: string, t: TaskRow, s: Span) => !r.workDays.length || (t.scope === 'work' ? insideWork(r, day, s) : !isWork(r, day, s))

function peakWindow(r: Rhythm): [number, number] {
  const start = toMinutes(r.dayStart)
  const end = toMinutes(r.dayEnd)
  return r.peak === 'morning' ? [start, Math.max(start, 12 * 60 + 30)] : r.peak === 'afternoon' ? [13 * 60, 17 * 60] : [17 * 60, end]
}

/**
 * Contrôle un plan comme le ferait un professionnel de l'organisation. `tasks` : l'état après le plan,
 * `changed` : ce que l'assistant vient de placer. Renvoie ce qui ne va pas ; vide si le plan tient.
 */
export function reviewPlan(day: string, occurrences: Occurrence[], tasks: TaskRow[], changed: string[], r: Rhythm, now: Now): string[] {
  if (day < now.date) return ['Ce jour est passé.']
  const problems: string[] = []
  const events = occurrences.flatMap((o) => eventSpan(o, day) ?? [])
  const pause = breakSpan(r, events)
  const placed = tasks.filter((t) => t.status === 'open' && t.plannedOn === day && t.plannedAt).map((t) => ({ t, s: taskSpan(t) }))
  const small = (s: Span) => s.end - s.start <= SMALL
  const from = Math.max(toMinutes(r.dayStart), day === now.date ? toMinutes(now.time) : 0)
  const to = toMinutes(r.dayEnd)
  const [peakFrom, peakTo] = peakWindow(r)

  for (const id of changed) {
    const task = tasks.find((t) => t.id === id)
    if (!task) continue
    if (!task.minutes) problems.push(`« ${task.title} » : estime une durée.`)
    else if (task.minutes > MAX_BLOCK) problems.push(`« ${task.title} » dure ${duration(task.minutes)} : découpe-la en blocs de ${MAX_BLOCK} min au plus, sur plusieurs tâches.`)
    const mine = placed.find((p) => p.t.id === id)
    if (!mine) continue
    const { s } = mine
    const at = `« ${task.title} » à ${formatTime(toTime(s.start))}`
    if (s.start < from || s.end > to) problems.push(`${at} : hors de la journée, à placer entre ${formatTime(toTime(from))} et ${formatTime(r.dayEnd)}.`)
    if (pause && overlap(s, pause)) problems.push(`${at} : la pause de ${formatTime(r.breakStart)} est protégée.`)
    if (!scopeFits(r, day, task, s)) problems.push(task.scope === 'work' ? `${at} : une tâche pro reste dans les horaires de travail.` : `${at} : les horaires de travail sont réservés au travail.`)
    for (const other of [...events, ...placed.filter((p) => p.t.id !== id).map((p) => p.s)]) {
      if (overlap(s, other)) problems.push(`${at} : en même temps que « ${other.title} ».`)
      else if (!(small(s) && small(other) && !events.includes(other))) {
        const gap = Math.max(s.start - other.end, other.start - s.end)
        if (gap < r.margin) problems.push(`${at} : laisse ${r.margin} min de marge avec « ${other.title} ».`)
      }
    }
    // Une priorité longue va dans les heures de forme, s'il y reste de la place.
    const length = s.end - s.start
    if (task.priority && length >= DEEP && (s.start < peakFrom || s.start >= peakTo)) {
      const others = [...events, ...(pause ? [pause] : []), ...placed.filter((p) => p.t.id !== id && p.t.priority).map((p) => p.s)]
      for (let m = Math.ceil(Math.max(from, peakFrom) / 5) * 5; m + length <= Math.min(peakTo, to); m += 5) {
        const span = { start: m, end: m + length, title: '' }
        if (!scopeFits(r, day, task, span) || others.some((o) => overlap({ ...span, start: m - r.margin, end: span.end + r.margin }, o))) continue
        problems.push(`${at} : cette priorité demande de la concentration, place-la pendant les heures de forme, par exemple à ${formatTime(toTime(m))}.`)
        break
      }
    }
  }
  if (tasks.filter((t) => t.priority && t.plannedOn === day).length > 3) problems.push('Trois priorités par jour au maximum.')
  const { budget, planned } = dayLoad(day, occurrences, tasks, r, now)
  if (planned > budget) problems.push(`Journée trop chargée : ${duration(planned)} de tâches pour ${duration(budget)} conseillées. Reporte ce qui est le moins important.`)
  return [...new Set(problems)]
}

/** Méthode rappelée à l'assistant avec chaque journée. */
export const METHOD = [
  'Trier : ce qui est important et urgent aujourd’hui ; ce qui est important mais pas urgent reçoit une date précise ; le reste est délégué, reporté ou proposé à l’abandon.',
  'Choisir 1 à 3 priorités, pas plus, reliées aux projets et aux échéances, puis les placer en premier.',
  'Mettre les priorités longues dans les heures de forme (peak), les petites tâches groupées aux heures creuses.',
  'Compter les trajets entre les lieux, depuis le domicile ou la position actuelle, et regrouper les courses et démarches proches.',
  'Estimer large. Blocs de 90 min au plus, marge entre deux choses, pause protégée.',
  'Ne jamais dépasser budgetMinutes : le reste absorbe les imprévus.',
  'Répartir entre les adultes du foyer quand une tâche familiale peut être prise par l’autre.',
  'Une tâche reportée plusieurs fois est à découper, à déléguer ou à abandonner : pose la question.',
  'Terminer par ce qui est reporté, à quel jour, et pourquoi.',
]
