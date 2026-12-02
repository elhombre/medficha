import type { caseEvent } from '../db/schema.js'

type DeadlineEvent = Pick<
  typeof caseEvent.$inferSelect,
  'scheduledDate' | 'targetStartDate' | 'targetEndDate' | 'actualStartDate' | 'status' | 'result'
>

export function eventNeedsOutcome(event: DeadlineEvent, asOf: string) {
  const deadline = event.scheduledDate ?? event.targetEndDate ?? event.targetStartDate
  return Boolean(
    deadline &&
      deadline < asOf &&
      !event.actualStartDate &&
      !event.result?.trim() &&
      event.status !== 'completed' &&
      event.status !== 'no_show' &&
      event.status !== 'canceled',
  )
}
