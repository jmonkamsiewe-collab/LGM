import type { Metadata } from 'next'
import Link from 'next/link'
import { QuickTask, TaskList } from '@/components/tasks'
import { addDays, startOfWeek } from '@/lib/dates'
import { pageContext } from '@/server/page'
import { listTasks } from '@/server/service'

export const metadata: Metadata = { title: 'Tâches' }

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ qui?: string; faites?: string }> }) {
  const query = await searchParams
  const { actor, now, members } = await pageContext()
  const done = query.faites === '1'
  const person = members.find((m) => m.id === query.qui)
  const all = await listTasks(actor, { status: done ? 'done' : 'open' })
  const tasks = person ? all.filter((t) => t.assigneeId === person.id) : all
  const sunday = addDays(startOfWeek(now), 6)
  const groups = done
    ? [['Terminées', [...tasks].sort((a, b) => (b.completedOn ?? '').localeCompare(a.completedOn ?? '')).slice(0, 100)] as const]
    : ([
        ['En retard', tasks.filter((t) => t.due && t.due < now)],
        ['Aujourd’hui', tasks.filter((t) => t.due === now)],
        ['Cette semaine', tasks.filter((t) => t.due && t.due > now && t.due <= sunday)],
        ['Plus tard', tasks.filter((t) => t.due && t.due > now && t.due > sunday)],
        ['Sans date', tasks.filter((t) => !t.due)],
      ] as const)
  const href = (qui?: string, faites?: boolean) => `/taches?${new URLSearchParams({ ...(qui && { qui }), ...(faites && { faites: '1' }) })}`

  return (
    <>
      <header className="page-head"><h1>Tâches</h1></header>
      <div className="filters">
        <div className="tabs">
          <Link href={href(person?.id)} aria-current={!done || undefined}>À faire</Link>
          <Link href={href(person?.id, true)} aria-current={done || undefined}>Terminées</Link>
        </div>
        <div className="tabs">
          <Link href={href(undefined, done)} aria-current={!person || undefined}>Tous</Link>
          {members.map((m) => <Link key={m.id} href={href(m.id, done)} aria-current={person?.id === m.id || undefined}>{m.name}</Link>)}
        </div>
      </div>
      <div className="narrow">
        {!done && <QuickTask people={members} />}
        {groups.map(([label, list]) => list.length > 0 && (
          <section key={label}><h2 className={label === 'En retard' ? 'late' : ''}>{label} <span className="count">{list.length}</span></h2>
            <TaskList tasks={list} people={members} today={now} /></section>
        ))}
        {!tasks.length && <p className="empty">{done ? 'Aucune tâche terminée pour l’instant.' : 'Rien à faire. Les préparatifs de tes événements apparaîtront ici à leur date.'}</p>}
      </div>
    </>
  )
}
