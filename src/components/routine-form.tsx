'use client'

import { useState } from 'react'
import { STARTERS, type Starter } from '@/lib/routine'
import { addRoutine } from '@/server/actions'
import type { Member } from '@/server/service'
import { PeopleField, Weekdays } from './event-form'
import { ActionForm, Field, ScopeField } from './form'

export function RoutineForm({ people, me, startOpen }: { people: Member[]; me: string; startOpen: boolean }) {
  // État local : le panneau reste ouvert après un ajout, pour enchaîner.
  const [open, setOpen] = useState(startOpen)
  const [starter, setStarter] = useState<Starter>()
  const [round, setRound] = useState(0)
  const [added, setAdded] = useState(0)
  const pick = (s?: Starter) => { setStarter(s); setRound(round + 1) }
  return (
    <details className="panel" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Ajouter une activité régulière</summary>
      <div className="starters">
        {STARTERS.map((s) => <button type="button" key={s.label} aria-pressed={starter === s} onClick={() => pick(s)}>{s.label}</button>)}
      </div>
      <ActionForm action={addRoutine} className="stack" key={round} onDone={() => { setAdded(added + 1); pick() }}>
        <Field label="Quoi"><input name="title" required maxLength={200} defaultValue={starter?.label} placeholder="École de Léo" /></Field>
        <div className="field"><span>Quels jours</span><Weekdays value={starter?.days ?? []} /></div>
        <div className="grid2">
          <Field label="De"><input type="time" name="startTime" defaultValue={starter?.start} /></Field>
          <Field label="À"><input type="time" name="endTime" defaultValue={starter?.end} /></Field>
        </div>
        <div className="field"><span>Avec</span><PeopleField people={people} value={starter?.scope === 'family' ? [] : [me]} /></div>
        <Field label="À préparer la veille" hint="Sépare par des virgules. Chaque élément devient une tâche, la veille de chaque date."><input name="eve" defaultValue={starter?.eve} placeholder="Préparer le sac, le goûter" /></Field>
        <div className="grid2">
          <Field label="Rythme"><select name="interval"><option value="1">Chaque semaine</option><option value="2">Une semaine sur deux</option></select></Field>
          <div className="field"><span>Visible par</span><ScopeField value={starter?.scope} /></div>
        </div>
        <button className="button primary">Ajouter à la routine</button>
      </ActionForm>
      {added > 0 && <p className="ok" role="status">C’est ajouté. Tu peux enchaîner avec la suivante.</p>}
    </details>
  )
}
