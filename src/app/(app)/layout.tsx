import Link from 'next/link'
import type { ReactNode } from 'react'
import { Nav } from '@/components/nav'
import { KeepPosition } from '@/components/position'
import { KeepAlive } from '@/components/reminders'
import { requireActor } from '@/server/auth'
import { getPosition } from '@/server/context'

export default async function AppLayout({ children }: { children: ReactNode }) {
  const position = await getPosition(await requireActor())
  return (
    <div className="shell">
      <aside><Link href="/" className="brand">Maisonnée</Link><Nav /></aside>
      <main>{children}</main>
      <KeepAlive />
      {position && <KeepPosition at={position.at} />}
    </div>
  )
}
