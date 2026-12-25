'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon } from './icons'

const MAIN = [
  ['/', 'Ma journée', 'today'], ['/calendrier', 'Calendrier', 'calendar'], ['/taches', 'Tâches', 'tasks'],
  ['/projets', 'Projets', 'project'], ['/assistant', 'Assistant', 'assistant'],
] as const
/** Sur téléphone, regroupés dans la page « Plus » : la barre n'a que six places. */
const MORE = [['/repas', 'Repas', 'meal'], ['/wishlist', 'Wishlist', 'wish'], ['/rituels', 'Rituels', 'ritual'], ['/rythme', 'Mon rythme', 'today'], ['/agendas', 'Google Agenda', 'calendar'], ['/famille', 'Foyer', 'family']] as const

export function Nav() {
  const path = usePathname()
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href))
  const link = ([href, label, icon]: (typeof MAIN)[number] | (typeof MORE)[number]) => (
    <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></Link>
  )
  return (
    <nav className="nav" aria-label="Principal">
      {MAIN.map(link)}
      <div className="wide">{MORE.map(link)}</div>
      <Link href="/plus" className="more" aria-current={path === '/plus' || MORE.some(([href]) => active(href)) ? 'page' : undefined}><Icon name="more" /><span>Plus</span></Link>
    </nav>
  )
}
