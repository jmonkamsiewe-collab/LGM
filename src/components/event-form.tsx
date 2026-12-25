'use client'

import { useState } from 'react'
import { weekday } from '@/lib/dates'
import { offsetLabel } from '@/lib/prep'
import { addSteps, saveEvent, saveLinkedEvent } from '@/server/actions'
import type { Event, Member, TemplateOption } from '@/server/service'
import { ActionForm, Field, ScopeField } from './form'

const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']

export function Weekdays({ value }: { value: number[] }) {
  return (
    <div className="weekdays" role="group" aria-label="Jours de la semaine">
      {DAYS.map((d, i) => (
        <label key={i}><input type="checkbox" name="byWeekday" value={i + 1} aria-label={DAY_NAMES[i]} defaultChecked={value.includes(i + 1)} /><span>{d}</span></label>
      ))}
    </div>
  )
}

export function PeopleField({ people, value }: { people: Member[]; value: string[] }) {
  return (
    <div className="people">
      {people.map((p) => (
        <label key={p.id} style={{ '--c': p.color } as React.CSSProperties}>
          <input type="checkbox" name="memberIds" value={p.id} defaultChecked={value.includes(p.id)} /><span>{p.name}</span>
        </label>
      ))}
    </div>
  )
}

export function EventForm({ event, people, date, me }: { event?: Event; people: Member[]; date: string; me: string }) {
  const [allDay, setAllDay] = useState(event ? !event.startTime : false)
  const [start, setStart] = useState(event?.startDate ?? date)
  const [end, setEnd] = useState(event?.endDate ?? date)
  const [freq, setFreq] = useState<string>(event?.recurrence?.freq ?? '')
  const rule = event?.recurrence
  return (
    <ActionForm action={saveEvent} className="stack">
      {event && <input type="hidden" name="id" value={event.id} />}
      <Field label="Quoi"><input name="title" defaultValue={event?.title} placeholder="Piscine de Léo, réunion d’équipe…" required maxLength={200} autoFocus={!event} /></Field>
      <div className="field"><span>Visible par</span><ScopeField value={event?.scope} />
        <small>Perso et Pro restent privés. Le foyer voit au plus que tu es « occupé » en cherchant une date.</small></div>
      <label className="check"><input type="checkbox" name="allDay" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Journée entière</label>
      <div className="grid2">
        <Field label="Début"><input type="date" name="startDate" value={start} required onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value) }} /></Field>
        <Field label="Fin"><input type="date" name="endDate" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
        {!allDay && <>
          <Field label="De"><input type="time" name="startTime" defaultValue={event?.startTime ?? '09:00'} required /></Field>
          <Field label="À"><input type="time" name="endTime" defaultValue={event ? event.endTime ?? '' : '10:00'} /></Field>
        </>}
      </div>
      <Field label="Se répète">
        <select name="freq" value={freq} onChange={(e) => setFreq(e.target.value)}>
          <option value="">Une seule fois</option><option value="daily">Chaque jour</option><option value="weekly">Chaque semaine</option>
          <option value="monthly">Chaque mois</option><option value="yearly">Chaque année</option>
        </select>
      </Field>
      {freq && (
        <div className="inset">
          {freq === 'weekly' && (
            <Weekdays value={rule?.byWeekday ?? (start ? [weekday(start)] : [])} />
          )}
          <div className="grid2">
            <Field label="Intervalle" hint="2 = une fois sur deux"><input type="number" name="interval" min={1} max={52} defaultValue={rule?.interval ?? 1} /></Field>
            <Field label="Jusqu’au (facultatif)"><input type="date" name="until" min={start} defaultValue={rule?.until} /></Field>
          </div>
        </div>
      )}
      <div className="field"><span>Avec</span>
        <PeopleField people={people} value={event?.memberIds ?? [me]} />
      </div>
      <Field label="Lieu"><input name="location" defaultValue={event?.location} maxLength={300} /></Field>
      <Field label="Notes"><textarea name="notes" rows={3} defaultValue={event?.notes} /></Field>
      <button className="button primary">{event ? 'Enregistrer' : 'Ajouter à l’agenda'}</button>
    </ActionForm>
  )
}

/** Événement synchronisé : la date, le titre et le lieu se changent dans Google. */
export function LinkedEventForm({ event, people }: { event: Event; people: Member[] }) {
  return (
    <ActionForm action={saveLinkedEvent} className="stack">
      <input type="hidden" name="id" value={event.id} />
      <div className="field"><span>Visible par</span><ScopeField value={event.scope} /></div>
      <div className="field"><span>Avec</span><PeopleField people={people} value={event.memberIds} /></div>
      <Field label="Notes"><textarea name="notes" rows={3} defaultValue={event.notes} /></Field>
      <button className="button primary">Enregistrer</button>
    </ActionForm>
  )
}

export function TemplatePicker({ eventId, initial, options }: { eventId: string; initial: string; options: TemplateOption[] }) {
  const [key, setKey] = useState(initial)
  const chosen = options.find((o) => o.key === key)
  return (
    <ActionForm action={addSteps} className="stack">
      <input type="hidden" name="id" value={eventId} />
      <Field label="Partir d’un modèle">
        <select value={key} onChange={(e) => setKey(e.target.value)}>
          <option value="">Choisir…</option>
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </Field>
      {chosen && <>
        <ul className="picks" key={key}>
          {chosen.steps.map((s) => (
            <li key={s.title}><label className="check"><input type="checkbox" name="step" value={JSON.stringify(s)} defaultChecked /> <span>{s.title}</span> <em>{offsetLabel(s.daysBefore)}</em></label></li>
          ))}
        </ul>
        <button className="button primary">Ajouter ces préparatifs</button>
      </>}
    </ActionForm>
  )
}
