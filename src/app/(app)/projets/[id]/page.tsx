import Link from 'next/link'
import { ActionForm, AskAssistant } from '@/components/form'
import { ProjectForm } from '@/components/project-form'
import { QuickTask, TaskList } from '@/components/tasks'
import { format } from '@/lib/dates'
import { deleteProject } from '@/server/actions'
import { listGrants } from '@/server/oauth'
import { orNotFound, pageContext } from '@/server/page'
import { getProject, listTasks } from '@/server/service'

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, now, members } = await pageContext()
  const project = await orNotFound(getProject(actor, id))
  const [tasks, grants] = await Promise.all([listTasks(actor, { projectId: id }), listGrants(actor)])
  const open = tasks.filter((t) => t.status === 'open')
  const done = tasks.filter((t) => t.status === 'done')
  return (
    <div className="narrow">
      <header className={`event-head scope-${project.scope}`}>
        <Link href="/projets" className="muted">Projets</Link>
        <h1>{project.title}</h1>
        {project.due && <p className={project.status === 'active' && project.due < now ? 'late' : ''}>Pour le {format(project.due, 'long')}</p>}
        {project.notes && <p className="notes">{project.notes}</p>}
        {tasks.length > 0 && <><div className="bar"><i style={{ width: `${(100 * done.length) / tasks.length}%` }} /></div><small>{done.length} sur {tasks.length} fait</small></>}
      </header>
      <section>
        <h2>Étapes <span className="count">{open.length}</span></h2>
        <QuickTask people={members} project={project} />
        {open.length > 0 && <TaskList tasks={open} people={members} today={now} showProject={false} />}
        {!tasks.length && <p className="muted">Ajoute les étapes une par une, ou demande à ton assistant de les proposer.</p>}
      </section>
      <AskAssistant connected={grants.length > 0} label="Demander des étapes à mon assistant"
        prompt={`Avec Maisonnée, regarde le projet « ${project.title} » (projectId ${project.id}), propose les étapes qui manquent avec des dates réalistes, puis ajoute-les quand je les ai validées.`} />
      {done.length > 0 && <details className="panel"><summary>Étapes terminées <span className="count">{done.length}</span></summary><TaskList tasks={done} people={members} today={now} showProject={false} /></details>}
      <details className="panel"><summary>Modifier le projet</summary>
        <ProjectForm key={`${project.title}${project.status}${project.scope}${project.due}`} project={project} />
        <ActionForm action={deleteProject} confirm={`Supprimer « ${project.title} » et toutes ses étapes ?`}><input type="hidden" name="id" value={id} /><button className="link danger">Supprimer le projet</button></ActionForm>
      </details>
    </div>
  )
}
