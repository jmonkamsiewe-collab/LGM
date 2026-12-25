import { syncCalendars } from '@/server/calendars'
import { deliverRequests } from '@/server/requests'
import { sendCheckups } from '@/server/proactive'
import { sendDueReminders } from '@/server/push'

export const maxDuration = 60

/** Appelé par le planificateur de l'hébergeur (voir vercel.json). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 })
  const checkups = await sendCheckups().catch((error) => { console.error('points automatiques', error); return 0 })
  const [sent, delivered] = await Promise.all([sendDueReminders(), deliverRequests()])
  // En dernier : une lenteur de Google ne doit pas retarder un rappel.
  const calendars = await syncCalendars().catch((error) => { console.error('agendas', error); return 0 })
  return Response.json({ sent, delivered, checkups, calendars })
}
