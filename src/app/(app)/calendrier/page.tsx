import type { Metadata } from 'next'
import Link from 'next/link'
import { AgendaList } from '@/components/agenda'
import { Icon } from '@/components/icons'
import { parseScope, ScopeFilter } from '@/components/scope'
import { TaskList } from '@/components/tasks'
import { addDays, addMonths, capitalize, endOfMonth, format, formatTime, isDate, range, startOfMonth, startOfWeek } from '@/lib/dates'
import { pageContext } from '@/server/page'
import { listOccurrences, listTasks } from '@/server/service'

export const metadata: Metadata = { title: 'Calendrier' }

type Search = { jour?: string; vue?: string; qui?: string; espace?: string }

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams
  const { actor, now, members } = await pageContext()
  const day = query.jour && isDate(query.jour) ? query.jour : now
  const week = query.vue === 'semaine'
  const person = members.find((m) => m.id === query.qui)
  const from = startOfWeek(week ? day : startOfMonth(day))
  const to = week ? addDays(from, 6) : addDays(startOfWeek(endOfMonth(day)), 6)
  const [allItems, allTasks] = await Promise.all([listOccurrences(actor, from, to), listTasks(actor, { from, to })])
  const scope = parseScope(query.espace)
  const items = allItems.filter(({ event: e }) => (!person || e.memberIds.includes(person.id)) && (!scope || e.scope === scope))
  const tasks = allTasks.filter((t) => (!person || t.assigneeId === person.id) && (!scope || t.scope === scope))

  const href = (next: Search) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries({ jour: day, vue: query.vue, qui: person?.id, espace: scope, ...next })) if (v) params.set(k, v)
    return `/calendrier?${params}`
  }
  const move = (n: number) => (week ? addDays(day, 7 * n) : addMonths(startOfMonth(day), n))
  const on = (d: string) => items.filter((o) => o.date <= d && o.endDate >= d)
  const dueOn = (d: string) => tasks.filter((t) => t.due === d)
  const selected = { items: on(day), tasks: dueOn(day) }

  return (
    <>
      <header className="page-head">
        <h1>{week ? `Semaine du ${format(from, 'day')}` : capitalize(format(day, 'month'))}</h1>
        <div className="row">
          <Link className="button icon" href={href({ jour: move(-1) })} aria-label="Précédent"><Icon name="left" /></Link>
          <Link className="button" href={href({ jour: now })}>Aujourd’hui</Link>
          <Link className="button icon" href={href({ jour: move(1) })} aria-label="Suivant"><Icon name="right" /></Link>
          <Link className="button primary" href={`/evenements/nouveau?date=${day}`}>Ajouter</Link>
        </div>
      </header>
      <div className="filters">
        <ScopeFilter value={scope} href={(espace) => href({ espace })} />
        <div className="tabs">
          <Link href={href({ vue: undefined })} aria-current={!week || undefined}>Mois</Link>
          <Link href={href({ vue: 'semaine' })} aria-current={week || undefined}>Semaine</Link>
          <Link href="/calendrier/routine">Routine</Link>
        </div>
        <div className="tabs">
          <Link href={href({ qui: undefined })} aria-current={!person || undefined}>Tous</Link>
          {members.map((m) => <Link key={m.id} href={href({ qui: m.id })} aria-current={person?.id === m.id || undefined}>{m.name}</Link>)}
        </div>
      </div>
      {week ? (
        <div className="week">
          {range(from, to).map((d) => (
            <section key={d} className={d === now ? 'is-today' : ''}>
              <h2><Link href={`/evenements/nouveau?date=${d}`} aria-label={`Ajouter le ${format(d, 'long')}`}>{capitalize(format(d, 'weekday'))} <b>{Number(d.slice(8))}</b></Link></h2>
              <AgendaList items={on(d)} people={members} />
              {dueOn(d).length > 0 && <TaskList tasks={dueOn(d)} people={members} today={now} showDue={false} />}
            </section>
          ))}
        </div>
      ) : (
        <div className="month-layout">
          <div className="month">
            {range(from, addDays(from, 6)).map((d) => <div key={d} className="dow">{format(d, 'weekday')}</div>)}
            {range(from, to).map((d) => {
              const list = on(d)
              const todo = dueOn(d).filter((t) => t.status === 'open').length
              return (
                <Link key={d} href={href({ jour: d })} scroll={false} aria-current={d === day ? 'date' : undefined}
                  className={`cell ${d.slice(0, 7) !== day.slice(0, 7) ? 'out' : ''} ${d === now ? 'is-today' : ''}`}
                  aria-label={`${format(d, 'long')}, ${list.length} événement${list.length > 1 ? 's' : ''}, ${todo} tâche${todo > 1 ? 's' : ''}`}>
                  <span className="num">{Number(d.slice(8))}</span>
                  {list.slice(0, 3).map((o) => (
                    <span key={o.event.id + o.date} className={`chip scope-${o.event.scope}`}>
                      <span>{o.event.startTime && o.date === d ? `${formatTime(o.event.startTime)} ` : ''}{o.event.title}</span></span>
                  ))}
                  {list.length > 3 && <span className="more">+{list.length - 3}</span>}
                  {todo > 0 && <span className="todo">{todo} à faire</span>}
                </Link>
              )
            })}
          </div>
          <section className="day-panel">
            <h2>{capitalize(format(day, 'long'))}</h2>
            {selected.items.length > 0 && <AgendaList items={selected.items} people={members} />}
            {selected.tasks.length > 0 && <TaskList tasks={selected.tasks} people={members} today={now} showDue={false} />}
            {!selected.items.length && !selected.tasks.length && <p className="muted">Journée libre.</p>}
          </section>
        </div>
      )}
    </>
  )
}
