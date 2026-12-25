import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon } from '@/components/icons'

export const metadata: Metadata = { title: 'Plus' }

const PAGES = [
  ['/repas', 'Repas', 'meal', 'La semaine, puis la liste de courses'],
  ['/wishlist', 'Wishlist', 'wish', 'Achats, cadeaux, lieux et activités'],
  ['/rythme', 'Mon rythme', 'today', 'Heures de forme, travail, pauses et marge'],
  ['/rituels', 'Rituels', 'ritual', 'Le week-end du mois et les autres rendez-vous réguliers'],
  ['/agendas', 'Google Agenda', 'calendar', 'Synchroniser tes rendez-vous automatiquement'],
  ['/famille', 'Foyer', 'family', 'Membres, rappels et invitations'],
] as const

export default function MorePage() {
  return (
    <div className="narrow">
      <header className="page-head"><h1>Plus</h1></header>
      <nav className="menu" aria-label="Autres pages">
        {PAGES.map(([href, label, icon, hint]) => <Link key={href} href={href}><Icon name={icon} /><span><strong>{label}</strong><small>{hint}</small></span></Link>)}
      </nav>
    </div>
  )
}
