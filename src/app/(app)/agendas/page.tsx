import type { Metadata } from 'next'
import { ActionForm, Field, ScopeField } from '@/components/form'
import { ScopeTag } from '@/components/scope'
import { capitalize, format, formatTime, since } from '@/lib/dates'
import { addCalendar, refreshCalendar, removeCalendar, removeDuplicates, setCalendarScope, unhideCalendar } from '@/server/actions'
import { listCalendars, listDuplicates } from '@/server/calendars'
import { pageContext } from '@/server/page'

export const metadata: Metadata = { title: 'Google Agenda' }
export const maxDuration = 60

export default async function CalendarsPage() {
  const { actor } = await pageContext()
  const calendars = await listCalendars(actor)
  const duplicates = calendars.length ? await listDuplicates(actor) : []
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Google Agenda</h1>
        <p className="muted">Tes rendez-vous Google arrivent ici et se mettent à jour tout seuls, environ une fois par heure. Maisonnée n’écrit rien dans Google.</p></div></header>
      {calendars.map((c) => (
        <section key={c.id} className="feed">
          <h2>{c.name} <ScopeTag scope={c.scope} /></h2>
          {c.error && <p className="error" role="alert">{c.error}</p>}
          <p>{c.syncedAt ? `Mis à jour ${since(c.syncedAt)}` : 'Pas encore lu'}, {c.upcoming} {c.upcoming > 1 ? 'événements ou routines' : 'événement ou routine'} à venir.</p>
          <ActionForm action={refreshCalendar}><input type="hidden" name="id" value={c.id} /><button className="button">Actualiser maintenant</button></ActionForm>
          <details className="panel"><summary>Réglages de cet agenda</summary>
            <ActionForm action={setCalendarScope} className="stack" key={c.scope}><input type="hidden" name="id" value={c.id} />
              <div className="field"><span>Classer ses événements en</span><ScopeField value={c.scope} /><small>Ceux que tu as reclassés un par un ne changent pas.</small></div>
              <button className="button">Enregistrer</button></ActionForm>
            {c.hidden > 0 && <ActionForm action={unhideCalendar}><input type="hidden" name="id" value={c.id} /><button className="link">Réafficher ce que j’ai retiré dans Maisonnée ({c.hidden})</button></ActionForm>}
            <ActionForm action={removeCalendar} confirm={`Arrêter la synchronisation de « ${c.name} » ?`} className="stack"><input type="hidden" name="id" value={c.id} />
              <label className="check"><input type="checkbox" name="erase" /> <span>Retirer aussi ses événements de Maisonnée</span></label>
              <button className="button danger">Arrêter la synchronisation</button></ActionForm>
          </details>
        </section>
      ))}
      {duplicates.length > 0 && (
        <section>
          <h2>Doublons possibles <span className="count">{duplicates.length}</span></h2>
          <p className="muted">Ces événements ont été saisis ou importés à part, alors que Google les apporte déjà. La version de Google reste ; celle-ci est supprimée avec ses préparatifs.</p>
          <ActionForm action={removeDuplicates} key={duplicates.map((d) => d.event.id).join()}>
            <div className="picks">{duplicates.map(({ event, date }) => (
              <label key={event.id} className="check"><input type="checkbox" name="event" value={event.id} defaultChecked /><span><strong>{event.title}</strong>
                <small>{capitalize(format(date, 'long'))}{event.startTime && `, ${formatTime(event.startTime)}`}{event.recurrence && ', se répète'}</small></span></label>
            ))}</div>
            <button className="button">Supprimer les doublons cochés</button>
          </ActionForm>
        </section>
      )}
      <details className="panel" open={!calendars.length}>
        <summary>{calendars.length ? 'Ajouter un autre agenda' : 'Relier mon agenda'}</summary>
        <p>À faire une seule fois, sur un ordinateur : l’application Google Agenda du téléphone ne donne pas cette adresse.</p>
        <ol className="steps">
          <li>Ouvre <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">les paramètres de Google Agenda</a>.</li>
          <li>Dans la colonne de gauche, sous « Paramètres de mes agendas », choisis l’agenda.</li>
          <li>Clique sur « Intégrer l’agenda ».</li>
          <li>Copie l’« Adresse secrète au format iCal », puis colle-la ici.</li>
        </ol>
        <ActionForm action={addCalendar} reset className="stack">
          <Field label="Adresse secrète au format iCal" hint="Elle permet de lire tout ton agenda : ne la partage nulle part ailleurs. Maisonnée ne la réaffiche jamais.">
            <input name="url" type="url" required autoComplete="off" spellCheck={false} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" /></Field>
          <div className="field"><span>Classer ses événements en</span><ScopeField value="personal" /><small>Famille est visible par tout le foyer. Perso et Pro ne le sont que par toi. Chaque événement peut être reclassé ensuite.</small></div>
          <button className="button primary">Synchroniser cet agenda</button>
        </ActionForm>
        <p className="muted">Si l’adresse secrète n’apparaît pas, l’agenda est sans doute géré par une entreprise ou une école qui l’a désactivée.</p>
      </details>
    </div>
  )
}
