import Link from 'next/link'
import { SCOPES, type Scope } from '@/lib/scopes'

export const SCOPE_LABEL = { family: 'Famille', personal: 'Perso', work: 'Pro' } as const

/** Étiquette colorée : on distingue d'un coup d'œil famille, perso et pro. */
export const ScopeTag = ({ scope }: { scope: Scope }) => <span className={`scope-tag scope-${scope}`}>{SCOPE_LABEL[scope]}</span>

export const parseScope = (value?: string) => SCOPES.find((s) => s === value)

export function ScopeFilter({ value, href }: { value?: Scope; href: (scope?: Scope) => string }) {
  return (
    <nav className="tabs scopes" aria-label="Filtrer par espace">
      <Link href={href()} aria-current={!value || undefined}>Tout</Link>
      {SCOPES.map((s) => <Link key={s} href={href(s)} className={`scope-${s}`} aria-current={value === s || undefined}>{SCOPE_LABEL[s]}</Link>)}
    </nav>
  )
}
