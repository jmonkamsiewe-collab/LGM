import Link from 'next/link'
import type { ReactNode } from 'react'
import { Nav } from '@/components/nav'
import { requireActor } from '@/server/auth'

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireActor()
  return (
    <div className="shell">
      <aside><Link href="/" className="brand">Maisonnée</Link><Nav /></aside>
      <main>{children}</main>
    </div>
  )
}
