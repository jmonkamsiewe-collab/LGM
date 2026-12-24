import type { Metadata } from 'next'
import Link from 'next/link'
import { ProjectForm } from '@/components/project-form'
import { capitalize, relativeDay } from '@/lib/dates'
import { pageContext } from '@/server/page'
import { listProjects } from '@/server/service'

export const metadata: Metadata = { title: 'Projets' }

export default async function ProjectsPage() {
  const { actor, now } = await pageContext()
  const projects = await listProjects(actor)
  const groups = [['En cours', 'active'], ['En pause', 'paused'], ['Terminés', 'done']] as const
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Projets</h1><p className="muted">Ce qui demande plusieurs étapes : travaux, rentrée, démarches. Chaque étape devient une tâche.</p></div></header>
      {groups.map(([label, status]) => {
        const list = projects.filter((p) => p.status === status)
        return list.length > 0 && (
          <section key={status}><h2>{label} <span className="count">{list.length}</span></h2>
            {list.map((p) => (
              <Link key={p.id} href={`/projets/${p.id}`} className={`project scope-${p.scope}`}>
                <span><strong>{p.title}</strong>{p.due && <small className={p.status === 'active' && p.due < now ? 'late' : ''}>{capitalize(relativeDay(p.due, now))}</small>}</span>
                <div className="bar"><i style={{ width: `${(100 * p.done) / Math.max(1, p.open + p.done)}%` }} /></div>
                {p.proposed.length > 0 && <small className="taken">{p.proposed.length} {p.proposed.length > 1 ? 'étapes proposées' : 'étape proposée'}, à valider</small>}
                <small>{p.open + p.done ? `${p.done} sur ${p.open + p.done} fait` : 'Aucune étape'}{p.next ? `, ensuite : ${p.next.title}` : ''}</small>
              </Link>
            ))}</section>
        )
      })}
      <details className="panel" open={!projects.length}><summary>Nouveau projet</summary><ProjectForm /></details>
    </div>
  )
}
