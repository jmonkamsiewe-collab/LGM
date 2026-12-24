import { addDays, addMonths, diffDays, startOfWeek, weekday } from './dates'

export type Recurrence = {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  /** 1 = lundi … 7 = dimanche ; hebdomadaire seulement. */
  byWeekday?: number[]
  until?: string
}

type Recurring = { startDate: string; endDate: string; recurrence: Recurrence | null; exdates: string[] }

/** Dates de début des occurrences qui touchent la période [from, to]. */
export function occurrences(event: Recurring, from: string, to: string): string[] {
  const { startDate, recurrence: rule } = event
  const span = diffDays(startDate, event.endDate)
  if (!rule) return startDate <= to && event.endDate >= from ? [startDate] : []

  const first = addDays(from, -span) > startDate ? addDays(from, -span) : startDate
  const last = rule.until && rule.until < to ? rule.until : to
  const found: string[] = []

  if (rule.freq === 'monthly' || rule.freq === 'yearly') {
    const step = rule.interval * (rule.freq === 'yearly' ? 12 : 1)
    for (let n = 0; ; n++) {
      const date = addMonths(startDate, n * step)
      if (date > last) break
      if (date >= first) found.push(date)
    }
  } else {
    const days = rule.byWeekday?.length ? rule.byWeekday : [weekday(startDate)]
    const week = startOfWeek(startDate)
    for (let date = first; date <= last; date = addDays(date, 1)) {
      const hit = rule.freq === 'daily'
        ? diffDays(startDate, date) % rule.interval === 0
        : days.includes(weekday(date)) && (diffDays(week, startOfWeek(date)) / 7) % rule.interval === 0
      if (hit) found.push(date)
    }
  }
  return found.filter((date) => !event.exdates.includes(date))
}

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']

export function describe(rule: Recurrence, startDate: string) {
  const n = rule.interval
  let text: string
  if (rule.freq === 'weekly') {
    const days = (rule.byWeekday?.length ? [...rule.byWeekday].sort() : [weekday(startDate)]).map((d) => WEEKDAYS[d - 1])
    text = n === 1 ? `Chaque ${days.join(', ')}` : `Toutes les ${n} semaines, ${days.join(', ')}`
  } else if (rule.freq === 'daily') text = n === 1 ? 'Chaque jour' : `Tous les ${n} jours`
  else if (rule.freq === 'monthly') text = `${n === 1 ? 'Chaque mois' : `Tous les ${n} mois`}, le ${Number(startDate.slice(8))}`
  else text = n === 1 ? 'Chaque année' : `Tous les ${n} ans`
  return rule.until ? `${text}, jusqu’au ${rule.until.split('-').reverse().join('/')}` : text
}
