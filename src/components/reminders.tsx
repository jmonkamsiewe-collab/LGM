'use client'

import { useEffect, useState } from 'react'
import type { Prefs } from '@/lib/reminders'
import { disableReminders, enableReminders, keepAlive, saveReminders, testReminder } from '@/server/actions'
import { ActionForm, Field } from './form'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const subscription = async () => (supported() ? (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()) ?? null : null)

/** À chaque ouverture : prolonge la session et garde cet appareil abonné. */
export function KeepAlive() {
  useEffect(() => { subscription().then((s) => keepAlive(s?.endpoint ?? null)).catch(() => {}) }, [])
  return null
}

type State = 'loading' | 'off' | 'on' | 'denied' | 'install' | 'unsupported'

export function Reminders({ prefs, vapid }: { prefs: Prefs; vapid: string }) {
  const [state, setState] = useState<State>('loading')
  useEffect(() => {
    (async () => {
      const iOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      if (iOS && !matchMedia('(display-mode: standalone)').matches) setState('install')
      else if (!supported()) setState('unsupported')
      else if (Notification.permission === 'denied') setState('denied')
      else setState((await subscription()) && Notification.permission === 'granted' ? 'on' : 'off')
    })().catch(() => setState('unsupported'))
  }, [])

  async function enable() {
    if ((await Notification.requestPermission()) !== 'granted') {
      setState(Notification.permission === 'denied' ? 'denied' : 'off')
      return { error: 'Les notifications n’ont pas été autorisées.' }
    }
    try {
      await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      const { pushManager } = await navigator.serviceWorker.ready
      // Une ancienne clé de serveur empêcherait le nouvel abonnement.
      await (await pushManager.getSubscription())?.unsubscribe()
      const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapid })
      const result = await enableReminders(sub.toJSON() as Parameters<typeof enableReminders>[0])
      if (result?.error) return result
      setState('on')
    } catch {
      return { error: 'Le navigateur a refusé l’abonnement. Vérifie le réseau et réessaie.' }
    }
  }

  async function disable() {
    const sub = await subscription()
    if (sub) {
      await disableReminders(sub.endpoint)
      await sub.unsubscribe()
    }
    setState('off')
  }

  return (
    <>
      {state === 'install' && <p>Sur iPhone et iPad, ajoute d’abord l’app à l’écran d’accueil : bouton Partager, puis « Sur l’écran d’accueil ». Ouvre-la ensuite depuis son icône et reviens ici.</p>}
      {state === 'unsupported' && <p>Ce navigateur ne gère pas les notifications. Essaie avec Chrome, Edge, Firefox ou Safari à jour.</p>}
      {state === 'denied' && <p>Les notifications sont bloquées pour cette app. Autorise-les dans les réglages du navigateur ou du téléphone, puis recharge la page.</p>}
      {state === 'off' && <ActionForm action={enable}><button className="button primary">Activer sur cet appareil</button></ActionForm>}
      {state === 'on' && (
        <div className="row">
          <span className="on">Actifs sur cet appareil</span>
          <ActionForm action={testReminder} done="Envoyé"><button className="button">Envoyer un essai</button></ActionForm>
          <ActionForm action={disable}><button className="button">Désactiver ici</button></ActionForm>
        </div>
      )}
      <ActionForm action={saveReminders} done="Horaires enregistrés." className="stack reminders">
        <div className="grid2">
          <Field label="Point du matin" hint="Programme et tâches du jour. Vide : pas de rappel."><input type="time" name="morningAt" defaultValue={prefs.morningAt ?? ''} /></Field>
          <Field label="La veille au soir" hint="Ce qu’il faut préparer pour demain. Vide : pas de rappel."><input type="time" name="eveningAt" defaultValue={prefs.eveningAt ?? ''} /></Field>
        </div>
        <Field label="Avant un événement">
          <select name="beforeMinutes" defaultValue={prefs.beforeMinutes}>
            <option value="0">Pas de rappel</option><option value="15">15 minutes avant</option><option value="30">30 minutes avant</option>
            <option value="60">1 heure avant</option><option value="120">2 heures avant</option>
          </select>
        </Field>
        <button className="button primary">Enregistrer les horaires</button>
      </ActionForm>
    </>
  )
}
