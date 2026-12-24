'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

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
