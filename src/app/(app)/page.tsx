import Link from 'next/link'
import { AgendaList } from '@/components/agenda'
import { QuickTask, TaskList } from '@/components/tasks'
import { addDays, capitalize, diffDays, format, nowIn, relativeDay } from '@/lib/dates'
import { cadence } from '@/lib/rituals'
import { pageContext } from '@/server/page'
import { listOccurrences, listRituals, listTasks } from '@/server/service'

export default async function TodayPage() {
  const { actor, now, members } = await pageContext()
  const [items, tasks, rituals] = await Promise.all([
    listOccurrences(actor, now, addDays(now, 60)), listTasks(actor, { status: 'open' }), listRituals(actor, 2),
  ])
  const todays = items.filter((o) => o.date <= now)
  const due = tasks.filter((t) => t.due && t.due <= now)
  const soon = items.filter((o) => o.date > now && o.date <= addDays(now, 7))
  const toPlan = rituals.flatMap((r) => {
    const p = r.periods.findIndex((x) => x.missing)
    return p < 0 ? [] : [{ ritual: r, index: p, period: r.periods[p] }]
  })
  // Les événements ponctuels qui ont des préparatifs en cours.
  const preparing = items
    .filter((o) => !o.event.recurrence && o.date > now)
    .map((o) => ({ o, open: tasks.filter((t) => t.eventId === o.event.id) }))
    .filter((x) => x.open.length).slice(0, 4)
  const hour = Number(nowIn(actor.timezone).time.slice(0, 2))

  return (
    <>
      <header className="page-head">
        <div><h1>{capitalize(format(now, 'long'))}</h1><p className="muted">{hour >= 18 || hour < 4 ? 'Bonsoir' : 'Bonjour'} {actor.name}</p></div>
        <Link className="button primary" href={`/evenements/nouveau?date=${now}`}>Nouvel événement</Link>
      </header>
      <div className="columns">
        <div>
          <section>
            <h2>Au programme</h2>
            {todays.length ? <AgendaList items={todays} people={members} /> : <p className="muted">Rien de prévu aujourd’hui.</p>}
          </section>
          <section>
            <h2>À faire <span className="count">{due.length}</span></h2>
            <QuickTask people={members} due={now} />
            {due.length ? <TaskList tasks={due} people={members} today={now} /> : <p className="muted">Tout est à jour. <Link href="/taches">Voir la suite</Link></p>}
          </section>
        </div>
        <div>
          {toPlan.length > 0 && (
            <section>
              <h2>À planifier</h2>
              <ul className="plain">
                {toPlan.map(({ ritual, index, period }) => (
                  <li key={ritual.id}><Link className="nudge" href={`/rituels/${ritual.id}?p=${index}`}>
                    <strong>{ritual.title}</strong><span>{period.label} : {period.missing} à caler, {cadence(ritual.count, ritual.unit)}</span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
          {preparing.length > 0 && (
            <section>
              <h2>En préparation</h2>
              <ul className="plain">
                {preparing.map(({ o, open }) => (
                  <li key={o.event.id}><Link className="countdown" href={`/evenements/${o.event.id}`}>
                    <b>J-{diffDays(now, o.date)}</b>
                    <span><strong>{o.event.title}</strong><small>{open.length} {open.length > 1 ? 'étapes restantes' : 'étape restante'}{open[0].due ? `, prochaine ${relativeDay(open[0].due, now)}` : ''}</small></span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2>Les 7 prochains jours</h2>
            {soon.length ? [...new Set(soon.map((o) => o.date))].map((d) => (
              <div key={d} className="day-group"><h3>{capitalize(relativeDay(d, now))}</h3><AgendaList items={soon.filter((o) => o.date === d)} people={members} /></div>
            )) : <p className="muted">Semaine libre pour l’instant.</p>}
          </section>
        </div>
      </div>
    </>
  )
}
