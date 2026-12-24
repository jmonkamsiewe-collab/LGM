'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon } from './icons'

const ITEMS = [
  ['/', 'Aujourd’hui', 'today'], ['/calendrier', 'Calendrier', 'calendar'], ['/taches', 'Tâches', 'tasks'],
  ['/rituels', 'Rituels', 'ritual'], ['/assistant', 'Assistant', 'assistant'], ['/famille', 'Foyer', 'family'],
] as const

export function Nav() {
  const path = usePathname()
  return (
    <nav className="nav" aria-label="Principal">
      {ITEMS.map(([href, label, icon]) => (
        <Link key={href} href={href} aria-current={(href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined}>
          <Icon name={icon} /><span>{label}</span>
        </Link>
      ))}
    </nav>
  )
}
