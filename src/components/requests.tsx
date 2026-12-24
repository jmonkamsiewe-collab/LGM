'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

/** Tant qu'une réponse est attendue et la page visible, la recharge régulièrement (10 minutes au plus). */
export function AutoRefresh() {
  const router = useRouter()
  useEffect(() => {
    const until = Date.now() + 600_000
    const timer = setInterval(() => {
      if (Date.now() > until) clearInterval(timer)
      else if (document.visibilityState === 'visible') router.refresh()
    }, 5000)
    return () => clearInterval(timer)
  }, [router])
  return null
}

/** Rouvre la conversation habituelle. Un lien ne peut pas y écrire à notre place : le message est copié. */
export function OpenChat({ href, text }: { href: string; text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div>
      <a className="button" href={href} target="_blank" rel="noreferrer" onClick={() => { navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {}) }}>Ouvrir ma conversation</a>
      <p className="muted">{copied ? 'Message copié : colle-le dans la conversation et envoie.' : 'Le message à envoyer sera copié : il te restera à le coller.'}</p>
    </div>
  )
}
