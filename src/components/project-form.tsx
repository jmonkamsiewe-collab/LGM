import { saveProject } from '@/server/actions'
import type { Project } from '@/server/service'
import { ActionForm, Field, ScopeField } from './form'

export function ProjectForm({ project, scope }: { project?: Project; scope?: string }) {
  return (
    <ActionForm action={saveProject} className="stack" done={project && 'Projet enregistré.'}>
      {project && <input type="hidden" name="id" value={project.id} />}
      <Field label="Nom"><input name="title" required maxLength={200} defaultValue={project?.title} placeholder="Refaire la chambre de Léo" /></Field>
      <div className="grid2">
        <Field label="Terminé pour le"><input type="date" name="due" defaultValue={project?.due ?? ''} /></Field>
        {project && <Field label="État"><select name="status" defaultValue={project.status}><option value="active">En cours</option><option value="paused">En pause</option><option value="done">Terminé</option></select></Field>}
      </div>
      <Field label="But et contraintes" hint="Ton assistant s’en sert pour proposer des étapes."><textarea name="notes" rows={3} maxLength={4000} defaultValue={project?.notes} placeholder="800 € maximum, avant la rentrée" /></Field>
      <div className="field"><span>Visible par</span><ScopeField value={project?.scope ?? scope} /></div>
      <button className="button primary">{project ? 'Enregistrer' : 'Créer le projet'}</button>
    </ActionForm>
  )
}
