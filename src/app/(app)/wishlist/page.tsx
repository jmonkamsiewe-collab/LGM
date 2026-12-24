import type { Metadata } from 'next'
import Link from 'next/link'
import { WishForm, WishItem } from '@/components/wishes'
import { pageContext } from '@/server/page'
import { listWishes } from '@/server/service'

export const metadata: Metadata = { title: 'Wishlist' }

export default async function WishlistPage({ searchParams }: { searchParams: Promise<{ qui?: string }> }) {
  const { qui } = await searchParams
  const { actor, members } = await pageContext()
  const all = await listWishes(actor)
  const person = members.find((m) => m.id === qui)
  const list = person ? all.filter((w) => w.forMemberId === person.id) : all
  const open = list.filter((w) => !w.done)
  const done = list.filter((w) => w.done)
  const items = (rows: typeof list) => <ul className="wishes">{rows.map((w) => <WishItem key={w.id} wish={w} people={members} me={actor.memberId} />)}</ul>
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Wishlist</h1><p className="muted">Achats, idées cadeaux, lieux et activités à garder pour plus tard.</p></div></header>
      <div className="filters"><div className="tabs">
        <Link href="/wishlist" aria-current={!person || undefined}>Tout</Link>
        {members.map((m) => <Link key={m.id} href={`/wishlist?qui=${m.id}`} aria-current={person?.id === m.id || undefined}>{m.name}</Link>)}
      </div></div>
      <section>{open.length ? items(open) : <p className="muted">{person ? `Aucune envie notée pour ${person.name}.` : 'Aucune envie notée pour l’instant.'}</p>}</section>
      <details className="panel" open={!all.length}><summary>Ajouter une envie</summary><WishForm people={members} /></details>
      {done.length > 0 && <details className="panel"><summary>Réalisées <span className="count">{done.length}</span></summary>{items(done)}</details>}
    </div>
  )
}
