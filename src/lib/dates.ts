/** Dates « murales » au format AAAA-MM-JJ : aucun décalage de fuseau possible. */
const toUtc = (date: string) => new Date(`${date}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(date: string, days: number) {
  const d = toUtc(date)
  d.setUTCDate(d.getUTCDate() + days)
  return iso(d)
}

/** Ajoute des mois en restant dans le mois visé (31 janv. + 1 mois = 28 févr.). */
export function addMonths(date: string, months: number) {
  const [y, m, day] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate()
  return iso(new Date(Date.UTC(y, m - 1 + months, Math.min(day, last))))
}

export const diffDays = (from: string, to: string) => Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000)
/** 1 = lundi … 7 = dimanche */
export const weekday = (date: string) => toUtc(date).getUTCDay() || 7
export const startOfWeek = (date: string) => addDays(date, 1 - weekday(date))
export const startOfMonth = (date: string) => `${date.slice(0, 7)}-01`
export const endOfMonth = (date: string) => addDays(addMonths(startOfMonth(date), 1), -1)
export const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toUtc(value).getTime()) && iso(toUtc(value)) === value

export function range(from: string, to: string) {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
  return days
}

export function nowIn(timezone: string, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

export function isTimezone(value: string) {
  try {
    new Intl.DateTimeFormat('fr', { timeZone: value })
    return true
  } catch {
    return false
  }
}

const formats = {
  long: { weekday: 'long', day: 'numeric', month: 'long' },
  short: { weekday: 'short', day: 'numeric', month: 'short' },
  day: { day: 'numeric', month: 'short' },
  month: { month: 'long', year: 'numeric' },
  weekday: { weekday: 'short' },
} satisfies Record<string, Intl.DateTimeFormatOptions>

export const format = (date: string, style: keyof typeof formats) =>
  new Intl.DateTimeFormat('fr-FR', { ...formats[style], timeZone: 'UTC' }).format(toUtc(date))

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const formatTime = (time: string) => time.replace(/^0/, '').replace(':', ' h ').replace(' h 00', ' h')

export function relativeDay(date: string, today: string) {
  const d = diffDays(today, date)
  if (d === 0) return 'aujourd’hui'
  if (d === 1) return 'demain'
  if (d === -1) return 'hier'
  if (d < 0) return `il y a ${-d} jours`
  return d < 7 ? format(date, 'long').split(' ')[0] : format(date, 'day')
}

export const formatSpan = (start: string, end: string) =>
  start === end ? capitalize(format(start, 'long')) : `${capitalize(format(start, 'short'))} – ${format(end, 'short')}`

/** Ancienneté d'un instant, en clair. */
export const since = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000)
  return minutes < 2 ? 'à l’instant' : minutes < 60 ? `il y a ${minutes} min` : minutes < 1440 ? `il y a ${Math.round(minutes / 60)} h` : 'il y a plus d’un jour'
}
