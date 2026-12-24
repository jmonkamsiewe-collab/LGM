import type { Metadata } from 'next'
import { EventForm } from '@/components/event-form'
import { isDate } from '@/lib/dates'
import { pageContext } from '@/server/page'

export const metadata: Metadata = { title: 'Nouvel événement' }

export default async function NewEventPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams
  const { actor, now, members } = await pageContext()
  return (
    <div className="narrow">
      <header className="page-head"><h1>Nouvel événement</h1></header>
      <EventForm people={members} date={date && isDate(date) ? date : now} me={actor.memberId} />
    </div>
  )
}
