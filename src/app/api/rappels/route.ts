import { deliverRequests } from '@/server/requests'
import { sendDueReminders } from '@/server/push'

export const maxDuration = 60

/** Appelé par le planificateur de l'hébergeur (voir vercel.json). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 })
  const [sent, delivered] = await Promise.all([sendDueReminders(), deliverRequests()])
  return Response.json({ sent, delivered })
}
