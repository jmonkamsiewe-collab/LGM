'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'
import { Icon } from './icons'

const MAIN = [
  ['/', 'Aujourd’hui', 'today'], ['/calendrier', 'Calendrier', 'calendar'], ['/taches', 'Tâches', 'tasks'],
  ['/projets', 'Projets', 'project'], ['/assistant', 'Assistant', 'assistant'],
] as const
/** Sur téléphone, regroupés sous « Plus » : la barre n'a que six places. */
const MORE = [['/wishlist', 'Wishlist', 'wish'], ['/rituels', 'Rituels', 'ritual'], ['/famille', 'Foyer', 'family']] as const

export function Nav() {
  const path = usePathname()
  const sheet = useRef<HTMLDetailsElement>(null)
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href))
  const close = () => { if (sheet.current) sheet.current.open = false }
  const link = ([href, label, icon]: (typeof MAIN)[number] | (typeof MORE)[number]) => (
    <Link key={href} href={href} onClick={close} aria-current={active(href) ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></Link>
  )
  return (
    <nav className="nav" aria-label="Principal">
      {MAIN.map(link)}
      <div className="wide">{MORE.map(link)}</div>
      <details ref={sheet} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close() }}>
        <summary data-on={MORE.some(([href]) => active(href)) || undefined}><Icon name="more" /><span>Plus</span></summary>
        <div className="sheet">{MORE.map(link)}</div>
      </details>
    </nav>
  )
}
