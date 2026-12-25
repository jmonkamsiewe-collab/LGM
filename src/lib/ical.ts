import ICAL from 'ical.js'
import { addDays, diffDays, nowIn } from './dates'
import { occurrences, type Recurrence } from './recurrence'

export type FeedEvent = {
  /** Identifiant stable dans l'agenda : la série, ou une de ses dates. */
  key: string; uid: string
  title: string; location: string; notes: string
  startDate: string; startTime: string | null; endDate: string; endTime: string | null
  recurrence: Recurrence | null; exdates: string[]
}

/** Au-delà, une série mal formée ferait tourner la lecture trop longtemps. */
const MAX_STEPS = 20_000

type Wall = { date: string; time: string | null }
const iso = (t: ICAL.Time) => `${String(t.year).padStart(4, '0')}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`

/** Heure telle qu'affichée dans le fuseau du foyer. */
function wall(t: ICAL.Time, timezone: string): Wall {
  if (t.isDate) return { date: iso(t), time: null }
  const zone = t.zone?.tzid
  if (!zone || zone === 'floating' || zone === timezone) return { date: iso(t), time: `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}` }
  return nowIn(timezone, new Date(t.toUnixTime() * 1000))
}

function span(start: ICAL.Time, end: ICAL.Time | null, timezone: string) {
  const a = wall(start, timezone)
  const b = end ? wall(end, timezone) : a
  let { date: endDate, time: endTime } = b
  // La fin d'une journée entière est exclue ; une fin à minuit appartient à la veille.
  if (!a.time) { endTime = null; if (endDate > a.date) endDate = addDays(endDate, -1) }
  else if (endTime === '00:00' && endDate > a.date) { endDate = addDays(endDate, -1); endTime = '23:59' }
  if (endDate < a.date) endDate = a.date
  if (diffDays(a.date, endDate) > 365) endDate = addDays(a.date, 365)
  if (endDate === a.date && endTime === a.time) endTime = null
  return { startDate: a.date, startTime: a.time, endDate, endTime }
}

const plain = (html: string) => html.replace(/<br\s*\/?>|<\/(p|li|div)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '’').replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n').trim()

const texts = (e: ICAL.Event) => ({
  title: (e.summary ?? '').trim().slice(0, 200) || 'Sans titre',
  location: (e.location ?? '').trim().slice(0, 300),
  notes: plain(e.description ?? '').slice(0, 4000),
})

/** Annulé, ou invitation refusée par la personne. */
function dropped(c: ICAL.Component, me?: string) {
  if (String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return true
  return Boolean(me) && c.getAllProperties('attendee').some((p) =>
    String(p.getFirstValue()).toLowerCase() === `mailto:${me}` && String(p.getFirstParameter('partstat')).toUpperCase() === 'DECLINED')
}

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

/** Règle de répétition de l'app, si elle peut exprimer celle de l'agenda ; vérifiée ensuite date par date. */
function toRule(c: ICAL.Component, start: string, timezone: string): Recurrence | null {
  const rules = c.getAllProperties('rrule')
  if (rules.length !== 1 || c.getFirstProperty('rdate')) return null
  const r = rules[0].getFirstValue() as ICAL.Recur
  const freq = r.freq.toLowerCase() as Recurrence['freq']
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(freq) || r.interval > 52) return null
  const [, month, day] = start.split('-').map(Number)
  if ((freq === 'monthly' && day > 28) || (freq === 'yearly' && month === 2 && day === 29)) return null
  const rule: Recurrence = { freq, interval: r.interval || 1 }
  for (const [part, value] of Object.entries(r.parts)) {
    const values = [value].flat() as (string | number)[]
    if (part === 'BYDAY' && freq === 'weekly' && values.every((v) => DAYS.includes(String(v)))) rule.byWeekday = values.map((v) => DAYS.indexOf(String(v)) + 1).sort()
    else if (part === 'BYMONTHDAY' && (freq === 'monthly' || freq === 'yearly') && values.join() === String(day)) continue
    else if (part === 'BYMONTH' && freq === 'yearly' && values.join() === String(month)) continue
    else return null
  }
  if (r.until) rule.until = wall(r.until, timezone).date
  return rule
}

/** Lit un agenda iCal et garde ce qui touche la période [from, to]. `me` : adresse de la personne, pour écarter ses refus. */
export function readFeed(text: string, timezone: string, from: string, to: string, me?: string) {
  const root = new ICAL.Component(ICAL.parse(text) as unknown[])
  const series = new Map<string, { master?: ICAL.Component; exceptions: ICAL.Component[] }>()
  for (const c of root.getAllSubcomponents('vevent')) {
    const uid = String(c.getFirstPropertyValue('uid') ?? '')
    if (!uid || !c.getFirstProperty('dtstart')) continue
    const group = series.get(uid) ?? { exceptions: [] }
    if (c.getFirstProperty('recurrence-id')) group.exceptions.push(c)
    else group.master = c
    series.set(uid, group)
  }

  const events = new Map<string, FeedEvent>()
  const inside = (e: { startDate: string; endDate: string }) => e.startDate <= to && e.endDate >= from
  const add = (uid: string, original: Wall, e: Omit<FeedEvent, 'key' | 'uid' | 'recurrence' | 'exdates'>) => {
    let key = `${uid}#${original.date}`
    if (events.has(key)) key += `T${original.time}`
    events.set(key, { key, uid, ...e, recurrence: null, exdates: [] })
  }

  for (const [uid, { master, exceptions }] of series) {
    // Une date modifiée remplace celle de la série.
    const moved = new Set<string>()
    for (const c of exceptions) {
      const e = new ICAL.Event(c)
      const original = wall(e.recurrenceId, timezone)
      moved.add(`${original.date} ${original.time}`)
      const when = span(e.startDate, e.endDate, timezone)
      if (inside(when) && !dropped(c, me)) add(uid, original, { ...texts(e), ...when })
    }
    if (!master || dropped(master, me)) continue
    const e = new ICAL.Event(master, { exceptions: [] })
    const first = span(e.startDate, e.endDate, timezone)
    if (!e.isRecurring()) {
      if (inside(first)) events.set(uid, { key: uid, uid, ...texts(e), ...first, recurrence: null, exdates: [] })
      continue
    }

    const rule = toRule(master, first.startDate, timezone)
    const counted = Boolean((master.getFirstPropertyValue('rrule') as ICAL.Recur | null)?.count)
    const dates: (ReturnType<typeof span> & { original: Wall })[] = []
    const iterator = e.iterator()
    let last = first.startDate
    for (let n = 0; n < MAX_STEPS; n++) {
      const next = iterator.next()
      if (!next) break
      const day = iso(next)
      if (day > addDays(to, 1) && !counted) break
      last = day
      if (day > addDays(to, 1) || day < addDays(from, -367)) continue
      const end = next.clone()
      end.addDuration(e.duration)
      const when = span(next, end, timezone)
      const original = { date: when.startDate, time: when.startTime }
      if (inside(when) && !moved.has(`${original.date} ${original.time}`)) dates.push({ ...when, original })
    }
    if (!dates.length) continue

    if (rule) {
      if (counted) rule.until = last
      const exdates = [...new Set([
        ...master.getAllProperties('exdate').flatMap((p) => p.getValues() as ICAL.Time[]).map((t) => wall(t, timezone).date),
        ...[...moved].map((m) => m.slice(0, 10)),
      ])].sort()
      const same = occurrences({ ...first, recurrence: rule, exdates }, from, to).join() === dates.map((d) => d.startDate).join()
        && dates.every((d) => d.startTime === first.startTime && d.endTime === first.endTime && diffDays(d.startDate, d.endDate) === diffDays(first.startDate, first.endDate))
      if (same) { events.set(uid, { key: uid, uid, ...texts(e), ...first, recurrence: rule, exdates }); continue }
    }
    // « Le 2e mardi du mois », changement d'heure d'un autre pays… : une ligne par date.
    for (const { original, ...when } of dates) add(uid, original, { ...texts(e), ...when })
  }
  return { name: String(root.getFirstPropertyValue('x-wr-calname') ?? '').trim().slice(0, 100), events: [...events.values()] }
}

const words = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** « Dentiste Léo » et « RDV dentiste de Léo » désignent la même chose. */
export function similar(a: string, b: string) {
  const [x, y] = [words(a), words(b)]
  if (x.join(' ') === y.join(' ')) return true
  const key = (w: string[]) => new Set(w.filter((v) => v.length > 2))
  const [p, q] = [key(x), key(y)].sort((m, n) => m.size - n.size)
  return p.size > 0 && [...p].filter((w) => q.has(w)).length / p.size > 0.5
}
