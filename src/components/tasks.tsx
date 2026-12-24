'use client'

import { useOptimistic, useState, useTransition } from 'react'
import Link from 'next/link'
import { addDays, relativeDay, capitalize, formatTime } from '@/lib/dates'
import { addTask, deleteTask, editTask, planTask, savePlan, toggleTask } from '@/server/actions'
import type { Member, TaskRow } from '@/server/service'
import { ActionForm, Field, ScopeField } from './form'
import { Checklist } from './checklist'
import { Icon } from './icons'
import { ScopeTag } from './scope'

type People = Pick<Member, 'id' | 'name' | 'color'>[]

export function Avatar({ person }: { person: People[number] }) {
  return <span className="avatar" style={{ '--c': person.color } as React.CSSProperties} title={person.name}>{person.name.slice(0, 1).toUpperCase()}</span>
}

function Assignee({ people, value }: { people: People; value?: string | null }) {
  return (
    <select name="assigneeId" defaultValue={value ?? ''} aria-label="Qui s’en charge">
      <option value="">Personne en particulier</option>
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}

type Shown = { people: People; today: string; showEvent?: boolean; showDue?: boolean; showProject?: boolean; /** Jour affiché : propose d'y placer la tâche. */ day?: string }

export function TaskItem({ task, people, today, showEvent = true, showDue = true, showProject = true, day }: { task: TaskRow } & Shown) {
  const [, start] = useTransition()
  const [done, setDone] = useOptimistic(task.status === 'done')
  const [editing, setEditing] = useState(false)
  const person = people.find((p) => p.id === task.assigneeId)
  const late = !done && task.due && task.due < today
  return (
    <li className={`task scope-${task.scope} ${done ? 'done' : ''}`}>
      <div className="task-line">
        <input
          type="checkbox" checked={done} aria-label={`Terminé : ${task.title}`}
          onChange={(e) => { const next = e.target.checked; start(async () => { setDone(next); await toggleTask(task.id, next) }) }}
        />
        <button type="button" className="task-body" onClick={() => setEditing(!editing)} aria-expanded={editing}>
          <span className="task-title">{task.priority && task.plannedOn && <b className="star" aria-label="Priorité">★ </b>}{task.title}</span>
          <span className="task-meta">
            {showProject && <ScopeTag scope={task.scope} />}
            {showDue && task.due && task.due !== day && <span className={late ? 'late' : ''}>{capitalize(relativeDay(task.due, today))}</span>}
            {!day && task.plannedOn && !done && <span>Prévu {relativeDay(task.plannedOn, today)}{task.plannedAt && ` à ${formatTime(task.plannedAt)}`}</span>}
            {day && task.minutes && <span>{task.minutes} min</span>}
            {task.items.length > 0 && <span>{task.items.filter((i) => i.done).length} sur {task.items.length}</span>}
            {showEvent && task.eventTitle && <span>Pour {task.eventTitle}</span>}
            {showProject && task.projectTitle && <span>Projet {task.projectTitle}</span>}
          </span>
        </button>
        {person && <Avatar person={person} />}
      </div>
      {(editing || (!showProject && task.items.length > 0)) && <Checklist task={task} editing={editing} />}
      {editing && (
        <div className="task-edit">
          {day && <Plan task={task} day={day} onDone={() => setEditing(false)} />}
          <ActionForm action={editTask} onDone={() => setEditing(false)}>
            <input type="hidden" name="id" value={task.id} />
            <Field label="Tâche"><input name="title" defaultValue={task.title} required /></Field>
            <div className="grid2">
              <Field label="Pour le"><input type="date" name="due" defaultValue={task.due ?? ''} /></Field>
              {task.scope === 'family' && <Field label="Qui"><Assignee people={people} value={task.assigneeId} /></Field>}
            </div>
            {!task.projectId && !task.eventId && <div className="field"><span>Espace</span><ScopeField value={task.scope} /></div>}
            <Field label="Notes"><textarea name="notes" rows={2} defaultValue={task.notes} /></Field>
            <div className="row"><button className="button primary">Enregistrer</button>
              {task.eventId && <Link className="button" href={`/evenements/${task.eventId}`}>Voir l’événement</Link>}
              {showProject && task.projectId && <Link className="button" href={`/projets/${task.projectId}`}>Voir le projet</Link>}</div>
          </ActionForm>
          <ActionForm action={deleteTask}><input type="hidden" name="id" value={task.id} /><button className="link danger">Supprimer la tâche</button></ActionForm>
        </div>
      )}
    </li>
  )
}

const DURATIONS = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h'], [240, '4 h']] as const

function Plan({ task, day, onDone }: { task: TaskRow; day: string; onDone: () => void }) {
  const here = task.plannedOn === day
  return (
    <>
      <ActionForm action={savePlan} onDone={onDone}>
        <input type="hidden" name="id" value={task.id} /><input type="hidden" name="plannedOn" value={day} />
        <div className="grid2">
          <Field label="Heure"><input type="time" name="plannedAt" defaultValue={here ? task.plannedAt ?? '' : ''} /></Field>
          <Field label="Durée"><select name="minutes" defaultValue={task.minutes ?? 30}>
            {task.minutes && !DURATIONS.some(([m]) => m === task.minutes) && <option value={task.minutes}>{task.minutes} min</option>}
            {DURATIONS.map(([m, label]) => <option key={m} value={m}>{label}</option>)}</select></Field>
        </div>
        <label className="check"><input type="checkbox" name="priority" defaultChecked={here && task.priority} />Priorité du jour</label>
        <div><button className="button primary">Placer dans la journée</button></div>
      </ActionForm>
      <div className="row">
        <ActionForm action={() => planTask(task.id, { plannedOn: addDays(day, 1), plannedAt: null })}><button className="button">Reporter au lendemain</button></ActionForm>
        {here && <ActionForm action={() => planTask(task.id, { plannedOn: null })}><button className="button">Retirer du jour</button></ActionForm>}
      </div>
      <hr />
    </>
  )
}

export function TaskList(props: { tasks: TaskRow[] } & Shown) {
  const { tasks, ...rest } = props
  return <ul className="tasks">{tasks.map((task) => <TaskItem key={task.id} task={task} {...rest} />)}</ul>
}

export function QuickTask({ people, due, day, project, scope }: { scope?: string; people: People; due?: string; day?: string; project?: { id: string; scope: string } }) {
  const [more, setMore] = useState(false)
  return (
    <ActionForm action={addTask} reset className="quick">
      <div className="quick-line">
        <input name="title" placeholder="Ajouter une tâche" aria-label="Nouvelle tâche" required maxLength={200} onFocus={() => setMore(true)} />
        <button className="button primary" aria-label="Ajouter la tâche"><Icon name="plus" /></button>
      </div>
      <div className="quick-more" hidden={!more}>
        {project ? <><input type="hidden" name="projectId" value={project.id} /><input type="hidden" name="scope" value={project.scope} /></> : <ScopeField value={scope} />}
        {day ? <><input type="hidden" name="plannedOn" value={day} /><input type="time" name="plannedAt" aria-label="Heure, facultative" /></> : <input type="date" name="due" defaultValue={due} aria-label="Pour le" />}
        {(!project || project.scope === 'family') && <Assignee people={people} />}
      </div>
    </ActionForm>
  )
}
