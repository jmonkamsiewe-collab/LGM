/** Sur un serveur classique, l'app envoie elle-même les rappels, chaque minute. Sur Vercel, voir vercel.json. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.VERCEL) return
  const { sendDueReminders } = await import('@/server/push')
  const { deliverRequests } = await import('@/server/requests')
  let busy = false
  setInterval(async () => {
    if (busy) return
    busy = true
    await sendDueReminders().catch((error) => console.error('rappels', error))
    await deliverRequests().catch((error) => console.error('demandes', error))
    busy = false
  }, 60_000).unref()
}
