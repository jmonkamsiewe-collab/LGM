import type { Metadata } from 'next'
import Link from 'next/link'
import { EventCard, Timeline } from '@/components/day'
import { Gaps } from '@/components/gaps'
import { AskAssistant } from '@/components/form'
import { parseScope, ScopeFilter } from '@/components/scope'
import { QuickTask, TaskList } from '@/components/tasks'
import { addDays, capitalize, diffDays, format, isDate, nowIn, range, relativeDay, startOfWeek } from '@/lib/dates'
import { buildDay } from '@/lib/day'
import { cadence } from '@/lib/rituals'
import { dayLoad, duration } from '@/lib/planning'
import { pageContext } from '@/server/page'
import { listGaps } from '@/server/proactive'
import { getDay, getRhythm, listOccurrences, listRituals, listTasks } from '@/server/service'

export const metadata: Metadata = { title: 'Ma journée' }

export default async function DayPage({ searchParams }: { searchParams: Promise<{ jour?: string; vue?: string; espace?: string }> }) {
  const { jour, vue, espace } = await searchParams
  const { actor, now, members } = await pageContext()
  const day = jour && isDate(jour) ? jour : now
  const everyone = vue === 'foyer'
  const [{ occurrences, tasks }, ahead, open, rituals, { rhythm }, gaps] = await Promise.all([
    getDay(actor, day, everyone), listOccurrences(actor, now, addDays(now, 60)), listTasks(actor, { status: 'open' }), listRituals(actor, 2), getRhythm(actor), day === now ? listGaps(actor) : [],
  ])
  const scope = parseScope(espace)
  const inScope = (x: { scope: string }) => !scope || x.scope === scope
  // Les moments libres tiennent compte de tout, même quand l'affichage est filtré.
  const whole = buildDay(day, occurrences, tasks, nowIn(actor.timezone), rhythm)
  const load = dayLoad(day, occurrences, tasks, rhythm, nowIn(actor.timezone))
  const rows = whole.rows.filter((r) => r.kind === 'event' ? inScope(r.item.event) : r.kind === 'task' ? inScope(r.item) : true)
  const allDay = whole.allDay.filter((o) => inScope(o.event))
  const toPlace = whole.toPlace.filter(inScope)
  const shown = tasks.filter(inScope)
  const agenda = occurrences.filter((o) => inScope(o.event))
  const total = agenda.length + shown.length
  const done = agenda.filter((o) => o.done).length + shown.filter((t) => t.status === 'done').length
  const priorities = shown.filter((t) => t.priority && t.plannedOn === day)
  const finished = shown.filter((t) => t.status === 'done' && !(t.plannedOn === day && t.plannedAt) && !priorities.includes(t))
  const href = (d: string, all = everyone, s: string | undefined = scope) => {
    const q = new URLSearchParams({ ...(d !== now && { jour: d }), ...(all && { vue: 'foyer' }), ...(s && { espace: s }) }).toString()
    return q ? `/?${q}` : '/'
  }
  // La période en cours est déjà dans les questions de l'app.
  const toPlan = rituals.flatMap((r) => {
    const p = r.periods.findIndex((x) => x.missing)
    return p < 1 ? [] : [{ ritual: r, index: p, period: r.periods[p] }]
  })
  // Les événements ponctuels qui ont des préparatifs en cours.
  const preparing = ahead
    .filter((o) => !o.event.recurrence && o.date > now)
    .map((o) => ({ o, open: open.filter((t) => t.eventId === o.event.id) }))
    .filter((x) => x.open.length).slice(0, 4)
  const monday = startOfWeek(day)

  return (
    <>
      <header className="page-head">
        <div><h1>{capitalize(format(day, 'long'))}</h1><p className="muted">{day === now ? `Bonjour ${actor.name}` : capitalize(relativeDay(day, now))}</p></div>
        <Link className="button" href={`/evenements/nouveau?date=${day}`}>Nouvel événement</Link>
      </header>
      <nav className="week-strip" aria-label="Choisir un jour">
        <Link className="step" href={href(addDays(day, -7))} aria-label="Semaine précédente">‹</Link>
        {range(monday, addDays(monday, 6)).map((d) => (
          <Link key={d} href={href(d)} aria-current={d === day ? 'date' : undefined} data-today={d === now || undefined}><small>{format(d, 'weekday')}</small>{Number(d.slice(8))}</Link>
        ))}
        <Link className="step" href={href(addDays(day, 7))} aria-label="Semaine suivante">›</Link>
      </nav>
      <div className="filters"><ScopeFilter value={scope} href={(s) => href(day, everyone, s ?? '')} /><div className="tabs">
        <Link href={href(day, false)} aria-current={!everyone || undefined}>Moi</Link><Link href={href(day, true)} aria-current={everyone || undefined}>Tout le foyer</Link>
        {day !== now && <Link href={href(now)}>Revenir à aujourd’hui</Link>}
      </div></div>
      {total > 0 && <div className="progress"><div className="bar"><i style={{ width: `${(100 * done) / total}%` }} /></div><small>{done} sur {total} fait</small></div>}
      {!everyone && day >= now && load.free > 0 && (
        <p className={load.planned > load.budget ? 'late' : 'muted'}>
          {duration(load.planned)} de tâches prévues, {duration(load.budget)} conseillées au plus{day === now ? ' d’ici ce soir' : ''}.{load.planned > load.budget && ' Reporte ce qui compte le moins.'} <Link href="/rythme">Mon rythme</Link>
        </p>
      )}
      <Gaps gaps={gaps} people={members} />
      <div className="columns">
        <div>
          {priorities.length > 0 && <section><h2>Priorités du jour</h2><TaskList tasks={priorities} people={members} today={now} day={day} /></section>}
          <section>
            <h2>Au fil de la journée</h2>
            {allDay.length > 0 && <div className="day">{allDay.map((o) => <EventCard key={o.event.id} item={o} people={members} day={day} today={now} />)}</div>}
            <Timeline rows={rows} people={members} day={day} today={now} toPlace={toPlace} />
          </section>
        </div>
        <div>
          <section>
            <h2>À caser <span className="count">{toPlace.length}</span></h2>
            <QuickTask key={day + scope} scope={scope} people={members} day={day} />
            {toPlace.length > 0 && !priorities.length && <p className="muted">Touche une tâche pour lui donner une heure ou en faire une priorité (3 au plus).</p>}
            {toPlace.length > 0 ? <TaskList tasks={toPlace} people={members} today={now} day={day} /> : <p className="muted">Tout a trouvé sa place.</p>}
          </section>
          {day >= now && <AskAssistant label="Organiser cette journée avec mon assistant"
            prompt={`Organise ma journée du ${format(day, 'long')} (date ${day}) : lis get_day et applique sa méthode, en respectant mon rythme et le temps conseillé, puis enregistre avec plan_day. Résume ensuite le plan en quelques lignes, avec ce que tu me conseilles de reporter.`} />}
          {finished.length > 0 && <details className="panel"><summary>Terminées <span className="count">{finished.length}</span></summary><TaskList tasks={finished} people={members} today={now} /></details>}
          {day === now && <p><Link href={href(addDays(now, 1))}>Préparer demain</Link></p>}
          {day === now && toPlan.length > 0 && (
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
          {day === now && preparing.length > 0 && (
            <section>
              <h2>En préparation</h2>
              <ul className="plain">
                {preparing.map(({ o, open: left }) => (
                  <li key={o.event.id}><Link className="countdown" href={`/evenements/${o.event.id}`}>
                    <b>J-{diffDays(now, o.date)}</b>
                    <span><strong>{o.event.title}</strong><small>{left.length} {left.length > 1 ? 'étapes restantes' : 'étape restante'}{left[0].due ? `, prochaine ${relativeDay(left[0].due, now)}` : ''}</small></span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
