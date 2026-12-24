import type { Occurrence, TaskRow } from '@/server/service'
import { diffDays, formatTime } from './dates'

export type Prefs = { morningAt: string | null; eveningAt: string | null; beforeMinutes: number }
export type Notice = { key: string; title: string; body: string; url: string }
type Input = {
  now: { date: string; time: string }
  prefs: Prefs
  me: string
  childIds: string[]
  /** Occurrences d'aujourd'hui et de demain. */
  occurrences: Occurrence[]
  /** Tâches ouvertes. */
  tasks: TaskRow[]
  /** Rituels dont la période en cours n'a rien de prévu. */
  toPlan: string[]
  tomorrow: string
  /** Ce que l'app a besoin de savoir pour avancer. */
  questions?: string[]
  /** Retard possible jusqu'au prochain passage, en minutes. */
  slack: number
}

/** Au-delà, un point manqué (serveur arrêté) n'est plus utile. */
const LATE = 180
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
const list = (items: string[], max = 4) => [...items.slice(0, max), ...(items.length > max ? [`+ ${items.length - max} autres`] : [])].join('\n')
const line = (o: Occurrence) => `${o.event.startTime ? `${formatTime(o.event.startTime)} ` : ''}${o.event.title}`

/** Rappels à envoyer maintenant à une personne. La clé garantit un envoi unique. */
export function dueNotices({ now, prefs, me, childIds, occurrences, tasks, toPlan, tomorrow, slack, questions = [] }: Input): Notice[] {
  const clock = minutes(now.time)
  const due = (at: string | null) => !!at && clock >= minutes(at) && clock < minutes(at) + LATE
  const mine = tasks.filter((t) => !t.assigneeId || t.assigneeId === me)
  const on = (day: string) => occurrences.filter((o) => o.date <= day && o.endDate >= day)
  const notices: Notice[] = []

  if (due(prefs.morningAt)) {
    const events = on(now.date)
    const todo = mine.filter((t) => t.plannedOn === now.date || (t.due && t.due <= now.date && !(t.plannedOn && t.plannedOn > now.date)))
    if (events.length || todo.length || toPlan.length || questions.length) {
      notices.push({
        key: `matin:${now.date}`, url: '/',
        title: events.length || todo.length ? `Aujourd’hui : ${[events.length && `${events.length} rendez-vous`, todo.length && `${plural(todo.length, 'tâche')} à faire`].filter(Boolean).join(', ')}` : toPlan.length ? 'À planifier' : 'J’ai besoin de toi',
        body: list([...events.map(line), ...todo.map((t) => `À faire : ${t.title}`), ...toPlan.map((r) => `À planifier : ${r}`)], 6)
          + (questions.length ? `${events.length || todo.length || toPlan.length ? '\n' : ''}${questions[0]}` : ''),
      })
    }
  }

  if (due(prefs.eveningAt)) {
    const events = on(tomorrow)
    // Ce qui reste à préparer ce soir pour demain passe en premier.
    const tonight = mine.filter((t) => t.due && t.due <= now.date && t.eventId && t.eventDate === tomorrow)
    if (events.length || tonight.length) {
      notices.push({ key: `soir:${now.date}`, url: '/', title: tonight.length ? 'À préparer ce soir' : 'Demain', body: list([...tonight.map((t) => `${t.title} (${t.eventTitle})`), ...events.map((o) => `Demain ${line(o)}`)], 6) })
    }
  }

  if (prefs.beforeMinutes > 0) {
    for (const t of mine) {
      if (t.plannedOn !== now.date || !t.plannedAt) continue
      const left = minutes(t.plannedAt) - clock
      if (left < 0 || left > Math.min(prefs.beforeMinutes, 5) + slack) continue
      notices.push({ key: `tache:${t.id}:${now.date}:${t.plannedAt}`, url: '/', title: `${formatTime(t.plannedAt)} : ${t.title}`, body: t.minutes ? `${t.minutes} min prévues` : 'Prévu dans ta journée' })
    }
    for (const o of occurrences) {
      const { event } = o
      if (!event.startTime) continue
      // Une activité où seuls des enfants participent concerne tous les adultes qui la voient.
      if (!event.memberIds.includes(me) && !event.memberIds.every((id) => childIds.includes(id))) continue
      const left = diffDays(now.date, o.date) * 1440 + minutes(event.startTime) - clock
      if (left < 0 || left > prefs.beforeMinutes + slack) continue
      notices.push({
        key: `avant:${event.id}:${o.date}:${event.startTime}`, url: `/evenements/${event.id}`,
        title: `${formatTime(event.startTime)} : ${event.title}`,
        body: [left === 0 ? 'C’est maintenant' : left < 60 ? `Dans ${left} min` : `Dans ${Math.round(left / 60)} h`, event.location].filter(Boolean).join('\n'),
      })
    }
  }
  return notices
}
