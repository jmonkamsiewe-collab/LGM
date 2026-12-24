'use client'

import { useState } from 'react'
import { formatSpan } from '@/lib/dates'
import { deleteIdea, planRitual } from '@/server/actions'
import type { FreeSlot } from '@/server/service'
import { ActionForm, Field } from './form'
import { Icon } from './icons'

type Idea = { id?: string; title: string; place: string; why: string; budget: string }

/** Choisir une date, puis une idée, puis poser le tout au calendrier. */
export function Planner({ ritualId, title, slots, ideas, assisted }: { assisted: boolean; ritualId: string; title: string; slots: FreeSlot[]; ideas: Idea[] }) {
  const [idea, setIdea] = useState<Idea>()
  const notes = idea ? [idea.why, idea.budget && `Budget : ${idea.budget}`].filter(Boolean).join('\n') : ''
  return (
    <>
      <section>
        <h2>Quelle idée ?</h2>
        <ul className="ideas">
          {ideas.map((i) => (
            <li key={i.id ?? i.title} className={idea === i ? 'on' : ''}>
              <button type="button" aria-pressed={idea === i} onClick={() => setIdea(idea === i ? undefined : i)}>
                <strong>{i.title}</strong>{i.place && <span>{i.place}</span>}{i.why && <small>{i.why}</small>}{i.budget && <small>{i.budget}</small>}
              </button>
              {i.id && <ActionForm action={deleteIdea}><input type="hidden" name="ritualId" value={ritualId} /><input type="hidden" name="id" value={i.id} />
                <button className="link" aria-label={`Écarter ${i.title}`}><Icon name="close" size={16} /></button></ActionForm>}
            </li>
          ))}
        </ul>
      </section>
      <ActionForm action={planRitual} className="stack" key={idea ? idea.id ?? idea.title : ''}>
        <input type="hidden" name="id" value={ritualId} />
        <h2>Quelle date ?</h2>
        <div className="slots">
          {slots.map((s, n) => (
            <label key={s.start} className={s.conflicts.length ? 'busy' : ''}>
              <input type="radio" name="slot" value={`${s.start}/${s.end}`} defaultChecked={n === 0} />
              <span><strong>{formatSpan(s.start, s.end)}</strong><small>{s.conflicts.length ? s.conflicts.join(', ') : 'Libre'}</small></span>
            </label>
          ))}
        </div>
        <div className="grid2">
          <Field label="Titre"><input name="title" required maxLength={200} defaultValue={idea?.title ?? title} /></Field>
          <Field label="Lieu"><input name="location" maxLength={300} defaultValue={idea?.place} /></Field>
        </div>
        <Field label="Notes"><textarea name="notes" rows={2} defaultValue={notes} /></Field>
        <button className="button primary">{assisted ? 'Planifier et ouvrir le projet' : 'Planifier avec les préparatifs'}</button>
      </ActionForm>
    </>
  )
}
