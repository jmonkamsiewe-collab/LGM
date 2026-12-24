import { notFound } from 'next/navigation'
import { requireActor } from './auth'
import { getHousehold, today, UserError } from './service'

export async function pageContext() {
  const actor = await requireActor()
  return { actor, now: today(actor), ...(await getHousehold(actor)) }
}

/** Transforme « introuvable » en page 404. */
export const orNotFound = <T>(promise: Promise<T>): Promise<T> =>
  promise.catch((error) => { if (error instanceof UserError) notFound(); throw error })
