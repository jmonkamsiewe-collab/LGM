import Link from 'next/link'
import { ActionForm } from '@/components/form'
import { ScopeTag } from '@/components/scope'
import { ProjectForm } from '@/components/project-form'
import { QuickTask, TaskList } from '@/components/tasks'
import { ProjectComposer, Thread } from '@/components/thread'
import { progress } from '@/lib/checklist'
import { format } from '@/lib/dates'
import { deleteProject, settleProposals } from '@/server/actions'
import { orNotFound, pageContext } from '@/server/page'
import { listRequests } from '@/server/requests'
import { getProject, listProjects, listTasks } from '@/server/service'

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, now, members } = await pageContext()
  const project = await orNotFound(getProject(actor, id))
  const [tasks, requests, all] = await Promise.all([listTasks(actor, { projectId: id }), listRequests(actor, id), listProjects(actor)])
  const proposed = all.find((p) => p.id === id)?.proposed ?? []
  const [origin, originId] = project.source?.split(':') ?? []
  const open = tasks.filter((t) => t.status === 'open')
  const done = tasks.filter((t) => t.status === 'done')
  const count = progress(tasks)
  return (
    <div className="narrow">
      <header className={`event-head scope-${project.scope}`}>
        <Link href="/projets" className="muted">Projets</Link>
        <p><ScopeTag scope={project.scope} /></p>
        <h1>{project.title}</h1>
        {project.due && <p className={project.status === 'active' && project.due < now ? 'late' : ''}>Pour le {format(project.due, 'long')}</p>}
        {origin && <p><Link href={origin === 'repas' ? `/repas?semaine=${originId}` : `/evenements/${originId}`}>{origin === 'repas' ? 'Voir les repas' : 'Voir dans le calendrier'}</Link></p>}
        {project.notes && <p className="notes">{project.notes}</p>}
        {tasks.length > 0 && <><div className="bar"><i style={{ width: `${(100 * count.done) / count.total}%` }} /></div><small>{count.done} sur {count.total} fait</small></>}
      </header>
      {proposed.length > 0 && (
        <section>
          <h2>Étapes proposées <span className="count">{proposed.length}</span></h2>
          <p className="muted">Rien n’est encore ajouté. Décoche ce que tu as déjà ou ne veux pas, ou explique plus bas ce qu’il faut changer.</p>
          <ActionForm action={settleProposals} key={proposed.map((s) => s.id).join()}>
            <input type="hidden" name="id" value={id} />
            {proposed.map((s) => <input key={s.id} type="hidden" name="shown" value={s.id} />)}
            <div className="picks">{proposed.map((s) => (s.items.length ? (
              <fieldset key={s.id} className="shelf"><legend>{s.title}</legend>{s.notes && <small>{s.notes}</small>}
                {s.items.map((item, i) => <label key={i} className="check"><input type="checkbox" name="item" value={`${s.id}:${i}`} defaultChecked /><span>{item}</span></label>)}</fieldset>
            ) : (
              <label key={s.id} className="check"><input type="checkbox" name="step" value={s.id} defaultChecked /><span><strong>{s.title}</strong>
                {(s.due || s.notes) && <small>{[s.due && format(s.due, 'long'), s.notes].filter(Boolean).join(', ')}</small>}</span></label>
            )))}</div>
            <div className="row"><button className="button primary">Ajouter ce qui est coché</button><button className="button" name="decision" value="refuse">Tout refuser</button></div>
          </ActionForm>
        </section>
      )}
      <section>
        <h2>Étapes <span className="count">{open.length}</span></h2>
        <QuickTask people={members} project={project} />
        {open.length > 0 && <TaskList tasks={open} people={members} today={now} showProject={false} />}
        {!tasks.length && !proposed.length && <p className="muted">Ajoute les étapes une par une, ou prépare le plan avec ton assistant.</p>}
      </section>
      <section>
        <h2>Avec mon assistant</h2>
        <Thread actor={actor} requests={requests.slice(-8)} project={project} />
        <ProjectComposer key={requests.length ? 'suite' : 'debut'} projectId={id} started={requests.length > 0} />
      </section>
      {done.length > 0 && <details className="panel"><summary>Étapes terminées <span className="count">{done.length}</span></summary><TaskList tasks={done} people={members} today={now} showProject={false} /></details>}
      <details className="panel"><summary>Modifier le projet</summary>
        <ProjectForm key={`${project.title}${project.status}${project.scope}${project.due}`} project={project} />
        <ActionForm action={deleteProject} confirm={`Supprimer « ${project.title} » et toutes ses étapes ?`}><input type="hidden" name="id" value={id} /><button className="link danger">Supprimer le projet</button></ActionForm>
      </details>
    </div>
  )
}
