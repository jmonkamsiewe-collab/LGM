'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { forgetPosition, savePosition } from '@/server/actions'

const locate = () => new Promise<GeolocationPosition>((resolve, reject) => {
  if (!navigator.geolocation) reject(new Error('indisponible'))
  else navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 600_000, timeout: 15_000 })
})

/** À l'ouverture de l'app, met à jour une position déjà partagée, sans jamais redemander l'autorisation. */
export function KeepPosition({ at }: { at: number }) {
  useEffect(() => {
    let last = at
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 30 * 60_000) return
      const permission = await navigator.permissions?.query({ name: 'geolocation' })
      if (permission?.state !== 'granted') return
      last = Date.now()
      const { coords } = await locate()
      await savePosition(coords.latitude, coords.longitude, true)
    }
    const run = () => { refresh().catch(() => {}) }
    run()
    document.addEventListener('visibilitychange', run)
    return () => document.removeEventListener('visibilitychange', run)
  }, [at])
  return null
}

export function Position({ shared }: { shared: string | null }) {
  const [busy, start] = useTransition()
  const [error, setError] = useState('')
  const router = useRouter()
  const share = () => start(async () => {
    setError('')
    try {
      const { coords } = await locate()
      const result = await savePosition(coords.latitude, coords.longitude)
      if (result?.error) setError(result.error)
      else router.refresh()
    } catch (e) {
      setError((e as GeolocationPositionError).code === 1
        ? 'Ton navigateur refuse la position. Autorise-la pour ce site dans les réglages du téléphone, puis réessaie.'
        : 'Position introuvable pour l’instant. Réessaie dans un moment.')
    }
  })
  return (
    <div className="stack">
      <p>{shared ? `Position partagée avec ton assistant, relevée ${shared}.` : 'Ta position n’est pas partagée. Ton assistant part de la ville du foyer.'}</p>
      <div className="row">
        <button type="button" className="button" disabled={busy} onClick={share}>{shared ? 'Actualiser ma position' : 'Partager ma position'}</button>
        {shared && <button type="button" className="link" disabled={busy} onClick={() => start(async () => { await forgetPosition(); router.refresh() })}>Ne plus partager</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <small>Arrondie à 1 km environ. Seule la dernière est gardée, invisible pour le reste du foyer. Elle est mise à jour quand tu ouvres l’app, jamais en arrière-plan.</small>
    </div>
  )
}
