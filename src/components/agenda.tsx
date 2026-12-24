import Link from 'next/link'
import { formatTime } from '@/lib/dates'
import type { Member, Occurrence } from '@/server/service'
import { ScopeTag } from './scope'
import { Avatar } from './tasks'

export function AgendaList({ items, people }: { items: Occurrence[]; people: Member[] }) {
  return (
    <ul className="agenda">
      {items.map(({ event, date }) => (
        <li key={event.id + date} className={`scope-${event.scope}`}>
          <Link href={`/evenements/${event.id}${event.recurrence ? `?date=${date}` : ''}`}>
            <span className="when">{event.startTime ? formatTime(event.startTime) : 'Journée'}</span>
            <span className="what"><strong>{event.title}</strong><small><ScopeTag scope={event.scope} /> {event.location}</small></span>
            <span className="who">{people.filter((p) => event.memberIds.includes(p.id)).map((p) => <Avatar key={p.id} person={p} />)}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
