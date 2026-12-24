import type { Metadata } from 'next'
import Link from 'next/link'
import { ActionForm, AskAssistant, Field } from '@/components/form'
import { RoutineForm } from '@/components/routine-form'
import { Avatar } from '@/components/tasks'
import { addDays, capitalize, format, formatTime, startOfWeek, weekday } from '@/lib/dates'
import { describe } from '@/lib/recurrence'
import { pauseRoutines } from '@/server/actions'
import { listGrants } from '@/server/oauth'
import { pageContext } from '@/server/page'
import { listRoutines, type Event } from '@/server/service'

export const metadata: Metadata = { title: 'Routine' }

const isWeekly = (e: Event) => e.recurrence!.freq === 'weekly' || (e.recurrence!.freq === 'daily' && e.recurrence!.interval === 1)
const daysOf = (e: Event) => (e.recurrence!.freq === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : e.recurrence!.byWeekday?.length ? e.recurrence!.byWeekday : [weekday(e.startDate)])

export default async function RoutinePage() {
  const { actor, now, members } = await pageContext()
  const [routines, grants] = await Promise.all([listRoutines(actor), listGrants(actor)])
  const weekly = routines.filter(isWeekly)
  const others = routines.filter((e) => !isWeekly(e))
  const monday = startOfWeek(now)
  const item = (e: Event) => (
    <li key={e.id} className={`scope-${e.scope}`}>
      <Link href={`/evenements/${e.id}`}>
        <span className="when">{e.startTime ? `${formatTime(e.startTime)}${e.endTime ? ` à ${formatTime(e.endTime)}` : ''}` : 'Journée'}</span>
        <span className="what"><strong>{e.title}</strong>{(!isWeekly(e) || e.recurrence!.interval > 1) && <small>{isWeekly(e) ? 'Une semaine sur ' + e.recurrence!.interval : describe(e.recurrence!, e.startDate)}</small>}</span>
        <span className="who">{members.filter((m) => e.memberIds.includes(m.id)).map((m) => <Avatar key={m.id} person={m} />)}</span>
      </Link>
    </li>
  )
  return (
    <>
      <header className="page-head"><div><h1>Notre routine</h1><p className="muted">La semaine type. L’app s’en sert pour les rappels, les préparatifs et les créneaux libres.</p></div></header>
      <div className="filters"><div className="tabs"><Link href="/calendrier">Mois</Link><Link href="/calendrier?vue=semaine">Semaine</Link><Link href="/calendrier/routine" aria-current>Routine</Link></div></div>
      {weekly.length > 0 && (
        <div className="week">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => {
            const list = weekly.filter((e) => daysOf(e).includes(d))
            return <section key={d}><h2>{capitalize(format(addDays(monday, d - 1), 'long').split(' ')[0])}</h2>{list.length ? <ul className="agenda">{list.map(item)}</ul> : <p className="muted">Libre</p>}</section>
          })}
        </div>
      )}
      <div className="narrow routine-forms">
        {others.length > 0 && <section><h2>Moins souvent</h2><ul className="agenda">{others.map(item)}</ul></section>}
        <RoutineForm people={members} me={actor.memberId} startOpen={!routines.length} />
        {routines.length > 0 && (
          <details className="panel"><summary>Mettre en pause (vacances, congés)</summary>
            <ActionForm action={pauseRoutines} done="C’est en pause. Pour rétablir, ouvre l’activité." className="stack">
              <div className="grid2">
                <Field label="Du"><input type="date" name="from" min={now} required /></Field>
                <Field label="Au (inclus)"><input type="date" name="to" min={now} required /></Field>
              </div>
              <ul className="picks">{routines.map((e) => <li key={e.id}><label className="check"><input type="checkbox" name="ids" value={e.id} /> <span>{e.title}</span> <em>{describe(e.recurrence!, e.startDate)}</em></label></li>)}</ul>
              <button className="button primary">Mettre en pause</button>
            </ActionForm>
          </details>
        )}
        <AskAssistant connected={grants.length > 0} label="Décrire notre routine à mon assistant"
          prompt="Avec Maisonnée, pose-moi des questions une par une sur notre routine (école, garde, travail, sport, repas, tâches de la maison, qui fait quoi), regarde ce qui existe déjà, puis crée les activités régulières avec leurs préparatifs de la veille. Montre-moi le résumé avant d’enregistrer." />
      </div>
    </>
  )
}
