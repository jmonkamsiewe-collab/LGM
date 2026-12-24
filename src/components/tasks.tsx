'use client'

import { useOptimistic, useState, useTransition } from 'react'
import Link from 'next/link'
import { relativeDay, capitalize } from '@/lib/dates'
import { addTask, deleteTask, editTask, toggleTask } from '@/server/actions'
import type { Member, TaskRow } from '@/server/service'
import { ActionForm, Field, ScopeField } from './form'
import { Icon } from './icons'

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

type Shown = { people: People; today: string; showEvent?: boolean; showDue?: boolean; showProject?: boolean }

export function TaskItem({ task, people, today, showEvent = true, showDue = true, showProject = true }: { task: TaskRow } & Shown) {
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
          <span className="task-title">{task.title}</span>
          <span className="task-meta">
            {showDue && task.due && <span className={late ? 'late' : ''}>{capitalize(relativeDay(task.due, today))}</span>}
            {showEvent && task.eventTitle && <span>Pour {task.eventTitle}</span>}
            {showProject && task.projectTitle && <span>Projet {task.projectTitle}</span>}
          </span>
        </button>
        {person && <Avatar person={person} />}
      </div>
      {editing && (
        <div className="task-edit">
          <ActionForm action={editTask} onDone={() => setEditing(false)}>
            <input type="hidden" name="id" value={task.id} />
            <Field label="Tâche"><input name="title" defaultValue={task.title} required /></Field>
            <div className="grid2">
              <Field label="Pour le"><input type="date" name="due" defaultValue={task.due ?? ''} /></Field>
              {task.scope === 'family' && <Field label="Qui"><Assignee people={people} value={task.assigneeId} /></Field>}
            </div>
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

export function TaskList(props: { tasks: TaskRow[] } & Shown) {
  const { tasks, ...rest } = props
  return <ul className="tasks">{tasks.map((task) => <TaskItem key={task.id} task={task} {...rest} />)}</ul>
}

export function QuickTask({ people, due, project }: { people: People; due?: string; project?: { id: string; scope: string } }) {
  const [more, setMore] = useState(false)
  return (
    <ActionForm action={addTask} reset className="quick">
      <div className="quick-line">
        <input name="title" placeholder="Ajouter une tâche" aria-label="Nouvelle tâche" required maxLength={200} onFocus={() => setMore(true)} />
        <button className="button primary" aria-label="Ajouter la tâche"><Icon name="plus" /></button>
      </div>
      <div className="quick-more" hidden={!more}>
        {project ? <><input type="hidden" name="projectId" value={project.id} /><input type="hidden" name="scope" value={project.scope} /></> : <ScopeField />}
        <input type="date" name="due" defaultValue={due} aria-label="Pour le" />
        {(!project || project.scope === 'family') && <Assignee people={people} />}
      </div>
    </ActionForm>
  )
}
