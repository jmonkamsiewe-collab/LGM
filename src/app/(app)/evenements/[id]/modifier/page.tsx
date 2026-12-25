import type { Metadata } from 'next'
import { EventForm, LinkedEventForm } from '@/components/event-form'
import { orNotFound, pageContext } from '@/server/page'
import { getEvent } from '@/server/service'

export const metadata: Metadata = { title: 'Modifier' }

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, now, members } = await pageContext()
  const event = await orNotFound(getEvent(actor, id))
  return (
    <div className="narrow">
      <header className="page-head"><h1>Modifier</h1></header>
      {event.recurrence && <p className="muted">Les changements s’appliquent à toute la série.</p>}
      {event.feedId ? <><p className="muted">« {event.title} » vient de Google Agenda : change son titre, sa date ou son lieu là-bas.</p><LinkedEventForm event={event} people={members} /></>
        : <EventForm event={event} people={members} date={now} me={actor.memberId} />}
    </div>
  )
}
