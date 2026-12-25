import Link from 'next/link'
import { TemplatePicker } from '@/components/event-form'
import { ActionForm, AskAssistant, Field } from '@/components/form'
import { Icon } from '@/components/icons'
import { Avatar, TaskList } from '@/components/tasks'
import { diffDays, format, formatSpan, formatTime } from '@/lib/dates'
import { guessTemplate, offsetLabel } from '@/lib/prep'
import { describe } from '@/lib/recurrence'
import { addStep, deleteEvent, launchEvent, removeStep, resumeRoutine, saveTemplate, skipOccurrence } from '@/server/actions'
import { calendarName } from '@/server/calendars'
import { orNotFound, pageContext } from '@/server/page'
import { childAges, eventProject, getEvent, listSteps, listTasks, templateOptions, type TaskRow } from '@/server/service'

const SCOPE = { family: 'Famille', personal: 'Perso', work: 'Pro' }

/** Frise des préparatifs, d'aujourd'hui au jour J. */
function Timeline({ tasks, now, date }: { tasks: TaskRow[]; now: string; date: string }) {
  const dated = tasks.filter((t) => t.due && t.due <= date)
  const start = dated.reduce((min, t) => (t.due! < min ? t.due! : min), now)
  const total = diffDays(start, date)
  if (total < 2 || !dated.length) return null
  const at = (d: string) => `${(diffDays(start, d) / total) * 100}%`
  const days = [...new Set(dated.map((t) => t.due!))]
  return (
    <div className="timeline" aria-hidden>
      <div className="track"><i style={{ width: at(now) }} /></div>
      {days.map((d) => {
        const list = dated.filter((t) => t.due === d)
        const done = list.every((t) => t.status === 'done')
        return <span key={d} className={`stop ${done ? 'done' : d < now ? 'late' : ''}`} style={{ left: at(d) }} title={list.map((t) => t.title).join('\n')}>{list.length > 1 ? list.length : ''}</span>
      })}
      <span className="label" style={{ left: 0 }}>{start === now ? 'Aujourd’hui' : format(start, 'day')}</span>
      <span className="label end">{format(date, 'day')}</span>
    </div>
  )
}

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ date?: string }> }) {
  const { id } = await params
  const { date } = await searchParams
  const { actor, now, members } = await pageContext()
  const event = await orNotFound(getEvent(actor, id))
  const tasks = await listTasks(actor, { eventId: id })
  const [steps, project, origin] = await Promise.all([listSteps(actor, id), eventProject(actor, id), calendarName(actor, event)])
  const people = members.filter((m) => event.memberIds.includes(m.id))
  const left = diffDays(now, event.startDate)
  const ages = childAges(people, now)
  const options = await templateOptions(actor, ages)
  const own = options.find((o) => o.label.toLowerCase() === event.title.toLowerCase())
  const cancelled = event.exdates.filter((d) => d >= now).sort()
  const done = tasks.filter((t) => t.status === 'done').length

  return (
    <div className="narrow">
      <header className={`event-head scope-${event.scope}`}>
        <p className="tag">{SCOPE[event.scope]}{!event.recurrence && left > 0 && <b> J-{left}</b>}</p>
        <h1>{event.title}</h1>
        <p>{event.recurrence ? describe(event.recurrence, event.startDate) : formatSpan(event.startDate, event.endDate)}
          {event.startTime && `, ${formatTime(event.startTime)}${event.endTime ? ` à ${formatTime(event.endTime)}` : ''}`}</p>
        {event.location && <p>{event.location}</p>}
        {origin !== null && <p className="muted">Synchronisé depuis Google Agenda{origin && ` (${origin})`}</p>}
        <p className="who">{people.map((p) => <Avatar key={p.id} person={p} />)}</p>
        {event.notes && <p className="notes">{event.notes}</p>}
        {event.recurrence && cancelled.length > 0 && (
          <ActionForm action={resumeRoutine} className="paused">
            <input type="hidden" name="id" value={id} />
            <p>{cancelled.length === 1 ? `Annulé le ${format(cancelled[0], 'day')}.` : `En pause ${cancelled.length} fois entre le ${format(cancelled[0], 'day')} et le ${format(cancelled.at(-1)!, 'day')}.`} <button className="link">Rétablir</button></p>
          </ActionForm>
        )}
        <div className="row">
          {project ? <Link className="button" href={`/projets/${project.id}`}>Voir le projet</Link>
            : <ActionForm action={launchEvent}><input type="hidden" name="id" value={id} /><button className="button">En faire un projet</button></ActionForm>}
          <Link className="button" href={`/evenements/${id}/modifier`}>Modifier</Link>
          {event.recurrence && date && !event.exdates.includes(date) && (
            <ActionForm action={skipOccurrence} confirm={`Annuler seulement le ${format(date, 'long')} ?`}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="date" value={date} />
              <button className="button">Annuler le {format(date, 'day')}</button>
            </ActionForm>
          )}
          <ActionForm action={deleteEvent} confirm={event.feedId ? 'Retirer cet événement de Maisonnée, avec ses préparatifs ? Il restera dans Google Agenda.' : event.recurrence ? 'Supprimer toute la série et ses préparatifs ?' : 'Supprimer cet événement et ses préparatifs ?'}>
            <input type="hidden" name="id" value={id} /><button className="button danger">Supprimer</button>
          </ActionForm>
        </div>
      </header>

      <section>
        <h2>Préparatifs {tasks.length > 0 && <span className="count">{done}/{tasks.length}</span>}</h2>
        {!event.recurrence && <Timeline tasks={tasks} now={now} date={event.startDate} />}
        {event.recurrence && steps.length > 0 && <p className="muted">Recréés à chaque date, deux semaines à l’avance.</p>}
        {tasks.length > 0 && <TaskList tasks={tasks} people={members} today={now} showEvent={false} />}
        {!steps.length && <p className="muted">Ajoute des étapes : chacune devient une tâche, datée à rebours de l’événement.</p>}
      </section>

      <AskAssistant label="Demander des préparatifs à mon assistant"
        prompt={`Regarde l’événement « ${event.title} » (eventId ${id}) et propose-moi une liste de préparatifs adaptée à notre foyer, à la saison et au lieu. Une fois que j’ai validé, ajoute-les à l’événement.`} />

      <details className="panel" open={!steps.length}>
        <summary>Utiliser un modèle</summary>
        <TemplatePicker eventId={id} initial={steps.length ? '' : own?.key ?? guessTemplate(event.title)} options={options} />
      </details>
      <details className="panel">
        <summary>Ajouter une étape</summary>
        <ActionForm action={addStep} reset className="stack">
          <input type="hidden" name="id" value={id} />
          <Field label="Étape"><input name="title" required maxLength={200} /></Field>
          <div className="grid2">
            <Field label="Jours"><input type="number" name="days" min={0} max={60} defaultValue={1} required /></Field>
            <Field label="Quand"><select name="when"><option value="before">avant</option><option value="after">après</option></select></Field>
          </div>
          {event.scope === 'family' && (
            <Field label="Qui"><select name="assigneeId"><option value="">Personne en particulier</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
          )}
          <button className="button primary">Ajouter</button>
        </ActionForm>
      </details>
      {steps.length > 0 && (
        <details className="panel">
          <summary>Gérer les étapes ({steps.length})</summary>
          <ul className="picks">
            {steps.map((s) => (
              <li key={s.id}><span>{s.title}</span> <em>{offsetLabel(s.daysBefore)}</em>
                <ActionForm action={removeStep}><input type="hidden" name="id" value={s.id} /><button className="link" aria-label={`Retirer : ${s.title}`}><Icon name="close" size={16} /></button></ActionForm></li>
            ))}
          </ul>
          <ActionForm action={saveTemplate} reset className="stack">
            <input type="hidden" name="id" value={id} />
            <Field label="Garder cette liste comme modèle" hint="Partagé avec le foyer, réutilisable pour les événements et les rituels. Le même nom remplace l’ancien modèle.">
              <input name="name" required maxLength={60} defaultValue={event.title} />
            </Field>
            <button className="button">Enregistrer le modèle</button>
          </ActionForm>
        </details>
      )}
    </div>
  )
}
