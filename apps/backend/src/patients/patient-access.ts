import { and, eq, isNull } from 'drizzle-orm'
import type { Database, Transaction } from '../db/database.js'
import { patientCard, patientCase, workspace } from '../db/schema.js'
import { forbidden, notFound } from '../http-error.js'
import { type Actor, accessibleWorkspaces } from '../workspaces/workspace-operations.js'

export async function requireWorkspace(db: Pick<Database, 'select'>, actor: Actor, workspaceId: string) {
  const [workspace] = await accessibleWorkspaces(db, actor, workspaceId)
  if (!workspace) throw forbidden('This workspace is unavailable.')
  return workspace
}

export async function requireWritableWorkspace(tx: Transaction, actor: Actor, workspaceId: string) {
  if (actor.role !== 'doctor') throw forbidden('Only the owner can change this workspace.')
  const [item] = await accessibleWorkspaces(tx, actor, workspaceId).for('update', { of: workspace })
  if (!item) throw forbidden('Only the owner can change this workspace.')
  return item
}

export async function requireCard(
  db: Pick<Database, 'select'>,
  workspaceId: string,
  cardId: string,
  includeDeleted = false,
) {
  const [card] = await db
    .select()
    .from(patientCard)
    .where(
      and(
        eq(patientCard.workspaceId, workspaceId),
        eq(patientCard.id, cardId),
        includeDeleted ? undefined : isNull(patientCard.deletedAt),
      ),
    )
  if (!card) throw notFound('This patient card is unavailable in the workspace.')
  return card
}

export async function requireObservation(db: Pick<Database, 'select'>, cardId: string, caseId: string) {
  const [observation] = await db
    .select()
    .from(patientCase)
    .where(and(eq(patientCase.id, caseId), eq(patientCase.patientCardId, cardId)))
    .for('update')
  if (!observation) throw notFound('This observation is unavailable in the patient card.')
  return observation
}
